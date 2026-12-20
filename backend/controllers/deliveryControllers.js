
const Delivery = require('../models/Delivery');
const DeliveryAttempt = require('../models/DeliveryAttempt');
const mongoose = require('mongoose');
const Event = require('../models/Event');
const Endpoint = require('../models/Endpoint');
const { deliveryQueue } = require('../config/queue');

const getDeliveries = async (req, res) => {
  try {
    const deliveries = await Delivery.find({
      userId: req.user.userId,
    })
      .sort({ createdAt: -1 })
      .limit(100)
      .populate('endpointId', 'url')
      .populate('eventId', 'type data createdAt') // <-- Populate event type & payload
      .lean();

    return res.status(200).json(deliveries);
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message: 'Failed to fetch deliveries',
    });
  }
};

const getDeliveryById = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        message: 'Invalid delivery ID',
      });
    }

    const delivery = await Delivery.findOne({
      _id: req.params.id,
      userId: req.user.userId,
    })
      .populate('endpointId', 'url')
      .populate('eventId', 'type data createdAt')
      .lean();

    if (!delivery) {
      return res.status(404).json({
        message: 'Delivery not found',
      });
    }

    // Fetch all append-only attempt records for this delivery
    const attempts = await DeliveryAttempt.find({
      deliveryId: delivery._id,
    })
      .sort({ attemptNumber: 1 })
      .lean();

    return res.status(200).json({ ...delivery, attempts });
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message: 'Failed to fetch delivery',
    });
  }
};

const redeliverDelivery = async (req, res) => {
  try {
    const { id } = req.params;
    const rawIdempotencyKey = req.headers['idempotency-key'];

    // 1. Validate delivery ID
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        message: 'Invalid delivery ID',
      });
    }

    // 2. Validate Idempotency-Key
    if (
      typeof rawIdempotencyKey !== 'string' ||
      !rawIdempotencyKey.trim()
    ) {
      return res.status(400).json({
        message: 'Idempotency-Key header is required',
      });
    }

    const idempotencyKey = rawIdempotencyKey.trim();

    // 3. Check for an existing redelivery first
    const existingRedelivery = await Delivery.findOne({
      userId: req.user.userId,
      redeliveryKey: idempotencyKey,
    });

    if (existingRedelivery) {
      console.log("Delivery alreay exists");
      return res.status(200).json({
        message: 'Delivery already redelivered',
        delivery: existingRedelivery,
      });
    }

    // 4. Find original delivery with ownership verification
    const originalDelivery = await Delivery.findOne({
      _id: id,
      userId: req.user.userId,
    });

    if (!originalDelivery) {
      return res.status(404).json({
        message: 'Delivery not found',
      });
    }

    // 5. Only dead deliveries can be manually redelivered
    if (originalDelivery.status !== 'dead') {
      return res.status(400).json({
        message: 'Only dead deliveries can be redelivered',
      });
    }

    // 6. Verify associated Event and Endpoint
    const event = await Event.findOne({
      _id: originalDelivery.eventId,
      userId: req.user.userId,
    });

    const endpoint = await Endpoint.findOne({
      _id: originalDelivery.endpointId,
      userId: req.user.userId,
    });

    if (!event || !endpoint) {
      return res.status(404).json({
        message: 'Associated event or endpoint not found',
      });
    }

    if (!endpoint.active) {
      return res.status(400).json({
        message: 'Cannot redeliver to an inactive endpoint',
      });
    }

    // 7. Create a new delivery generation
    const newDelivery = new Delivery({
      userId: req.user.userId,
      eventId: originalDelivery.eventId,
      endpointId: originalDelivery.endpointId,
      status: 'pending',
      attemptCount: 0,
      sequence: originalDelivery.sequence + 1,
      redeliveredFrom: originalDelivery._id,
      redeliveryKey: idempotencyKey,
    });

    await newDelivery.save();

    // 8. Enqueue the new delivery
    try {
      await deliveryQueue.add(
        'deliver-webhook',
        {
          deliveryId: newDelivery._id.toString(),
        },
        {
          jobId: newDelivery._id.toString(),
          attempts: 12,
          backoff: {
            type: 'custom',
          },
          removeOnComplete: true,
          removeOnFail: false,
        }
      );
    } catch (queueError) {
      // Clean up if queue insertion fails
      await Delivery.deleteOne({
        _id: newDelivery._id,
      });

      throw queueError;
    }

    // 9. Return success
    return res.status(201).json({
      message: 'Delivery redelivered successfully',
      delivery: newDelivery,
    });

  } catch (error) {
    // 10. Handle duplicate Idempotency-Key requests
    if (error.code === 11000) {
      try {
        const existingRedelivery = await Delivery.findOne({
          userId: req.user.userId,
          redeliveryKey: req.headers['idempotency-key']?.trim(),
        });

        if (existingRedelivery) {
          return res.status(200).json({
            message: 'Delivery already redelivered',
            delivery: existingRedelivery,
          });
        }
      } catch (lookupError) {
        console.error('Idempotency lookup failed:', lookupError);
      }
    }

    console.error('Manual redelivery failed:', error);

    return res.status(500).json({
      message: 'Failed to redeliver delivery',
    });
  }
};

module.exports = {
  getDeliveries,
  getDeliveryById,
  redeliverDelivery,
};
