const express = require('express');
const router = express.Router();
const bloodBankController = require('../controllers/bloodBankController');
const { authenticateToken, authenticateBloodBank } = require('../middleware/auth');

router.use(authenticateToken);
router.use(authenticateBloodBank);

router.get('/profile', bloodBankController.getProfile);
router.get('/inventory', bloodBankController.getInventory);
router.put('/inventory', bloodBankController.updateInventory);
router.put('/inventory/bulk', bloodBankController.bulkUpdateInventory);
router.get('/dashboard', bloodBankController.getDashboardStats);

module.exports = router;
