const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');

const {
  getDeliveries,
  getDeliveryById,
  redeliverDelivery,
} = require('../controllers/deliveryControllers');

const router = express.Router();

router.get('/', authMiddleware, getDeliveries);
router.get('/:id', authMiddleware, getDeliveryById);
router.post('/:id/redeliver', authMiddleware, redeliverDelivery);

module.exports = router;