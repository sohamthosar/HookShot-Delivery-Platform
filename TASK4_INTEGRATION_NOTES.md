Reused Components: authMiddleware.js, cache.js, getActiveEndpoints(userId), models/User.js, models/Endpoint.js, models/Event.js, and the core window calculation from rateLimiter.js.

Task 4 Additions: BullMQ queue setup, Redis connections, a standalone worker.js, a new Delivery model, a DeliveryAttempt model (or embedded schema), and new API routes (/api/deliveries/:id/redeliver, etc.).

Task 3 Files to Touch:models/Endpoint.js: 
1. Add maxRps (positive integer, default value e.g., 5).   
2. rateLimiter.js: Refactor so the core evaluation function evaluateRateLimit(key, limit, windowMs) can be exported independently of the Express middleware.   
3. controllers/eventController.js (or route handler for POST /api/events): Trigger delivery creation and queueing for new events only.