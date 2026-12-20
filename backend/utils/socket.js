// utils/socket.js
const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const IORedis = require('ioredis');

function initSocket(httpServer) {
  const io = new Server(httpServer, {
    cors: {
      origin: 'http://localhost:5173',
      credentials: true,
    },
  });

  // Authenticate sockets using Task 3 JWT rules
  io.use((socket, next) => {
    try {
      const authHeader = socket.handshake.headers?.authorization;
      const tokenFromHeader = authHeader?.startsWith('Bearer ')
        ? authHeader.split(' ')[1]
        : null;
      const token = socket.handshake.auth?.token || tokenFromHeader;

      if (!token) {
        return next(new Error('Authentication error: Access token missing'));
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      if (!decoded?.userId) {
        return next(new Error('Authentication error: Invalid token payload'));
      }

      socket.userId = decoded.userId.toString();
      next();
    } catch (err) {
      next(new Error('Authentication error: Invalid or expired token'));
    }
  });

  // Put verified user into their private tenant room
  io.on('connection', (socket) => {
    const room = `tenant:${socket.userId}`;
    socket.join(room);
    console.log(`[Socket.io] User ${socket.userId} joined room ${room}`);

    socket.on('disconnect', () => {
      console.log(`[Socket.io] User ${socket.userId} disconnected`);
    });
  });

  // Dedicated Redis subscriber connection (never used for normal commands)
  const redisSub = new IORedis(process.env.REDIS_URL || 'redis://127.0.0.1:6379');

  redisSub.subscribe('hookshot:feed', (err) => {
    if (err) {
      console.error('[Redis Sub] Failed to subscribe to hookshot:feed:', err.message);
    } else {
      console.log('[Redis Sub] Subscribed to hookshot:feed');
    }
  });

  redisSub.on('message', (channel, message) => {
    if (channel !== 'hookshot:feed') return;

    try {
      const data = JSON.parse(message);
      if (!data.userId) return;

      // Forward ONLY to that specific user's verified room
      io.to(`tenant:${data.userId}`).emit('delivery:update', data);
    } catch (err) {
      console.error('[Redis Sub] Invalid message payload:', err.message);
    }
  });

  return io;
}

module.exports = { initSocket };
