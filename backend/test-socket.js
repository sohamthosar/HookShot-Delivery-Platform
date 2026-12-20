// test-socket.js
const { io } = require('socket.io-client');

const TOKEN_A = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VySWQiOiI2YWNhMzU2NjE4YzAxMjhiODc2YjFkZTkiLCJpYXQiOjE3OTc1NjkwMTUsImV4cCI6MTc5NzU2OTkxNX0.QKSeq7oBUzLkueT-TVO44fzkamRAPBq6wrP06Q0a_1o';
const TOKEN_B = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VySWQiOiI2YWNhMzZhYjE4YzAxMjhiODc2YjFkZWUiLCJpYXQiOjE3OTc1NjkwNTAsImV4cCI6MTc5NzU2OTk1MH0.7wjnPuRrbqyRgdu8RdykcFp8TwxuS1meSdFsj0tqDNg';

// 1. Test connection WITHOUT a token (should be rejected)
const unauthSocket = io('http://localhost:3000');
unauthSocket.on('connect_error', (err) => {
  console.log('[Unauthenticated Socket] Rejected as expected ->', err.message);
  unauthSocket.close();
});

// 2. Connect as User A
const socketA = io('http://localhost:3000', {
  auth: { token: TOKEN_A },
});
socketA.on('connect', () => console.log('[User A] Connected! Socket ID:', socketA.id));
socketA.on('delivery:update', (data) => {
  console.log('[User A] RECEIVED LIVE UPDATE:', data);
});

// 3. Connect as User B
const socketB = io('http://localhost:3000', {
  auth: { token: TOKEN_B },
});
socketB.on('connect', () => console.log('[User B] Connected! Socket ID:', socketB.id));
socketB.on('delivery:update', (data) => {
  console.log('[User B] RECEIVED LIVE UPDATE (ERROR - SHOULD NOT HAPPEN):', data);
});
