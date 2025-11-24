const express = require('express');
const router = express.Router();
const donorController = require('../controllers/donorController');
const { authenticateToken, authenticateDonor } = require('../middleware/auth'); 

// Protected
router.use(authenticateToken);
router.use(authenticateDonor);

router.get('/profile', donorController.getDonorProfile);
router.put('/profile', donorController.updateDonorProfile);
router.get('/history', donorController.getDonationHistory);
router.post('/camps/register', donorController.registerForCamp);
router.get('/camps/registrations', donorController.getMyCampRegistrations);
router.get('/camps/:camp_id/check', donorController.checkCampRegistration);

module.exports = router;
