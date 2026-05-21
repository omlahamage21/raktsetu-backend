const express = require('express');
const router = express.Router();
const adminController = require('../controllers/adminController');
const { authenticateToken, authenticateAdmin } = require('../middleware/auth');

// Apply authentication middleware to all routes
router.use(authenticateToken);
router.use(authenticateAdmin);

// Dashboard
router.get('/dashboard', adminController.getDashboardStats);

// Donor management
router.get('/donors', adminController.getAllDonors);
router.delete('/donors/:donor_id', adminController.deleteDonor);

// Request management
router.get('/requests', adminController.getAllRequests);
router.put('/requests/:request_id/status', adminController.updateRequestStatus);

// Stock management
router.get('/stock', adminController.getBloodStock);
router.put('/stock', adminController.updateBloodStock);

// Hospital requests
router.get('/hospital-requests', adminController.listHospitalRequests);
router.put('/hospital-requests/:id/status', adminController.updateHospitalRequestStatus);
router.put('/hospital-requests/:id/fulfill', adminController.fulfillHospitalRequest);
router.put('/hospital-requests/:id/reject', adminController.rejectHospitalRequest);

// Camp registrations
router.get('/camp-registrations', adminController.getCampRegistrations);
router.get('/camp-registrations/:camp_id/stats', adminController.getCampRegistrationStats);
router.put('/camp-registrations/:id/approve', adminController.approveCampParticipant);

module.exports = router; 