const jwt = require('jsonwebtoken');
const { promisePool } = require('../config/database');

// Middleware to verify JWT token
const authenticateToken = async (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ 
      success: false, 
      message: 'Access token required' 
    });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded;
    next();
  } catch (error) {
    return res.status(403).json({ 
      success: false, 
      message: 'Invalid or expired token' 
    });
  }
};

// Middleware to verify admin role
const authenticateAdmin = async (req, res, next) => {
  try {
    const [rows] = await promisePool.execute(
      'SELECT * FROM admins WHERE admin_id = ?',
      [req.user.id]
    );

    if (rows.length === 0) {
      return res.status(403).json({ 
        success: false, 
        message: 'Admin access required' 
      });
    }

    req.admin = rows[0];
    next();
  } catch (error) {
    return res.status(500).json({ 
      success: false, 
      message: 'Server error' 
    });
  }
};

// Middleware to verify donor role
const authenticateDonor = async (req, res, next) => {
  try {
    const [rows] = await promisePool.execute(
      'SELECT * FROM donors WHERE donor_id = ? AND is_active = 1',
      [req.user.id]
    );

    if (rows.length === 0) {
      return res.status(403).json({ 
        success: false, 
        message: 'Donor access required' 
      });
    }

    req.donor = rows[0];
    next();
  } catch (error) {
    return res.status(500).json({ 
      success: false, 
      message: 'Server error' 
    });
  }
};

// Middleware to verify patient role
const authenticatePatient = async (req, res, next) => {
  try {
    const [rows] = await promisePool.execute(
      'SELECT * FROM patients WHERE patient_id = ?',
      [req.user.id]
    );

    if (rows.length === 0) {
      return res.status(403).json({ 
        success: false, 
        message: 'Patient access required' 
      });
    }

    req.patient = rows[0];
    next();
  } catch (error) {
    return res.status(500).json({ 
      success: false, 
      message: 'Server error' 
    });
  }
};

// Middleware to verify blood bank role
const authenticateBloodBank = async (req, res, next) => {
  try {
    const [rows] = await promisePool.execute(
      'SELECT * FROM blood_banks WHERE id = ? AND is_active = 1',
      [req.user.id]
    );

    if (rows.length === 0) {
      return res.status(403).json({ 
        success: false, 
        message: 'Blood bank access required' 
      });
    }

    req.bloodBank = rows[0];
    next();
  } catch (error) {
    return res.status(500).json({ 
      success: false, 
      message: 'Server error' 
    });
  }
};

module.exports = {
  authenticateToken,
  authenticateAdmin,
  authenticateDonor,
  authenticatePatient,
  authenticateBloodBank
}; 