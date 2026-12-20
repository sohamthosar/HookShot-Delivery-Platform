// Fake burst of jobs to test endpoint rate limiter
const axios = require('axios');

const API_URL = 'http://localhost:3000/api/events';
const TOKEN = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VySWQiOiI2YWNhMzU2NjE4YzAxMjhiODc2YjFkZTkiLCJpYXQiOjE3OTc3NDUzMjEsImV4cCI6MTc5Nzc0NjIyMX0.dEF5tSem5osliA8IV5ipibOFrdoGZWLXkWU2PhQAS-s';

async function sendEvent(i) {
  try {
    const response = await axios.post(
      API_URL,
      {
        type: 'order.created',
        data: {
          orderId: `RATE-${i}`,
          customer: 'Test Customer',
          amount: 1500,
          currency: 'INR',
        },
      },
      {
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${TOKEN}`,
          'Idempotency-Key': `rate-burst-${Date.now()}-${i}`,
        },
      }
    );

    console.log(`Event ${i} submitted:`, response.status);
  } catch (error) {
    console.log(
      `Event ${i} failed:`,
      error.response?.data || error.message
    );
  }
}

async function runTest() {
  await Promise.all(
    Array.from({ length: 10 }, (_, i) => sendEvent(i + 1))
  );
}

runTest();