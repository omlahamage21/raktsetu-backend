const express = require('express');
const router = express.Router();
const patientController = require('../controllers/patientController');
const { authenticateToken, authenticatePatient } = require('../middleware/auth');

// Public routes (no authentication required)
router.get('/search', patientController.searchBlood);
router.get('/stock', patientController.getBloodStock);
router.get('/camps', patientController.getUpcomingCamps);

// Protected routes (authentication required)
router.use(authenticateToken);
router.use(authenticatePatient);

// Blood request management
router.post('/request', patientController.requestBlood);
router.get('/requests', patientController.getPatientRequests);

// Profile management
router.get('/profile', patientController.getPatientProfile);
router.put('/profile', patientController.updatePatientProfile);

module.exports = router; 