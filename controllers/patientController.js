const { promisePool } = require('../config/database');

// Search for blood availability
const searchBlood = async (req, res) => {
  try {
    const { blood_group, city, state } = req.query;

    let query = `
      SELECT d.donor_id, d.name, d.blood_group, d.city, d.state, d.contact, d.last_donation_date
      FROM donors d 
      WHERE d.is_active = 1
    `;
    let params = [];

    if (blood_group) {
      query += ' AND d.blood_group = ?';
      params.push(blood_group);
    }

    if (city) {
      query += ' AND d.city LIKE ?';
      params.push(`%${city}%`);
    }

    if (state) {
      query += ' AND d.state LIKE ?';
      params.push(`%${state}%`);
    }

    query += ' ORDER BY COALESCE(d.last_donation_date, "1970-01-01") ASC, d.created_at DESC';

    const [donors] = await promisePool.execute(query, params);

    // Get stock information only if a blood group is provided
    let stock = [];
    if (blood_group) {
      const [stockRows] = await promisePool.execute(
        'SELECT blood_group, units_available FROM stock WHERE blood_group = ?',
        [blood_group]
      );
      stock = stockRows;
    }

    res.json({
      success: true,
      data: {
        donors,
        stock: stock[0] || (blood_group ? { blood_group, units_available: 0 } : null)
      }
    });

  } catch (error) {
    console.error('Search blood error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// Request blood
const requestBlood = async (req, res) => {
  try {
    const patient_id = req.user.id;
    const {
      blood_group,
      quantity,
      hospital_name,
      urgency,
      reason
    } = req.body;

    if (!blood_group || !quantity || !hospital_name) {
      return res.status(400).json({
        success: false,
        message: 'Blood group, quantity, and hospital name are required'
      });
    }

    // Check if blood is available in stock
    const [stock] = await promisePool.execute(
      'SELECT units_available FROM stock WHERE blood_group = ?',
      [blood_group]
    );

    if (stock.length === 0 || stock[0].units_available < quantity) {
      return res.status(400).json({
        success: false,
        message: 'Insufficient blood stock available'
      });
    }

    // Create blood request
    const [result] = await promisePool.execute(
      `INSERT INTO requests (patient_id, blood_group, quantity, hospital_name, urgency, reason) 
       VALUES (?, ?, ?, ?, ?, ?)`,
      [patient_id, blood_group, quantity, hospital_name, urgency || 'Medium', reason]
    );

    res.status(201).json({
      success: true,
      message: 'Blood request submitted successfully',
      data: { request_id: result.insertId }
    });

  } catch (error) {
    console.error('Request blood error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// Get patient's blood requests
const getPatientRequests = async (req, res) => {
  try {
    const patient_id = req.user.id;

    const [requests] = await promisePool.execute(
      `SELECT request_id, blood_group, quantity, hospital_name, urgency, status, reason, request_date 
       FROM requests 
       WHERE patient_id = ? 
       ORDER BY request_date DESC`,
      [patient_id]
    );

    res.json({
      success: true,
      data: requests
    });

  } catch (error) {
    console.error('Get patient requests error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// Get patient profile
const getPatientProfile = async (req, res) => {
  try {
    const patient_id = req.user.id;

    const [patients] = await promisePool.execute(
      'SELECT patient_id, name, contact, email, address, city, state FROM patients WHERE patient_id = ?',
      [patient_id]
    );

    if (patients.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Patient not found'
      });
    }

    res.json({
      success: true,
      data: patients[0]
    });

  } catch (error) {
    console.error('Get patient profile error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// Update patient profile
const updatePatientProfile = async (req, res) => {
  try {
    const patient_id = req.user.id;
    const {
      name,
      contact,
      email,
      address,
      city,
      state
    } = req.body;

    // Check if email or contact already exists for other patients
    const [existingPatients] = await promisePool.execute(
      'SELECT patient_id FROM patients WHERE (email = ? OR contact = ?) AND patient_id != ?',
      [email, contact, patient_id]
    );

    if (existingPatients.length > 0) {
      return res.status(400).json({
        success: false,
        message: 'Email or contact already exists'
      });
    }

    const [result] = await promisePool.execute(
      `UPDATE patients SET name = ?, contact = ?, email = ?, address = ?, city = ?, state = ? 
       WHERE patient_id = ?`,
      [name, contact, email, address, city, state, patient_id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: 'Patient not found'
      });
    }

    res.json({
      success: true,
      message: 'Profile updated successfully'
    });

  } catch (error) {
    console.error('Update patient profile error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// Get blood stock for patients
const getBloodStock = async (req, res) => {
  try {
    const [stock] = await promisePool.execute(
      'SELECT blood_group, units_available FROM stock ORDER BY blood_group'
    );

    res.json({
      success: true,
      data: stock
    });

  } catch (error) {
    console.error('Get blood stock error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// Get upcoming camps
const getUpcomingCamps = async (_req, res) => {
  try {
    const [camps] = await promisePool.execute(
      `SELECT id as camp_id, camp_name, date, start_time, end_time, location, organizer, description 
       FROM camps 
       WHERE date >= CURDATE() 
       ORDER BY date ASC, start_time ASC 
       LIMIT 6`
    );

    res.json({ success: true, data: camps });
  } catch (error) {
    console.error('Get upcoming camps error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

module.exports = {
  searchBlood,
  requestBlood,
  getPatientRequests,
  getPatientProfile,
  updatePatientProfile,
  getBloodStock,
  getUpcomingCamps
}; 