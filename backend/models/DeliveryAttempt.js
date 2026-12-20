
const mongoose = require('mongoose');

const deliveryAttemptSchema = new mongoose.Schema(
  {
    deliveryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Delivery',
      required: true,
      index: true,
    },

    endpointId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Endpoint',
      required: true,
    },

    attemptNumber: {
      type: Number,
      required: true,
      min: 1,
    },

    statusCode: {
      type: Number,
      default: null,
    },

    durationMs: {
      type: Number,
      required: true,
      min: 0,
    },

    error: {
      type: String,
      default: null,
    },

    timestamp: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: false,
  }
);

// Prevent duplicate attempt numbers for the same delivery.
deliveryAttemptSchema.index(
  { deliveryId: 1, attemptNumber: 1 },
  { unique: true }
);

module.exports = mongoose.model(
  'DeliveryAttempt',
  deliveryAttemptSchema
);
