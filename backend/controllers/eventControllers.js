const Event = require('../models/Event');
const Delivery = require('../models/Delivery');
const { getActiveEndpoints } = require('../utils/endpointUtils');
const { deliveryQueue } = require('../config/queue'); // Adjust path to wherever queue.js is located

const saveEvent = async (req, res) => {
  try {
    const { type, data } = req.body;
    const userId = req.user.userId;
    const rawIdempotencyKey = req.headers['idempotency-key'];

    // 1. Validate Idempotency-Key safely
    if (typeof rawIdempotencyKey !== 'string' || !rawIdempotencyKey.trim()) {
      return res.status(400).json({
        message: 'Idempotency-Key header is required',
      });
    }
    const idempotencyKey = rawIdempotencyKey.trim();

    // 2. Validate Event Type
    if (typeof type !== 'string' || !type.trim()) {
      return res.status(400).json({
        message: 'Event type is required',
      });
    }

    // 3. Resolve active endpoints using Task 3 cache helper
    const activeEndpoints = await getActiveEndpoints(userId);

    // 4. Create and save the Event
    const event = new Event({
      userId,
      type: type.trim(),
      data,
      idempotencyKey,
      endpointIds: activeEndpoints.map((endpoint) => endpoint._id),
    });

    await event.save();

    // 5. Create Delivery records conforming to Task 4 schema
    const deliveryDocs = activeEndpoints.map((endpoint) => ({
      userId,
      eventId: event._id,
      endpointId: endpoint._id,
      status: 'pending',
      attemptCount: 0,
      sequence: 1,
    }));

    const deliveries = await Delivery.insertMany(deliveryDocs);

    // 6. Enqueue each delivery to BullMQ with stable jobId = deliveryId
    for (const delivery of deliveries) {
      try {
        await deliveryQueue.add(
          'deliver-webhook',
          { deliveryId: delivery._id.toString() },
          {
            jobId: delivery._id.toString(),

            // Maximum 12 actual HTTP attempts
            attempts: 12,

            // Use our custom backoff strategy in worker.js
            backoff: {
              type: 'custom',
            },

            removeOnComplete: true,
            removeOnFail: false,
          }
        );

      } catch (queueErr) {
        // Safe queue failure handling: log error without breaking event ingestion or idempotency
        console.error(`[Queue Error] Failed to enqueue delivery ${delivery._id}:`, queueErr.message);
      }
    }

    // 7. Instant 201 Created response (does not wait for worker or receiver)
    return res.status(201).json({
      message: 'Event created successfully',
      event,
      deliveriesCreated: deliveries.length,
    });

  } catch (error) {
    // 8. Task 3 Idempotency handling: E11000 duplicate key error
    if (error.code === 11000) {
      try {
        const existingEvent = await Event.findOne({
          userId: req.user.userId,
          idempotencyKey: req.headers['idempotency-key']?.trim(),
        });

        // 200 OK: No new event, no new Delivery, no new job
        return res.status(200).json({
          message: 'Event already exists',
          existingEvent,
        });
      } catch (lookupError) {
        console.error('Error finding existing idempotent event:', lookupError);
      }
    }

    console.error('Event creation failed:', error);

    return res.status(500).json({
      message: 'Internal Server Error',
    });
  }
};

const getEvent = async (req, res) => {
  try {
    const events = await Event.find({
      userId: req.user.userId,
    })
      .sort({ createdAt: -1 })
      .limit(50);

    return res.status(200).json(events);
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message: 'Internal Server Error',
    });
  }
};

module.exports = { saveEvent, getEvent };