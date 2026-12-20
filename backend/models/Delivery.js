const mongoose = require('mongoose');

const deliverySchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },

    eventId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Event',
      required: true,
      index: true,
    },

    endpointId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Endpoint',
      required: true,
      index: true,
    },

    // Task 4 exact status enum: pending | succeeded | retrying | dead
    status: {
      type: String,
      enum: ['pending', 'succeeded', 'retrying', 'dead'],
      default: 'pending',
      required: true,
      index: true,
    },

    // Total HTTP attempts made so far (starts at 0 when pending)
    attemptCount: {
      type: Number,
      default: 0,
      min: 0,
    },

    // Generation sequence (increments when a user triggers manual redelivery)
    sequence: {
      type: Number,
      default: 1,
      min: 1,
    },

    redeliveredFrom: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Delivery',
      default: null,
    },

    redeliveryKey: {
      type: String,
      default: null,
    },

    deliveredAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true, // provides createdAt and updatedAt
  }
);

deliverySchema.index({ userId: 1, createdAt: -1 });
deliverySchema.index(
  { userId: 1, redeliveryKey: 1 },
  {
    unique: true,
    partialFilterExpression: {
      redeliveryKey: { $type: 'string' },
    },
  }
);

module.exports = mongoose.model('Delivery', deliverySchema);