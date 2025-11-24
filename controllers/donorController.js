const { promisePool } = require('../config/database');
const bcrypt = require('bcryptjs'); // safer for Windows


// ==================
// Get donor profile (Protected)
// ==================
const getDonorProfile = async (req, res) => {
  try {
    const donor_id = req.user.id;
    const [donors] = await promisePool.execute(
      'SELECT donor_id, name, age, gender, blood_group, contact, email, address, city, state, last_donation_date FROM donors WHERE donor_id = ?',
      [donor_id]
    );

    if (donors.length === 0) {
      return res.status(404).json({ success: false, message: 'Donor not found' });
    }

    res.json({ success: true, data: donors[0] });

  } catch (error) {
    console.error('Get donor profile error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// ==================
// Update donor profile (Protected)
// ==================
const updateDonorProfile = async (req, res) => {
  try {
    const donor_id = req.user.id;
    const {
      name,
      age,
      gender,
      blood_group,
      contact,
      email,
      address,
      city,
      state
    } = req.body;

    const [existingDonors] = await promisePool.execute(
      'SELECT donor_id FROM donors WHERE (email = ? OR contact = ?) AND donor_id != ?',
      [email, contact, donor_id]
    );

    if (existingDonors.length > 0) {
      return res.status(400).json({ success: false, message: 'Email or contact already exists' });
    }

    const [result] = await promisePool.execute(
      `UPDATE donors SET name = ?, age = ?, gender = ?, blood_group = ?, 
                        contact = ?, email = ?, address = ?, city = ?, state = ? 
       WHERE donor_id = ?`,
      [name, age, gender, blood_group, contact, email, address, city, state, donor_id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Donor not found' });
    }

    res.json({ success: true, message: 'Profile updated successfully' });

  } catch (error) {
    console.error('Update donor profile error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// ==================
// Get donation history (Protected)
// ==================
const getDonationHistory = async (req, res) => {
  try {
    const donor_id = req.user.id;

    const [donors] = await promisePool.execute(
      'SELECT last_donation_date FROM donors WHERE donor_id = ?',
      [donor_id]
    );

    if (donors.length === 0) {
      return res.status(404).json({ success: false, message: 'Donor not found' });
    }

    // Fetch donation history entries
    const [donations] = await promisePool.execute(
      'SELECT donation_id, donation_date, location, notes FROM donation_history WHERE donor_id = ? ORDER BY donation_date DESC',
      [donor_id]
    );

    res.json({
      success: true,
      data: {
        last_donation_date: donors[0].last_donation_date,
        donations
      }
    });

  } catch (error) {
    console.error('Get donation history error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// ==================
// Register for camp (Protected)
// ==================
const registerForCamp = async (req, res) => {
  try {
    const donor_id = req.user.id;
    const { camp_id, slot_time } = req.body;

    if (!camp_id || !slot_time) {
      return res.status(400).json({ 
        success: false, 
        message: 'Camp ID and slot time are required' 
      });
    }

    // Check if camp exists and is upcoming
    const [camps] = await promisePool.execute(
      `SELECT id, date, start_time, end_time, max_slots 
       FROM camps 
       WHERE id = ? AND date >= CURDATE()`,
      [camp_id]
    );

    if (camps.length === 0) {
      return res.status(404).json({ 
        success: false, 
        message: 'Camp not found or has already passed' 
      });
    }

    const camp = camps[0];

    // Validate slot time is within camp hours
    const slotTime = slot_time.slice(0, 5); // HH:MM format
    if (slotTime < camp.start_time.slice(0, 5) || slotTime > camp.end_time.slice(0, 5)) {
      return res.status(400).json({ 
        success: false, 
        message: 'Slot time must be within camp hours' 
      });
    }

    // Check if donor is already registered
    const [existing] = await promisePool.execute(
      'SELECT id FROM camp_registrations WHERE camp_id = ? AND donor_id = ?',
      [camp_id, donor_id]
    );

    if (existing.length > 0) {
      return res.status(400).json({ 
        success: false, 
        message: 'You are already registered for this camp' 
      });
    }

    // Check available slots
    const [registrations] = await promisePool.execute(
      'SELECT COUNT(*) as count FROM camp_registrations WHERE camp_id = ? AND status != "Cancelled"',
      [camp_id]
    );

    if (registrations[0].count >= (camp.max_slots || 50)) {
      return res.status(400).json({ 
        success: false, 
        message: 'Camp is full. No slots available' 
      });
    }

    // Format slot_time to HH:MM:SS format for TIME type
    const formattedSlotTime = slot_time.includes(':') && slot_time.length === 5 
      ? `${slot_time}:00` 
      : slot_time;

    // Register donor for camp
    await promisePool.execute(
      'INSERT INTO camp_registrations (camp_id, donor_id, slot_time, status) VALUES (?, ?, ?, ?)',
      [camp_id, donor_id, formattedSlotTime, 'Registered']
    );

    res.json({ 
      success: true, 
      message: 'Successfully registered for the camp' 
    });

  } catch (error) {
    console.error('Register for camp error:', error);
    console.error('Error details:', {
      message: error.message,
      code: error.code,
      sqlMessage: error.sqlMessage,
      sqlState: error.sqlState
    });
    
    // Check if it's a table doesn't exist error
    if (error.code === 'ER_NO_SUCH_TABLE' || error.sqlMessage?.includes("doesn't exist")) {
      return res.status(500).json({ 
        success: false, 
        message: 'Database table not found. Please run the migration: camp_registrations table is missing.' 
      });
    }
    
    res.status(500).json({ 
      success: false, 
      message: error.sqlMessage || error.message || 'Server error' 
    });
  }
};

// ==================
// Get donor's camp registrations (Protected)
// ==================
const getMyCampRegistrations = async (req, res) => {
  try {
    const donor_id = req.user.id;

    const [registrations] = await promisePool.execute(
      `SELECT cr.id, cr.camp_id, cr.slot_time, cr.status, cr.registered_at,
              c.camp_name, c.date, c.start_time, c.end_time, c.location, c.organizer
       FROM camp_registrations cr
       JOIN camps c ON cr.camp_id = c.id
       WHERE cr.donor_id = ?
       ORDER BY c.date DESC, cr.registered_at DESC`,
      [donor_id]
    );

    res.json({ success: true, data: registrations });

  } catch (error) {
    console.error('Get camp registrations error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// ==================
// Check if donor is registered for a camp (Protected)
// ==================
const checkCampRegistration = async (req, res) => {
  try {
    const donor_id = req.user.id;
    const { camp_id } = req.params;

    const [registrations] = await promisePool.execute(
      'SELECT id, slot_time, status FROM camp_registrations WHERE camp_id = ? AND donor_id = ?',
      [camp_id, donor_id]
    );

    res.json({ 
      success: true, 
      data: registrations.length > 0 ? registrations[0] : null 
    });

  } catch (error) {
    console.error('Check camp registration error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

module.exports = {
  getDonorProfile,
  updateDonorProfile,
  getDonationHistory,
  registerForCamp,
  getMyCampRegistrations,
  checkCampRegistration
};
