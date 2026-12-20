require('dotenv').config();
const mongoose = require('mongoose');
const axios = require('axios');
const { Worker, DelayedError } = require('bullmq');
const IORedis = require('ioredis');

const Delivery = require('./models/Delivery');
const Event = require('./models/Event');
const Endpoint = require('./models/Endpoint');
const DeliveryAttempt = require('./models/DeliveryAttempt');
const { createLimiter } = require('./middleware/rateLimiter');

const BASE_DELAY = 30 * 1000;       // Minimum delay of 30 seconds
const MAX_DELAY = 60 * 60 * 1000;  // Maximum delay of 1 hour
const endpointLimiters = new Map(); // Maps rate-limiter counter for each user endpoint

function getEndpointLimiter(endpoint) {
  // Gives each endpoint its own 1-second Fixed Window rate limiter using that endpoint's maxRps
    const endpointId = endpoint._id.toString();
    const cached = endpointLimiters.get(endpointId);

    if (cached && cached.limit === endpoint.maxRps) {
        return cached.limiter;
    }
// If the user edits maxRps on the dashboard later, cached.limit === endpoint.maxRps becomes false, so it automatically creates a fresh limiter with the new limit.

    const limiter = createLimiter({
        limit: endpoint.maxRps,
        windowMs: 1000
    });

    endpointLimiters.set(endpointId, {
        limit: endpoint.maxRps,
        limiter
    });

    return limiter;
}

function calculateBackoffDelay(attemptsMade, err) {
  // Respect Retry-After if the error contains a valid delay.
  if (
    Number.isFinite(err?.retryAfterMs) &&
    err.retryAfterMs >= 0
  ) {
    return err.retryAfterMs;
  }

  // Exponential backoff doubles delay for each attempt
  const exponentialDelay = Math.min(
    BASE_DELAY * Math.pow(2, attemptsMade - 1),
    MAX_DELAY
  );

  // Add random jitter of +/- 10% to avoid multiple failed jobs to retry at the same millisecond
  const jitter = exponentialDelay * 0.1;

  const randomJitter = (Math.random() * 2 - 1) * jitter;

  return Math.round(exponentialDelay + randomJitter);
}

async function recordAttempt({
  delivery,
  endpoint,
  statusCode,
  durationMs,
  error,
}) 
// Create a new DeliveryAttempt in MongoDB everytime an HTTP request is made
{
  // Attempt history is only appended i.e. only attemptNumbe is incremented
  const attemptNumber = delivery.attemptCount + 1;

  await DeliveryAttempt.create({
    deliveryId: delivery._id,
    endpointId: endpoint._id,
    attemptNumber,
    statusCode,
    durationMs,
    error,
  });

  delivery.attemptCount = attemptNumber;
  await delivery.save();
}


// Connect to MongoDB inside the worker process to read/update deliveries
mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/hookshot')
  .then(() => console.log('Worker connected to MongoDB'))
  .catch((err) => console.error('MongoDB connection error in worker:', err));

// Used to pull jobs from queue
const redisConnection = new IORedis(process.env.REDIS_URL || 'redis://127.0.0.1:6379', {
  maxRetriesPerRequest: null,
});

// A seperate redis connection which sends a JSON message on PubSub Channel when delivery status changes, Socket.io can update user's browser live
const redisPub = new IORedis(process.env.REDIS_URL || 'redis://127.0.0.1:6379');

async function publishDeliveryUpdate(delivery) {
  try {
    const payload = JSON.stringify({
      userId: delivery.userId.toString(),
      deliveryId: delivery._id.toString(),
      eventId: delivery.eventId.toString(),
      endpointId: delivery.endpointId.toString(),
      status: delivery.status,
      attemptCount: delivery.attemptCount,
      deliveredAt: delivery.deliveredAt || null,
      updatedAt: new Date().toISOString(),
    });
    await redisPub.publish('hookshot:feed', payload);
  } catch (err) {
    console.error('[Worker] Failed to publish update to hookshot:feed:', err.message);
  }
}

// Initialize BullMQ Worker
const worker = new Worker(
  // 'webhook-deliveries' is out queue
  'webhook-deliveries',
  async (job) => {
    const { deliveryId } = job.data;

    // 1. Load the delivery record
    const delivery = await Delivery.findById(deliveryId);

    // Delivery not found
    if (!delivery) {
      console.warn(`Delivery ${deliveryId} not found. Skipping.`);
      return;
    }

    // 2. Load associated Event and Endpoint
    const [event, endpoint] = await Promise.all([
      Event.findById(delivery.eventId),
      Endpoint.findById(delivery.endpointId),
    ]);

    // Check if endpoint exists and is active
    // If endpoint is deleted or inactive, delivery is marked dead
    if (!endpoint || !endpoint.active) {
      delivery.status = 'dead';
      await delivery.save();
      await publishDeliveryUpdate(delivery);
      return;
    }

    // If event is deleted, delivery is marked dead
    if (!event) {
      delivery.status = 'dead';
      await delivery.save();
      await publishDeliveryUpdate(delivery);

      console.warn(
        `[Worker] Event ${delivery.eventId} not found. Delivery marked dead.`
      );

      return;
    }

    // Check rate-limiter
    const limiter = getEndpointLimiter(endpoint);
    const rateLimitResult = limiter(endpoint._id.toString());

    console.log(
      `[Rate Limiter] Endpoint: ${endpoint._id}, ` +
      `maxRps: ${endpoint.maxRps}, ` +
      `allowed: ${rateLimitResult.allowed}, ` +
      `retryAfter: ${rateLimitResult.retryAfterSeconds ?? 0}s`
    );

    // If rate limiter does not allow, generate a retryAfter time
    if (!rateLimitResult.allowed) {
      console.log(
        `[Rate Limiter] Blocked. Retry after: ${rateLimitResult.retryAfterSeconds}s`
      );
      const delayMs = rateLimitResult.retryAfterSeconds * 1000;

      console.log(
        `[Worker] Rate limit reached for endpoint ${endpoint._id}. ` +
        `Rescheduling delivery in ${delayMs}ms`
      );

      // Move job to delay set
      await job.moveToDelayed(Date.now() + delayMs, job.token);

      // DelayedError tells BullMQ to "pause this job until the next second—do NOT count this as a failed attempt and do NOT create a DeliveryAttempt record."
      throw new DelayedError();
    }

    console.log(`[Worker] Attempting delivery ${delivery._id} to ${endpoint.url}`);

    // 3. Make HTTP POST request with 10s timeout
    const startedAt = Date.now();

    try {
      // Sends an axios.post to endpoint.url with the event payload, Hookshot-Event-Id header, and a 10-second timeout.
      const response = await axios.post(endpoint.url, event.data, {
        headers: {
          'Content-Type': 'application/json',
          'Hookshot-Event-Id': event._id.toString(),
        },
        timeout: 10000,
      });

      const durationMs = Date.now() - startedAt;

      // If the receiver replies with 2xx, it records the attempt, sets delivery.status = 'succeeded', saves deliveredAt, and publishes the live update.
      await recordAttempt({
        delivery,
        endpoint,
        statusCode: response.status,
        durationMs,
        error: null,
      });

      delivery.status = 'succeeded';
      delivery.deliveredAt = new Date();

      await delivery.save();
      await publishDeliveryUpdate(delivery);

      console.log(
        `[Worker] Delivery ${delivery._id} succeeded with HTTP ${response.status}`
      );
    } catch (err) {
      // If the receiver returns 5xx/4xx, times out, or refuses connection (ECONNREFUSED), it records the failed attempt with the error message and duration.
      const durationMs = Date.now() - startedAt;

      await recordAttempt({
        delivery,
        endpoint,
        statusCode: err.response?.status ?? null,
        durationMs,
        error: err.message,
      });

      const maxAttempts = job.opts.attempts ?? 1;
      const isFinalAttempt = job.attemptsMade + 1 >= maxAttempts;

      // Checks if this was the 12th attempt (isFinalAttempt). If yes, marks status dead; if no, marks status retrying.
      delivery.status = isFinalAttempt ? 'dead' : 'retrying';

      await delivery.save();
      await publishDeliveryUpdate(delivery);

      // Checks if the response included a Retry-After header (either seconds like "10" or a date string) and attaches err.retryAfterMs so calculateBackoffDelay can use it.
      const retryAfter = err.response?.headers?.['retry-after'];

      if (retryAfter !== undefined) {
        const seconds = Number(retryAfter);

        if (Number.isFinite(seconds) && seconds >= 0) {
          err.retryAfterMs = seconds * 1000;
        } else {
          const retryDate = Date.parse(retryAfter);

          if (Number.isFinite(retryDate) && retryDate >= Date.now()) {
            err.retryAfterMs = retryDate - Date.now();
          }
        }
      }

      console.error(
        `[Worker] Delivery ${delivery._id} failed:`,
        err.message
      );

      // Re-throwing the error is what signals BullMQ that the job failed and needs to be scheduled for a retry.
      throw err;
    }
  },
  {
    connection: redisConnection,

    // Allows single worker process to deliver upto 5 webhooks simultaneously
    concurrency: 5,

    settings: {
      // Sets BullMQ's custom backoff strategy to calculateBackoffDelay Function
      backoffStrategy: (attemptsMade, type, err, job) => {

        if (type === 'custom') {
          return calculateBackoffDelay(attemptsMade, err);
        }

        throw new Error(`Unknown backoff strategy: ${type}`);
      },
    },
  }
);

// Error whenever worker fails
worker.on('failed', (job, err) => {
  console.error(`Job ${job?.id} failed with error: ${err.message}`);
});