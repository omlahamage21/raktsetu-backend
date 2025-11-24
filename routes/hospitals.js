const express = require('express');
const router = express.Router();

const hospitalController = require('../controllers/hospitalController');
const { authenticateToken, authenticateAdmin } = require('../middleware/auth');

// Public endpoint for hospitals to raise requests
router.post('/requests', hospitalController.createHospitalRequest);

// Admin-only endpoints
router.use(authenticateToken, authenticateAdmin);
router.get('/', hospitalController.listHospitals);
router.get('/requests', hospitalController.listHospitalRequests);
router.put('/requests/:id/status', hospitalController.updateHospitalRequestStatus);

module.exports = router;

