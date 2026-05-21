const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { body } = require('express-validator');
const { validateRequest } = require('../middleware/validate');

// Registration OTP (email-based)
router.post(
  '/registration/request-otp',
  body('email').isEmail(),
  body('role').isString(),
  validateRequest,
  authController.requestRegistrationOtp
);
router.post(
  '/registration/verify-otp',
  body('email').isEmail(),
  body('role').isString(),
  body('otp').isLength({ min: 6, max: 6 }),
  validateRequest,
  authController.verifyRegistrationOtp
);

// Admin routes
router.post('/admin/login', authController.adminLogin);
router.post(
  '/forgot-password',
  body('email').isEmail(),
  validateRequest,
  authController.requestAdminPasswordOtp
);
router.post(
  '/verify-otp',
  body('email').isEmail(),
  body('otp').isLength({ min: 6, max: 6 }),
  body('newPassword').isLength({ min: 8 }),
  validateRequest,
  authController.resetAdminPasswordWithOtp
);

// Backward compatible admin specific aliases
router.post('/admin/forgot', body('email').isEmail(), validateRequest, authController.requestAdminPasswordOtp);
router.post(
  '/admin/reset',
  body('email').isEmail(),
  body('otp').isLength({ min: 6, max: 6 }),
  body('newPassword').isLength({ min: 8 }),
  validateRequest,
  authController.resetAdminPasswordWithOtp
);

// Donor routes
router.post('/donor/register', authController.donorRegister);
router.post('/donor/login', authController.donorLogin);
router.post('/donor/forgot', body('email').isEmail(), validateRequest, authController.requestDonorPasswordOtp);
router.post('/donor/reset',
  body('email').isEmail(),
  body('otp').isLength({ min: 6, max: 6 }),
  body('newPassword').isLength({ min: 8 }),
  validateRequest,
  authController.resetDonorPasswordWithOtp
);

// Patient routes
router.post('/patient/register', authController.patientRegister);
router.post('/patient/login', authController.patientLogin);
router.post('/patient/forgot', body('email').isEmail(), validateRequest, authController.requestPatientPasswordOtp);
router.post('/patient/reset',
  body('email').isEmail(),
  body('otp').isLength({ min: 6, max: 6 }),
  body('newPassword').isLength({ min: 8 }),
  validateRequest,
  authController.resetPatientPasswordWithOtp
);

// Blood Bank routes
router.post('/blood-bank/register', authController.bloodBankRegister);
router.post('/blood-bank/login', authController.bloodBankLogin);

module.exports = router; 