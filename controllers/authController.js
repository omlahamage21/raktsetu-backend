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

const MIN_PASSWORD_LENGTH = Number(process.env.MIN_PASSWORD_LENGTH || 8);
const DEFAULT_ADMIN_USERNAME = process.env.DEFAULT_ADMIN_USERNAME || 'admin';
const DEFAULT_ADMIN_EMAIL = process.env.DEFAULT_ADMIN_EMAIL || 'admin@raktsetu.in';
const DEFAULT_ADMIN_PASSWORD = process.env.DEFAULT_ADMIN_PASSWORD || 'admin123';

const sendOtpEmail = async (email, otp) => {
  const smtpService = (process.env.SMTP_SERVICE || '').trim(); // e.g. "gmail"
  const smtpHost = (process.env.SMTP_HOST || '').trim();
  const smtpPort = Number(process.env.SMTP_PORT || 587);
  const smtpSecureEnv = (process.env.SMTP_SECURE || '').trim().toLowerCase(); // "true" | "false"
  const smtpSecure = smtpSecureEnv ? smtpSecureEnv === 'true' : smtpPort === 465;
  const smtpUser = (process.env.SMTP_USER || '').trim();
  const smtpPass = (process.env.SMTP_PASS || '').trim();

  if ((!smtpService && !smtpHost) || !smtpUser || !smtpPass) {
    throw new Error('SMTP is not configured (SMTP_SERVICE or SMTP_HOST, SMTP_USER, SMTP_PASS)');
  }

  const transportOptions = smtpService
    ? { service: smtpService, auth: { user: smtpUser, pass: smtpPass } }
    : {
        host: smtpHost,
        port: smtpPort,
        secure: smtpSecure,
        auth: { user: smtpUser, pass: smtpPass },
        tls: { rejectUnauthorized: process.env.NODE_ENV === 'production' }
      };

  const transporter = nodemailer.createTransport(transportOptions);

  try {
    await transporter.verify();
  } catch (e) {
    console.error('SMTP verify failed:', e?.message || e);
    throw new Error('SMTP connection failed. Check SMTP_* settings.');
  }

  await transporter.sendMail({
    from: process.env.SMTP_FROM || 'no-reply@raktsetu.com',
    to: email,
    subject: 'RaktSetu OTP Verification',
    text: `Your OTP is ${otp}. It expires in ${Number(process.env.OTP_EXPIRY_MINUTES || 10)} minutes.`
  });
};

const OTP_EXPIRY_MINUTES = Number(process.env.OTP_EXPIRY_MINUTES || 10);

const issueRegistrationOtp = async ({ email, role }) => {
  const otp = crypto.randomInt(100000, 999999).toString();
  const otpHash = await bcrypt.hash(otp, 10);
  const expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);

  await promisePool.execute(
    'INSERT INTO registration_otps (email, role, otp_hash, expires_at) VALUES (?, ?, ?, ?)',
    [email, role, otpHash, expiresAt]
  );

  await sendOtpEmail(email, otp);
};

const consumeRegistrationOtp = async ({ email, role, otp, consume = true }) => {
  const [rows] = await promisePool.execute(
    `SELECT * FROM registration_otps
     WHERE email = ? AND role = ? AND used = 0 AND expires_at >= NOW()
     ORDER BY created_at DESC
     LIMIT 1`,
    [email, role]
  );

  if (rows.length === 0) {
    return { ok: false, message: 'OTP invalid or expired' };
  }

  const row = rows[0];
  const isValid = await bcrypt.compare(otp, row.otp_hash);
  if (!isValid) {
    return { ok: false, message: 'Invalid OTP' };
  }

  if (consume) {
    await promisePool.execute(
      'UPDATE registration_otps SET used = 1, used_at = NOW() WHERE id = ?',
      [row.id]
    );
  }

  return { ok: true };
};

// Registration OTP: Request
const requestRegistrationOtp = async (req, res) => {
  try {
    const { email, role } = req.body;
    const normalizedEmail = (email || '').trim().toLowerCase();
    const normalizedRole = (role || '').trim();

    if (!normalizedEmail || !/^\S+@\S+\.\S+$/.test(normalizedEmail)) {
      return res.status(400).json({ success: false, message: 'Valid email is required' });
    }
    if (!['donor', 'patient', 'blood_bank'].includes(normalizedRole)) {
      return res.status(400).json({ success: false, message: 'Valid role is required' });
    }

    // Prevent duplicate registration
    if (normalizedRole === 'donor') {
      const [existing] = await promisePool.execute('SELECT donor_id FROM donors WHERE email = ? LIMIT 1', [normalizedEmail]);
      if (existing.length) return res.status(409).json({ success: false, message: 'Email already registered' });
    }
    if (normalizedRole === 'patient') {
      const [existing] = await promisePool.execute('SELECT patient_id FROM patients WHERE email = ? LIMIT 1', [normalizedEmail]);
      if (existing.length) return res.status(409).json({ success: false, message: 'Email already registered' });
    }
    if (normalizedRole === 'blood_bank') {
      const [existing] = await promisePool.execute('SELECT id FROM blood_banks WHERE email = ? LIMIT 1', [normalizedEmail]);
      if (existing.length) return res.status(409).json({ success: false, message: 'Email already registered' });
    }

    await issueRegistrationOtp({ email: normalizedEmail, role: normalizedRole });
    return res.json({ success: true, message: 'OTP sent to email' });
  } catch (error) {
    console.error('Registration OTP request error:', error);
    const smtpMissing = error.message?.includes('SMTP is not configured') || error.message?.includes('SMTP connection failed');
    return res.status(smtpMissing ? 503 : 500).json({
      success: false,
      message: smtpMissing
        ? 'Email service unavailable. Check SMTP settings and try again.'
        : 'Unable to send OTP'
    });
  }
};

// Registration OTP: Verify
const verifyRegistrationOtp = async (req, res) => {
  try {
    const { email, role, otp } = req.body;
    const normalizedEmail = (email || '').trim().toLowerCase();
    const normalizedRole = (role || '').trim();
    const normalizedOtp = (otp || '').trim();

    if (!normalizedEmail || !/^\S+@\S+\.\S+$/.test(normalizedEmail)) {
      return res.status(400).json({ success: false, message: 'Valid email is required' });
    }
    if (!['donor', 'patient', 'blood_bank'].includes(normalizedRole)) {
      return res.status(400).json({ success: false, message: 'Valid role is required' });
    }
    if (!/^\d{6}$/.test(normalizedOtp)) {
      return res.status(400).json({ success: false, message: 'Valid 6-digit OTP is required' });
    }

    // Validate only; actual consumption happens during final /register call.
    const result = await consumeRegistrationOtp({
      email: normalizedEmail,
      role: normalizedRole,
      otp: normalizedOtp,
      consume: false
    });
    if (!result.ok) {
      return res.status(400).json({ success: false, message: result.message });
    }

    return res.json({ success: true, message: 'OTP verified' });
  } catch (error) {
    console.error('Registration OTP verify error:', error);
    return res.status(500).json({ success: false, message: 'Unable to verify OTP' });
  }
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
      // Dev-time recovery: create default admin if seed is missing.
      if (
        process.env.NODE_ENV !== 'production' &&
        (loginId === DEFAULT_ADMIN_USERNAME || loginId === DEFAULT_ADMIN_EMAIL) &&
        password === DEFAULT_ADMIN_PASSWORD
      ) {
        const hashedDefault = await bcrypt.hash(DEFAULT_ADMIN_PASSWORD, 12);
        await promisePool.execute(
          'INSERT INTO admins (username, email, password) VALUES (?, ?, ?)',
          [DEFAULT_ADMIN_USERNAME, DEFAULT_ADMIN_EMAIL, hashedDefault]
        );
        const [newAdmins] = await promisePool.execute(
          'SELECT * FROM admins WHERE email = ? OR username = ? LIMIT 1',
          [loginId, loginId]
        );
        if (newAdmins.length > 0) {
          admins.push(newAdmins[0]);
        }
      }
    }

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

    // Legacy compatibility: handle accidental plain-text admin password rows.
    if (!isPasswordValid && admin.password === password) {
      isPasswordValid = true;
      try {
        const migratedHash = await bcrypt.hash(password, 12);
        await promisePool.execute(
          'UPDATE admins SET password = ? WHERE admin_id = ?',
          [migratedHash, admin.admin_id]
        );
      } catch (migrationError) {
        console.warn('Admin password hash migration failed:', migrationError.message);
      }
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
    if (String(newPassword).length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({ success: false, message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` });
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
      password,
      registrationOtp
    } = req.body;

    // Validate input
    if (!name || !age || !gender || !blood_group || !contact || !email || !password) {
      return res.status(400).json({
        success: false,
        message: 'All required fields must be provided'
      });
    }
    if (String(password).length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({
        success: false,
        message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters`
      });
    }

    if (!registrationOtp || !/^\d{6}$/.test(String(registrationOtp).trim())) {
      return res.status(400).json({
        success: false,
        message: 'Email OTP verification is required to complete registration'
      });
    }

    const otpResult = await consumeRegistrationOtp({
      email: String(email).trim().toLowerCase(),
      role: 'donor',
      otp: String(registrationOtp).trim()
    });
    if (!otpResult.ok) {
      return res.status(400).json({ success: false, message: otpResult.message });
    }

    // Donation eligibility: age 18-60
    const ageNum = parseInt(age, 10);
    if (isNaN(ageNum) || ageNum < 18 || ageNum > 60) {
      return res.status(400).json({
        success: false,
        message: 'Age must be between 18 and 60 to donate blood'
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
      password,
      registrationOtp
    } = req.body;

    // Validate input
    if (!name || !contact || !email || !password) {
      return res.status(400).json({
        success: false,
        message: 'All required fields must be provided'
      });
    }
    if (String(password).length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({
        success: false,
        message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters`
      });
    }

    if (!registrationOtp || !/^\d{6}$/.test(String(registrationOtp).trim())) {
      return res.status(400).json({
        success: false,
        message: 'Email OTP verification is required to complete registration'
      });
    }

    const otpResult = await consumeRegistrationOtp({
      email: String(email).trim().toLowerCase(),
      role: 'patient',
      otp: String(registrationOtp).trim()
    });
    if (!otpResult.ok) {
      return res.status(400).json({ success: false, message: otpResult.message });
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

// Donor Forgot Password
const requestDonorPasswordOtp = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ success: false, message: 'Email is required' });
    }

    const [donors] = await promisePool.execute(
      'SELECT donor_id FROM donors WHERE email = ? AND is_active = 1',
      [email]
    );

    if (donors.length === 0) {
      return res.status(404).json({ success: false, message: 'Donor account not found' });
    }

    const donor = donors[0];
    const otp = crypto.randomInt(100000, 999999).toString();
    const otpHash = await bcrypt.hash(otp, 10);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await promisePool.execute(
      'INSERT INTO donor_otps (donor_id, otp_hash, expires_at) VALUES (?, ?, ?)',
      [donor.donor_id, otpHash, expiresAt]
    );

    await sendOtpEmail(email, otp);

    res.json({ success: true, message: 'OTP sent to your email' });
  } catch (error) {
    console.error('Donor OTP request error:', error);
    res.status(500).json({ success: false, message: 'Unable to send OTP' });
  }
};

const resetDonorPasswordWithOtp = async (req, res) => {
  try {
    const { email, otp, newPassword } = req.body;
    if (!email || !otp || !newPassword) {
      return res.status(400).json({ success: false, message: 'Email, OTP, and new password are required' });
    }
    if (String(newPassword).length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({ success: false, message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` });
    }

    const [donors] = await promisePool.execute('SELECT donor_id FROM donors WHERE email = ?', [email]);
    if (donors.length === 0) {
      return res.status(404).json({ success: false, message: 'Donor not found' });
    }
    const donor = donors[0];

    const [otpRows] = await promisePool.execute(
      `SELECT * FROM donor_otps 
       WHERE donor_id = ? AND used = 0 AND expires_at >= NOW() 
       ORDER BY created_at DESC LIMIT 1`,
      [donor.donor_id]
    );

    if (otpRows.length === 0) {
      return res.status(400).json({ success: false, message: 'OTP invalid or expired' });
    }

    const isOtpValid = await bcrypt.compare(otp, otpRows[0].otp_hash);
    if (!isOtpValid) {
      return res.status(400).json({ success: false, message: 'Invalid OTP' });
    }

    const hashed = await bcrypt.hash(newPassword, 12);
    await promisePool.execute('UPDATE donors SET password = ? WHERE donor_id = ?', [hashed, donor.donor_id]);
    await promisePool.execute('UPDATE donor_otps SET used = 1, used_at = NOW() WHERE otp_id = ?', [otpRows[0].otp_id]);

    res.json({ success: true, message: 'Password reset successful' });
  } catch (error) {
    console.error('Donor OTP reset error:', error);
    res.status(500).json({ success: false, message: 'Unable to reset password' });
  }
};

// Patient Forgot Password
const requestPatientPasswordOtp = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ success: false, message: 'Email is required' });
    }

    const [patients] = await promisePool.execute(
      'SELECT patient_id FROM patients WHERE email = ?',
      [email]
    );

    if (patients.length === 0) {
      return res.status(404).json({ success: false, message: 'Patient account not found' });
    }

    const patient = patients[0];
    const otp = crypto.randomInt(100000, 999999).toString();
    const otpHash = await bcrypt.hash(otp, 10);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await promisePool.execute(
      'INSERT INTO patient_otps (patient_id, otp_hash, expires_at) VALUES (?, ?, ?)',
      [patient.patient_id, otpHash, expiresAt]
    );

    await sendOtpEmail(email, otp);

    res.json({ success: true, message: 'OTP sent to your email' });
  } catch (error) {
    console.error('Patient OTP request error:', error);
    res.status(500).json({ success: false, message: 'Unable to send OTP' });
  }
};

const resetPatientPasswordWithOtp = async (req, res) => {
  try {
    const { email, otp, newPassword } = req.body;
    if (!email || !otp || !newPassword) {
      return res.status(400).json({ success: false, message: 'Email, OTP, and new password are required' });
    }
    if (String(newPassword).length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({ success: false, message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` });
    }

    const [patients] = await promisePool.execute('SELECT patient_id FROM patients WHERE email = ?', [email]);
    if (patients.length === 0) {
      return res.status(404).json({ success: false, message: 'Patient not found' });
    }
    const patient = patients[0];

    const [otpRows] = await promisePool.execute(
      `SELECT * FROM patient_otps 
       WHERE patient_id = ? AND used = 0 AND expires_at >= NOW() 
       ORDER BY created_at DESC LIMIT 1`,
      [patient.patient_id]
    );

    if (otpRows.length === 0) {
      return res.status(400).json({ success: false, message: 'OTP invalid or expired' });
    }

    const isOtpValid = await bcrypt.compare(otp, otpRows[0].otp_hash);
    if (!isOtpValid) {
      return res.status(400).json({ success: false, message: 'Invalid OTP' });
    }

    const hashed = await bcrypt.hash(newPassword, 12);
    await promisePool.execute('UPDATE patients SET password = ? WHERE patient_id = ?', [hashed, patient.patient_id]);
    await promisePool.execute('UPDATE patient_otps SET used = 1, used_at = NOW() WHERE otp_id = ?', [otpRows[0].otp_id]);

    res.json({ success: true, message: 'Password reset successful' });
  } catch (error) {
    console.error('Patient OTP reset error:', error);
    res.status(500).json({ success: false, message: 'Unable to reset password' });
  }
};

// Blood Bank Register
const bloodBankRegister = async (req, res) => {
  try {
    const { name, license_number, city, state, address, pincode, contact, email, password, registrationOtp } = req.body;
    if (!name || !city || !state || !contact || !email || !password) {
      return res.status(400).json({ success: false, message: 'Name, city, state, contact, email and password are required' });
    }
    if (String(password).length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({ success: false, message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` });
    }

    if (!registrationOtp || !/^\d{6}$/.test(String(registrationOtp).trim())) {
      return res.status(400).json({
        success: false,
        message: 'Email OTP verification is required to complete registration'
      });
    }

    const otpResult = await consumeRegistrationOtp({
      email: String(email).trim().toLowerCase(),
      role: 'blood_bank',
      otp: String(registrationOtp).trim()
    });
    if (!otpResult.ok) {
      return res.status(400).json({ success: false, message: otpResult.message });
    }

    const [existing] = await promisePool.execute('SELECT id FROM blood_banks WHERE email = ?', [email]);
    if (existing.length > 0) {
      return res.status(409).json({ success: false, message: 'Email already registered' });
    }

    const hashed = await bcrypt.hash(password, 12);
    const [result] = await promisePool.execute(
      `INSERT INTO blood_banks (name, license_number, city, state, address, pincode, contact, email, password) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [name, license_number || null, city, state, address || null, pincode || null, contact, email, hashed]
    );

    const bankId = result.insertId;
    try {
      const bloodGroups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
      const components = ['Whole Blood', 'Plasma', 'Platelets', 'RBC'];
      for (const bg of bloodGroups) {
        for (const comp of components) {
          await promisePool.execute(
            'INSERT INTO blood_inventory (blood_bank_id, blood_group, component, units_available) VALUES (?, ?, ?, 0)',
            [bankId, bg, comp]
          );
        }
      }
    } catch (invErr) {
      console.warn('Blood inventory init skipped (table may not exist):', invErr.message);
    }

    const token = generateToken({ id: bankId, role: 'blood_bank', email });
    res.status(201).json({
      success: true,
      message: 'Blood bank registered successfully',
      token,
      user: { id: bankId, name, email, city, state, role: 'blood_bank' }
    });
  } catch (error) {
    console.error('Blood bank register error:', error);
    res.status(500).json({ success: false, message: 'Unable to register blood bank' });
  }
};

// Blood Bank Login
const bloodBankLogin = async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Email and password are required' });
    }

    const [banks] = await promisePool.execute(
      'SELECT * FROM blood_banks WHERE email = ? AND is_active = 1',
      [email]
    );
    if (banks.length === 0) {
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }
    const bank = banks[0];

    const isValid = await bcrypt.compare(password, bank.password);
    if (!isValid) {
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }

    try {
      await promisePool.execute('UPDATE blood_banks SET last_login_at = NOW() WHERE id = ?', [bank.id]);
    } catch (e) { /* ignore */ }

    const token = generateToken({ id: bank.id, role: 'blood_bank', email: bank.email });
    res.json({
      success: true,
      message: 'Login successful',
      token,
      user: {
        id: bank.id,
        name: bank.name,
        email: bank.email,
        city: bank.city,
        state: bank.state,
        role: 'blood_bank'
      }
    });
  } catch (error) {
    console.error('Blood bank login error:', error);
    res.status(500).json({ success: false, message: 'Unable to process login' });
  }
};

module.exports = {
  adminLogin,
  donorRegister,
  donorLogin,
  patientRegister,
  patientLogin,
  bloodBankRegister,
  bloodBankLogin,
  requestAdminPasswordOtp,
  resetAdminPasswordWithOtp,
  requestDonorPasswordOtp,
  resetDonorPasswordWithOtp,
  requestPatientPasswordOtp,
  resetPatientPasswordWithOtp,
  requestRegistrationOtp,
  verifyRegistrationOtp
}; 