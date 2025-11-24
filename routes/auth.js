const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { body } = require('express-validator');

// Admin routes
router.post('/admin/login', authController.adminLogin);
router.post(
  '/forgot-password',
  body('email').isEmail(),
  authController.requestAdminPasswordOtp
);
router.post(
  '/verify-otp',
  body('email').isEmail(),
  body('otp').isLength({ min: 6, max: 6 }),
  body('newPassword').isLength({ min: 6 }),
  authController.resetAdminPasswordWithOtp
);

// Backward compatible admin specific aliases
router.post('/admin/forgot', body('email').isEmail(), authController.requestAdminPasswordOtp);
router.post(
  '/admin/reset',
  body('email').isEmail(),
  body('otp').isLength({ min: 6, max: 6 }),
  body('newPassword').isLength({ min: 6 }),
  authController.resetAdminPasswordWithOtp
);

// Donor routes
router.post('/donor/register', authController.donorRegister);
router.post('/donor/login', authController.donorLogin);

// Patient routes
router.post('/patient/register', authController.patientRegister);
router.post('/patient/login', authController.patientLogin);

module.exports = router; 