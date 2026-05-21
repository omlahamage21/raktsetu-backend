const { promisePool, getConnection } = require('../config/database');
const campService = require('../services/campService');
const { createNotification } = require('../utils/notifications');

const LOW_STOCK_THRESHOLD = Number(process.env.LOW_STOCK_THRESHOLD || 15);

const getDashboardStats = async (_req, res) => {
  try {
    const [[{ total_donors }]] = await promisePool.query(
      'SELECT COUNT(*) as total_donors FROM donors WHERE is_active = 1'
    );
    const [[{ total_patients }]] = await promisePool.query(
      'SELECT COUNT(*) as total_patients FROM patients'
    );
    const [[{ total_hospitals }]] = await promisePool.query(
      'SELECT COUNT(*) as total_hospitals FROM hospitals'
    );
    let total_blood_banks = 0;
    try {
      const [[r]] = await promisePool.query('SELECT COUNT(*) as c FROM blood_banks WHERE is_active = 1');
      total_blood_banks = r?.c || 0;
    } catch (e) { /* blood_banks table may not exist */ }
    const [[{ total_requests }]] = await promisePool.query(
      'SELECT COUNT(*) as total_requests FROM requests'
    );
    const [[{ pending_requests }]] = await promisePool.query(
      'SELECT COUNT(*) as pending_requests FROM requests WHERE status = "Pending"'
    );
    const [[{ hospital_pending }]] = await promisePool.query(
      'SELECT COUNT(*) as hospital_pending FROM hospital_requests WHERE status = "Pending"'
    );

    const [stockStats] = await promisePool.query(
      'SELECT blood_group, units_available, last_updated FROM stock ORDER BY blood_group'
    );
    const totalUnits = stockStats.reduce((sum, entry) => sum + entry.units_available, 0);
    const lowStock = stockStats.filter(entry => entry.units_available <= LOW_STOCK_THRESHOLD);
    const stockWithLow = stockStats.map(s => ({ ...s, low_stock: s.units_available <= LOW_STOCK_THRESHOLD }));

    const campStats = await campService.getCampStats();

    const [recentRequests] = await promisePool.query(
      `SELECT r.request_id, r.blood_group, r.quantity, r.status, r.hospital_name, r.urgency, r.request_date,
              p.name as patient_name, p.contact as patient_contact
       FROM requests r
       JOIN patients p ON r.patient_id = p.patient_id
       ORDER BY r.request_date DESC
       LIMIT 5`
    );

    const [recentHospitalRequests] = await promisePool.query(
      `SELECT hr.id, hr.blood_group, hr.units, hr.status, hr.needed_by, hr.created_at,
              h.name as hospital_name, h.city, h.state
       FROM hospital_requests hr
       JOIN hospitals h ON hr.hospital_id = h.id
       ORDER BY hr.created_at DESC
       LIMIT 5`
    );

    res.json({
      success: true,
      data: {
        donors: total_donors,
        patients: total_patients,
        hospitals: total_hospitals,
        bloodBanks: total_blood_banks,
        requests: total_requests,
        pendingRequests: pending_requests,
        pendingHospitalRequests: hospital_pending,
        stock: stockWithLow,
        totalUnits,
        lowStock,
        camps: campStats,
        recentRequests,
        recentHospitalRequests
      }
    });
  } catch (error) {
    console.error('Dashboard stats error:', error);
    res.status(500).json({ success: false, message: 'Unable to fetch dashboard stats' });
  }
};

const buildDonorFilters = (query) => {
  const where = ['1=1'];
  const params = [];

  if (query.search) {
    where.push('(name LIKE ? OR email LIKE ? OR contact LIKE ?)');
    const like = `%${query.search}%`;
    params.push(like, like, like);
  }

  if (query.blood_group) {
    where.push('blood_group = ?');
    params.push(query.blood_group);
  }

  if (query.city) {
    where.push('city LIKE ?');
    params.push(`%${query.city}%`);
  }

  if (query.eligibility === 'eligible') {
    where.push('(last_donation_date IS NULL OR last_donation_date <= DATE_SUB(CURDATE(), INTERVAL 90 DAY))');
  } else if (query.eligibility === 'recent') {
    where.push('(last_donation_date > DATE_SUB(CURDATE(), INTERVAL 90 DAY))');
  }

  if (query.is_active === 'false') {
    where.push('is_active = 0');
  } else if (query.is_active === 'true') {
    where.push('is_active = 1');
  }

  return { where, params };
};

const getAllDonors = async (req, res) => {
  try {
    const { where, params } = buildDonorFilters(req.query);
    const [donors] = await promisePool.execute(
      `SELECT donor_id, name, age, gender, blood_group, contact, email,
              city, state, last_donation_date, is_active, created_at 
       FROM donors
       WHERE ${where.join(' AND ')}
       ORDER BY created_at DESC`,
      params
    );

    res.json({ success: true, data: donors });
  } catch (error) {
    console.error('Get donors error:', error);
    res.status(500).json({ success: false, message: 'Unable to fetch donors' });
  }
};

const deleteDonor = async (req, res) => {
  try {
    const { donor_id } = req.params;
    const [result] = await promisePool.execute(
      'UPDATE donors SET is_active = 0 WHERE donor_id = ?',
      [donor_id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Donor not found' });
    }

    res.json({ success: true, message: 'Donor deactivated successfully' });
  } catch (error) {
    console.error('Delete donor error:', error);
    res.status(500).json({ success: false, message: 'Unable to deactivate donor' });
  }
};

const getAllRequests = async (req, res) => {
  try {
    const where = ['1=1'];
    const params = [];

    if (req.query.status) {
      where.push('r.status = ?');
      params.push(req.query.status);
    }

    const [requests] = await promisePool.execute(
      `SELECT r.*, p.name as patient_name, p.contact as patient_contact, p.email as patient_email 
       FROM requests r 
       JOIN patients p ON r.patient_id = p.patient_id 
       WHERE ${where.join(' AND ')}
       ORDER BY r.request_date DESC`,
      params
    );

    res.json({ success: true, data: requests });
  } catch (error) {
    console.error('Get requests error:', error);
    res.status(500).json({ success: false, message: 'Unable to fetch requests' });
  }
};

const updateRequestStatus = async (req, res) => {
  const { request_id } = req.params;
  const { status } = req.body;

  const allowedStatuses = ['Pending', 'Approved', 'Rejected', 'Completed'];
  if (!allowedStatuses.includes(status)) {
    return res.status(400).json({ success: false, message: 'Invalid status' });
  }

  try {
    const [[request]] = await promisePool.execute(
      'SELECT * FROM requests WHERE request_id = ?',
      [request_id]
    );

    if (!request) {
      return res.status(404).json({ success: false, message: 'Request not found' });
    }

    if (request.status === status) {
      return res.json({ success: true, message: 'Status already updated' });
    }

    if (status === 'Approved') {
      const connection = await getConnection();
      try {
        await connection.beginTransaction();
        const [[stock]] = await connection.execute(
          'SELECT units_available FROM stock WHERE blood_group = ? FOR UPDATE',
          [request.blood_group]
        );

        if (!stock || stock.units_available < request.quantity) {
          await connection.rollback();
          return res.status(400).json({
            success: false,
            message: 'Insufficient stock to approve request'
          });
        }

        await connection.execute(
          'UPDATE stock SET units_available = units_available - ? WHERE blood_group = ?',
          [request.quantity, request.blood_group]
        );

        await connection.execute(
          'UPDATE requests SET status = ?, updated_at = NOW() WHERE request_id = ?',
          [status, request_id]
        );
        await connection.commit();
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    } else {
      await promisePool.execute(
        'UPDATE requests SET status = ?, updated_at = NOW() WHERE request_id = ?',
        [status, request_id]
      );
    }

    await createNotification({
      recipientType: 'patient',
      recipientId: request.patient_id,
      title: 'Blood request updated',
      message: `Your request for ${request.quantity} unit(s) of ${request.blood_group} blood is now ${status}.`
    });

    res.json({ success: true, message: 'Request status updated successfully' });
  } catch (error) {
    console.error('Update request status error:', error);
    res.status(500).json({ success: false, message: 'Unable to update request' });
  }
};

const getBloodStock = async (_req, res) => {
  try {
    const [stock] = await promisePool.execute(
      'SELECT blood_group, units_available, last_updated FROM stock ORDER BY blood_group'
    );

    res.json({
      success: true,
      data: stock.map(item => ({
        ...item,
        low_stock: item.units_available <= LOW_STOCK_THRESHOLD
      }))
    });
  } catch (error) {
    console.error('Get stock error:', error);
    res.status(500).json({ success: false, message: 'Unable to fetch stock' });
  }
};

const updateBloodStock = async (req, res) => {
  const { blood_group, units, operation = 'set' } = req.body;

  if (!blood_group || units === undefined) {
    return res.status(400).json({
      success: false,
      message: 'Blood group and units are required'
    });
  }

  try {
    if (operation === 'add') {
      await promisePool.execute(
        'UPDATE stock SET units_available = units_available + ? WHERE blood_group = ?',
        [units, blood_group]
      );
    } else if (operation === 'deduct') {
      const [[current]] = await promisePool.execute(
        'SELECT units_available FROM stock WHERE blood_group = ?',
        [blood_group]
      );
      if (!current || current.units_available < units) {
        return res.status(400).json({ success: false, message: 'Insufficient stock' });
      }
      await promisePool.execute(
        'UPDATE stock SET units_available = units_available - ? WHERE blood_group = ?',
        [units, blood_group]
      );
    } else {
      await promisePool.execute(
        'UPDATE stock SET units_available = ? WHERE blood_group = ?',
        [units, blood_group]
      );
    }

    const [[updated]] = await promisePool.execute(
      'SELECT blood_group, units_available, last_updated FROM stock WHERE blood_group = ?',
      [blood_group]
    );

    res.json({
      success: true,
      message: 'Stock updated successfully',
      data: {
        ...updated,
        low_stock: updated.units_available <= LOW_STOCK_THRESHOLD
      }
    });
  } catch (error) {
    console.error('Update stock error:', error);
    res.status(500).json({ success: false, message: 'Unable to update stock' });
  }
};

const listHospitalRequests = async (req, res) => {
  try {
    const [rows] = await promisePool.execute(
      `SELECT hr.id, hr.blood_group, hr.units, hr.status, hr.needed_by, hr.notes, hr.created_at,
              h.name AS hospital_name, h.email, h.phone, h.city, h.state
       FROM hospital_requests hr
       JOIN hospitals h ON hr.hospital_id = h.id
       ORDER BY hr.created_at DESC`
    );

    res.json({ success: true, data: rows });
  } catch (error) {
    console.error('List hospital requests error:', error);
    res.status(500).json({ success: false, message: 'Unable to load hospital requests' });
  }
};

const updateHospitalRequestStatus = async (req, res) => {
  const { id } = req.params;
  const { status, adminNotes } = req.body;

  const allowedStatuses = ['Pending', 'Approved', 'Rejected', 'Fulfilled'];
  if (!allowedStatuses.includes(status)) {
    return res.status(400).json({ success: false, message: 'Invalid status' });
  }

  try {
    const [requestRows] = await promisePool.execute(
      `SELECT hr.*, h.email, h.id as hospital_id 
       FROM hospital_requests hr
       JOIN hospitals h ON hr.hospital_id = h.id
       WHERE hr.id = ?`,
      [id]
    );

    if (!requestRows || requestRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Request not found' });
    }

    const request = requestRows[0];

    if (request.status === status) {
      return res.json({ success: true, message: 'Status already set' });
    }

    // Only deduct stock when actually fulfilled.
    // Approving a hospital request should not change inventory; otherwise it can be deducted twice
    // if the same request is later fulfilled.
    if (status === 'Fulfilled') {
      const connection = await getConnection();
      try {
        await connection.beginTransaction();

        const [[stock]] = await connection.execute(
          'SELECT units_available FROM stock WHERE blood_group = ? FOR UPDATE',
          [request.blood_group]
        );

        if (!stock || stock.units_available < request.units) {
          await connection.rollback();
          connection.release();
          return res.status(400).json({
            success: false,
            message: 'Insufficient stock to approve hospital request'
          });
        }

        await connection.execute(
          'UPDATE stock SET units_available = units_available - ? WHERE blood_group = ?',
          [request.units, request.blood_group]
        );

        await connection.execute(
          `UPDATE hospital_requests 
           SET status = ?, admin_notes = ?, decision_at = NOW() 
           WHERE id = ?`,
          [status, adminNotes || null, id]
        );

        await connection.commit();
        connection.release();
      } catch (error) {
        await connection.rollback();
        connection.release();
        throw error;
      }
    } else {
      await promisePool.execute(
        `UPDATE hospital_requests 
         SET status = ?, admin_notes = ?, decision_at = NOW() 
         WHERE id = ?`,
        [status, adminNotes || null, id]
      );
    }

    await createNotification({
      recipientType: 'hospital',
      recipientId: request.hospital_id,
      title: 'Hospital request update',
      message: `Your request for ${request.units} unit(s) of ${request.blood_group} is now ${status}.`,
      metadata: adminNotes ? { adminNotes } : null
    });

    res.json({ success: true, message: 'Hospital request updated successfully' });
  } catch (error) {
    console.error('Update hospital request error:', error);
    res.status(500).json({ success: false, message: 'Unable to update hospital request' });
  }
};

const fulfillHospitalRequest = async (req, res) => {
  const { id } = req.params;

  const connection = await getConnection();
  try {
    const [[request]] = await connection.execute(
      `SELECT hr.*, h.id as hospital_id
       FROM hospital_requests hr
       JOIN hospitals h ON hr.hospital_id = h.id
       WHERE hr.id = ?`,
      [id]
    );

    if (!request) {
      connection.release();
      return res.status(404).json({ success: false, message: 'Hospital request not found' });
    }

    if (request.status === 'Fulfilled') {
      connection.release();
      return res.json({ success: true, message: 'Request already fulfilled' });
    }

    await connection.beginTransaction();

    const [[stockRow]] = await connection.execute(
      'SELECT units_available FROM stock WHERE blood_group = ? FOR UPDATE',
      [request.blood_group]
    );

    if (!stockRow || stockRow.units_available < request.units) {
      await connection.rollback();
      connection.release();
      return res.status(400).json({
        success: false,
        message: 'Insufficient stock to fulfill hospital request'
      });
    }

    await connection.execute(
      'UPDATE stock SET units_available = units_available - ? WHERE blood_group = ?',
      [request.units, request.blood_group]
    );

    await connection.execute(
      `UPDATE hospital_requests
       SET status = 'Fulfilled', decision_at = NOW()
       WHERE id = ?`,
      [id]
    );

    await connection.commit();
    connection.release();

    await createNotification({
      recipientType: 'hospital',
      recipientId: request.hospital_id,
      title: 'Hospital request fulfilled',
      message: `Your request for ${request.units} unit(s) of ${request.blood_group} has been fulfilled.`
    });

    res.json({ success: true, message: 'Hospital request fulfilled' });
  } catch (error) {
    await connection.rollback();
    connection.release();
    console.error('Fulfill hospital request error:', error);
    res.status(500).json({ success: false, message: 'Unable to fulfill hospital request' });
  }
};

const rejectHospitalRequest = async (req, res) => {
  const { id } = req.params;

  try {
    const [result] = await promisePool.execute(
      `UPDATE hospital_requests
       SET status = 'Rejected', decision_at = NOW()
       WHERE id = ?`,
      [id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Hospital request not found' });
    }

    res.json({ success: true, message: 'Hospital request rejected' });
  } catch (error) {
    console.error('Reject hospital request error:', error);
    res.status(500).json({ success: false, message: 'Unable to reject hospital request' });
  }
};

// ==================
// Get all camp registrations (Admin)
// ==================
const getCampRegistrations = async (req, res) => {
  try {
    const { camp_id, status } = req.query;

    let query = `
      SELECT 
        cr.id,
        cr.camp_id,
        cr.slot_time,
        cr.status,
        cr.registered_at,
        c.camp_name,
        c.date as camp_date,
        c.location as camp_location,
        d.donor_id,
        d.name as donor_name,
        d.email as donor_email,
        d.contact as donor_contact,
        d.blood_group,
        d.age,
        d.gender
      FROM camp_registrations cr
      JOIN camps c ON cr.camp_id = c.id
      JOIN donors d ON cr.donor_id = d.donor_id
      WHERE 1=1
    `;
    const params = [];

    if (camp_id) {
      query += ' AND cr.camp_id = ?';
      params.push(camp_id);
    }

    if (status) {
      query += ' AND cr.status = ?';
      params.push(status);
    }

    query += ' ORDER BY cr.registered_at DESC';

    const [registrations] = await promisePool.execute(query, params);

    res.json({
      success: true,
      data: registrations
    });
  } catch (error) {
    console.error('Get camp registrations error:', error);
    res.status(500).json({ success: false, message: 'Unable to fetch camp registrations' });
  }
};

// ==================
// Approve camp participant (Admin)
// ==================
const approveCampParticipant = async (req, res) => {
  try {
    const { id } = req.params;

    const [existing] = await promisePool.execute(
      'SELECT id, camp_id, donor_id, status FROM camp_registrations WHERE id = ?',
      [id]
    );

    if (existing.length === 0) {
      return res.status(404).json({ success: false, message: 'Registration not found' });
    }

    await promisePool.execute(
      'UPDATE camp_registrations SET status = ? WHERE id = ?',
      ['Confirmed', id]
    );

    await createNotification({
      recipientType: 'donor',
      recipientId: existing[0].donor_id,
      title: 'Camp participation confirmed',
      message: 'Your participation in the blood donation camp has been confirmed by the admin.'
    });

    res.json({ success: true, message: 'Participant approved successfully' });
  } catch (error) {
    console.error('Approve participant error:', error);
    res.status(500).json({ success: false, message: 'Unable to approve participant' });
  }
};

// ==================
// Get camp registration stats (Admin)
// ==================
const getCampRegistrationStats = async (req, res) => {
  try {
    const { camp_id } = req.params;

    // Get total registrations for the camp
    const [totalReg] = await promisePool.execute(
      'SELECT COUNT(*) as total FROM camp_registrations WHERE camp_id = ? AND status != "Cancelled"',
      [camp_id]
    );

    // Get registrations by status
    const [statusStats] = await promisePool.execute(
      `SELECT status, COUNT(*) as count 
       FROM camp_registrations 
       WHERE camp_id = ? 
       GROUP BY status`,
      [camp_id]
    );

    // Get registrations by slot time
    const [slotStats] = await promisePool.execute(
      `SELECT slot_time, COUNT(*) as count 
       FROM camp_registrations 
       WHERE camp_id = ? AND status != "Cancelled"
       GROUP BY slot_time 
       ORDER BY slot_time`,
      [camp_id]
    );

    res.json({
      success: true,
      data: {
        total: totalReg[0].total,
        byStatus: statusStats,
        bySlot: slotStats
      }
    });
  } catch (error) {
    console.error('Get camp registration stats error:', error);
    res.status(500).json({ success: false, message: 'Unable to fetch registration stats' });
  }
};

module.exports = {
  getDashboardStats,
  getAllDonors,
  deleteDonor,
  getAllRequests,
  updateRequestStatus,
  getBloodStock,
  updateBloodStock,
  listHospitalRequests,
  updateHospitalRequestStatus,
  fulfillHospitalRequest,
  rejectHospitalRequest,
  getCampRegistrations,
  getCampRegistrationStats,
  approveCampParticipant
};

