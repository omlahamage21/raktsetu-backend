const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { promisePool } = require('../config/database');

// Generate JWT token
const generateToken = (payload) => {
  return jwt.sign(payload, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '24h'
  });
};

// Unified User Login - checks both donors and patients tables
const userLogin = async (req, res) => {
  try {
    const { email, password } = req.body;

    // Validate input
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Email and password are required'
      });
    }

    // First, check in donors table
    const [donors] = await promisePool.execute(
      'SELECT * FROM donors WHERE email = ? AND is_active = 1',
      [email]
    );

    if (donors.length > 0) {
      const donor = donors[0];
      
      // Verify password
      const isPasswordValid = await bcrypt.compare(password, donor.password);
      if (isPasswordValid) {
        // Generate token
        const token = generateToken({
          id: donor.donor_id,
          role: 'donor',
          email: donor.email
        });

        return res.json({
          success: true,
          message: 'Login successful',
          token,
          user: {
            id: donor.donor_id,
            name: donor.name,
            email: donor.email,
            role: 'donor'
          }
        });
      }
    }

    // If not found in donors or password doesn't match, check patients table
    const [patients] = await promisePool.execute(
      'SELECT * FROM patients WHERE email = ?',
      [email]
    );

    if (patients.length > 0) {
      const patient = patients[0];
      
      // Verify password
      const isPasswordValid = await bcrypt.compare(password, patient.password);
      if (isPasswordValid) {
        // Generate token
        const token = generateToken({
          id: patient.patient_id,
          role: 'patient',
          email: patient.email
        });

        return res.json({
          success: true,
          message: 'Login successful',
          token,
          user: {
            id: patient.patient_id,
            name: patient.name,
            email: patient.email,
            role: 'patient'
          }
        });
      }
    }

    // If not found in either table or password doesn't match
    return res.status(404).json({
      success: false,
      message: 'Invalid credentials or account not found'
    });

  } catch (error) {
    console.error('User login error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// Route for unified login
router.post('/login', userLogin);

module.exports = router;
