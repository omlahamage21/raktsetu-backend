const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');
const { promisePool } = require('../config/database');
const crypto = require('crypto');

// Generate JWT token
const generateToken = (payload) => {
  return jwt.sign(payload, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '24h'
  });
};

const sendOtpEmail = async (email, otp) => {
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: false,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS
    }
  });

  await transporter.sendMail({
    from: process.env.SMTP_FROM || 'no-reply@raktsetu.com',
    to: email,
    subject: 'RaktSetu Password Reset OTP',
    text: `Your OTP is ${otp}. It expires in 10 minutes.`
  });
};

// Admin Login
const adminLogin = async (req, res) => {
  try {
    const { email, username, identifier, password } = req.body;
    const loginId = (email || username || identifier || '').trim();

    if (!loginId || !password) {
      return res.status(400).json({
        success: false,
        message: 'Email/username and password are required'
      });
    }

    // Query admin by email or username
    const [admins] = await promisePool.execute(
      'SELECT * FROM admins WHERE email = ? OR username = ? LIMIT 1',
      [loginId, loginId]
    );

    if (admins.length === 0) {
      console.log(`Admin login attempt failed: User not found - ${loginId}`);
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials'
      });
    }

    const admin = admins[0];
    
    // Verify password
    let isPasswordValid = false;
    try {
      isPasswordValid = await bcrypt.compare(password, admin.password);
    } catch (bcryptError) {
      console.error('Password comparison error:', bcryptError);
      return res.status(500).json({
        success: false,
        message: 'Error verifying password'
      });
    }

    if (!isPasswordValid) {
      console.log(`Admin login attempt failed: Invalid password for ${loginId}`);
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials'
      });
    }

    // Generate JWT token
    const token = generateToken({
      id: admin.admin_id,
      role: 'admin',
      email: admin.email
    });

    // Update last login timestamp
    try {
      await promisePool.execute(
        'UPDATE admins SET last_login_at = NOW() WHERE admin_id = ?',
        [admin.admin_id]
      );
    } catch (updateError) {
      console.warn('Failed to update last_login_at:', updateError.message);
      // Continue even if update fails
    }

    console.log(`Admin login successful: ${admin.username} (${admin.email})`);

    res.json({
      success: true,
      message: 'Admin login successful',
      token,
      user: {
        id: admin.admin_id,
        username: admin.username,
        email: admin.email,
        role: 'admin'
      }
    });
  } catch (error) {
    console.error('Admin login error:', error);
    res.status(500).json({
      success: false,
      message: 'Unable to process login right now',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
};

const requestAdminPasswordOtp = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ success: false, message: 'Email is required' });
    }

    const [admins] = await promisePool.execute(
      'SELECT admin_id FROM admins WHERE email = ?',
      [email]
    );

    if (admins.length === 0) {
      return res.status(404).json({ success: false, message: 'Admin not found' });
    }

    const admin = admins[0];
    const otp = crypto.randomInt(100000, 999999).toString();
    const otpHash = await bcrypt.hash(otp, 10);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await promisePool.execute(
      'INSERT INTO admin_otps (admin_id, otp_hash, expires_at) VALUES (?, ?, ?)',
      [admin.admin_id, otpHash, expiresAt]
    );

    await sendOtpEmail(email, otp);

    res.json({ success: true, message: 'OTP sent to email' });
  } catch (error) {
    console.error('OTP request error:', error);
    res.status(500).json({ success: false, message: 'Unable to send OTP' });
  }
};

const resetAdminPasswordWithOtp = async (req, res) => {
  try {
    const { email, otp, newPassword } = req.body;
    if (!email || !otp || !newPassword) {
      return res.status(400).json({ success: false, message: 'Email, OTP, and new password are required' });
    }

    const [admins] = await promisePool.execute('SELECT admin_id FROM admins WHERE email = ?', [email]);
    if (admins.length === 0) {
      return res.status(404).json({ success: false, message: 'Admin not found' });
    }
    const admin = admins[0];

    const [otpRows] = await promisePool.execute(
      `SELECT * FROM admin_otps 
       WHERE admin_id = ? AND used = 0 AND expires_at >= NOW() 
       ORDER BY created_at DESC LIMIT 1`,
      [admin.admin_id]
    );

    if (otpRows.length === 0) {
      return res.status(400).json({ success: false, message: 'OTP invalid or expired' });
    }

    const isOtpValid = await bcrypt.compare(otp, otpRows[0].otp_hash);
    if (!isOtpValid) {
      return res.status(400).json({ success: false, message: 'Invalid OTP' });
    }

    const hashed = await bcrypt.hash(newPassword, 12);
    await promisePool.execute('UPDATE admins SET password = ? WHERE admin_id = ?', [hashed, admin.admin_id]);
    await promisePool.execute('UPDATE admin_otps SET used = 1, used_at = NOW() WHERE otp_id = ?', [otpRows[0].otp_id]);

    res.json({ success: true, message: 'Password reset successful' });
  } catch (error) {
    console.error('OTP reset error:', error);
    res.status(500).json({ success: false, message: 'Unable to reset password' });
  }
};

// Donor Register
const donorRegister = async (req, res) => {
  try {
    const {
      name,
      age,
      gender,
      blood_group,
      contact,
      email,
      address,
      city,
      state,
      password
    } = req.body;

    // Validate input
    if (!name || !age || !gender || !blood_group || !contact || !email || !password) {
      return res.status(400).json({
        success: false,
        message: 'All required fields must be provided'
      });
    }

    // Check if donor already exists
    const [existingDonors] = await promisePool.execute(
      'SELECT * FROM donors WHERE email = ? OR contact = ?',
      [email, contact]
    );

    if (existingDonors.length > 0) {
      return res.status(400).json({
        success: false,
        message: 'Donor with this email or contact already exists'
      });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 12);

    // Insert new donor
    const [result] = await promisePool.execute(
      `INSERT INTO donors (name, age, gender, blood_group, contact, email, address, city, state, password, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [name, age, gender, blood_group, contact, email, address, city, state, hashedPassword]
    );

    // Generate token
    const token = generateToken({
      id: result.insertId,
      role: 'donor',
      email: email
    });

    res.status(201).json({
      success: true,
      message: 'Donor registered successfully',
      token,
      user: {
        id: result.insertId,
        name,
        email,
        blood_group,
        role: 'donor'
      }
    });

  } catch (error) {
    console.error('Donor registration error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// Donor Login
const donorLogin = async (req, res) => {
  try {
    const { email, password } = req.body;

    // Validate input
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Email and password are required'
      });
    }

    // Find donor
    const [donors] = await promisePool.execute(
      'SELECT * FROM donors WHERE email = ? AND is_active = 1',
      [email]
    );

    if (donors.length === 0) {
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials or account inactive'
      });
    }

    const donor = donors[0];

    // Verify password
    const isPasswordValid = await bcrypt.compare(password, donor.password);
    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials'
      });
    }

    // Generate token
    const token = generateToken({
      id: donor.donor_id,
      role: 'donor',
      email: donor.email
    });

    // Update last login
    await promisePool.execute(
      'UPDATE donors SET last_login_at = NOW() WHERE donor_id = ?',
      [donor.donor_id]
    );

    res.json({
      success: true,
      message: 'Donor login successful',
      token,
      user: {
        id: donor.donor_id,
        name: donor.name,
        email: donor.email,
        blood_group: donor.blood_group,
        role: 'donor'
      }
    });

  } catch (error) {
    console.error('Donor login error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// Patient Register
const patientRegister = async (req, res) => {
  try {
    const {
      name,
      contact,
      email,
      address,
      city,
      state,
      password
    } = req.body;

    // Validate input
    if (!name || !contact || !email || !password) {
      return res.status(400).json({
        success: false,
        message: 'All required fields must be provided'
      });
    }

    // Check if patient already exists
    const [existingPatients] = await promisePool.execute(
      'SELECT * FROM patients WHERE email = ? OR contact = ?',
      [email, contact]
    );

    if (existingPatients.length > 0) {
      return res.status(400).json({
        success: false,
        message: 'Patient with this email or contact already exists'
      });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 12);

    // Insert new patient
    const [result] = await promisePool.execute(
      `INSERT INTO patients (name, contact, email, address, city, state, password) 
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [name, contact, email, address, city, state, hashedPassword]
    );

    // Generate token
    const token = generateToken({
      id: result.insertId,
      role: 'patient',
      email: email
    });

    res.status(201).json({
      success: true,
      message: 'Patient registered successfully',
      token,
      user: {
        id: result.insertId,
        name,
        email,
        role: 'patient'
      }
    });

  } catch (error) {
    console.error('Patient registration error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// Patient Login
const patientLogin = async (req, res) => {
  try {
    const { email, password } = req.body;

    // Validate input
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Email and password are required'
      });
    }

    // Find patient
    const [patients] = await promisePool.execute(
      'SELECT * FROM patients WHERE email = ?',
      [email]
    );

    if (patients.length === 0) {
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials'
      });
    }

    const patient = patients[0];

    // Verify password
    const isPasswordValid = await bcrypt.compare(password, patient.password);
    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials'
      });
    }

    // Generate token
    const token = generateToken({
      id: patient.patient_id,
      role: 'patient',
      email: patient.email
    });

    // Update last login
    await promisePool.execute(
      'UPDATE patients SET last_login_at = NOW() WHERE patient_id = ?',
      [patient.patient_id]
    );

    res.json({
      success: true,
      message: 'Patient login successful',
      token,
      user: {
        id: patient.patient_id,
        name: patient.name,
        email: patient.email,
        role: 'patient'
      }
    });

  } catch (error) {
    console.error('Patient login error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

module.exports = {
  adminLogin,
  donorRegister,
  donorLogin,
  patientRegister,
  patientLogin,
  requestAdminPasswordOtp,
  resetAdminPasswordWithOtp
}; 