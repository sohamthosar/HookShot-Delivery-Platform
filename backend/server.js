require('dotenv').config();

const http = require('http');
const express = require('express');
const connectDB = require('./config/db');
const cookieParser = require('cookie-parser');
const cors = require('cors');
const { initSocket } = require('./utils/socket');

const authRoutes = require('./routes/authRoutes');
const endpointRoutes = require('./routes/endpointRoutes');
const eventRoutes = require('./routes/eventRoutes');
const deliveryRoutes = require('./routes/deliveryRoutes');

const app = express();
const server = http.createServer(app);

connectDB();

app.use(express.json());
app.use(cookieParser());
app.use(cors({
    origin: "http://localhost:5173",
    credentials: true
}));

app.use('/api/auth', authRoutes);
app.use('/api/endpoints', endpointRoutes);
app.use('/api/events', eventRoutes);
app.use('/api/deliveries', deliveryRoutes);

// Initialize Socket.io + Redis Pub/Sub subscriber
initSocket(server);

server.listen(3000, () => {
    console.log("Server has started on port 3000");
});