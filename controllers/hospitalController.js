const { promisePool, getConnection } = require('../config/database');
const { createNotification } = require('../utils/notifications');

const allowedStatuses = ['Pending', 'Approved', 'Rejected', 'Fulfilled'];

const createHospitalIfNeeded = async ({ name, city, state, email, phone, address }) => {
  const [[existing]] = await promisePool.execute(
    'SELECT id FROM hospitals WHERE email = ? OR phone = ? LIMIT 1',
    [email, phone]
  );

  if (existing) {
    await promisePool.execute(
      'UPDATE hospitals SET name = ?, city = ?, state = ?, address = ? WHERE id = ?',
      [name, city, state, address, existing.id]
    );
    return existing.id;
  }

  const [result] = await promisePool.execute(
    `INSERT INTO hospitals (name, city, state, email, phone, address)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [name, city, state, email, phone, address || null]
  );
  return result.insertId;
};

const createHospitalRequest = async (req, res) => {
  const {
    hospital_name,
    city,
    state,
    address,
    email,
    phone,
    blood_group,
    units,
    needed_by,
    notes
  } = req.body;

  if (!hospital_name || !email || !phone || !blood_group || !units) {
    return res.status(400).json({ success: false, message: 'Missing required fields' });
  }

  try {
    const hospitalId = await createHospitalIfNeeded({
      name: hospital_name,
      city,
      state,
      email,
      phone,
      address
    });

    const [result] = await promisePool.execute(
      `INSERT INTO hospital_requests (hospital_id, blood_group, units, needed_by, notes)
       VALUES (?, ?, ?, ?, ?)`,
      [hospitalId, blood_group, units, needed_by || null, notes || null]
    );

    await createNotification({
      recipientType: 'hospital',
      recipientId: hospitalId,
      title: 'Request received',
      message: `Your request for ${units} unit(s) of ${blood_group} has been received.`
    });

    res.status(201).json({
      success: true,
      message: 'Hospital request submitted successfully',
      data: { request_id: result.insertId }
    });
  } catch (error) {
    console.error('Hospital request error:', error);
    res.status(500).json({ success: false, message: 'Unable to submit request' });
  }
};

const listHospitals = async (_req, res) => {
  try {
    const [rows] = await promisePool.execute(
      'SELECT id, name, city, state, email, phone, address, created_at FROM hospitals ORDER BY created_at DESC'
    );
    res.json({ success: true, data: rows });
  } catch (error) {
    console.error('List hospitals error:', error);
    res.status(500).json({ success: false, message: 'Unable to load hospitals' });
  }
};

const listHospitalRequests = async (req, res) => {
  try {
    const where = ['1=1'];
    const params = [];

    if (req.query.status) {
      where.push('hr.status = ?');
      params.push(req.query.status);
    }

    const [rows] = await promisePool.execute(
      `SELECT hr.*, h.name as hospital_name, h.city, h.state, h.email, h.phone
       FROM hospital_requests hr
       JOIN hospitals h ON hr.hospital_id = h.id
       WHERE ${where.join(' AND ')}
       ORDER BY hr.created_at DESC`,
      params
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

  if (!allowedStatuses.includes(status)) {
    return res.status(400).json({ success: false, message: 'Invalid status' });
  }

  try {
    const [[request]] = await promisePool.execute(
      `SELECT hr.*, h.email, h.id as hospital_id 
       FROM hospital_requests hr
       JOIN hospitals h ON hr.hospital_id = h.id
       WHERE hr.id = ?`,
      [id]
    );

    if (!request) {
      return res.status(404).json({ success: false, message: 'Request not found' });
    }

    if (request.status === status) {
      return res.json({ success: true, message: 'Status already set' });
    }

    if (status === 'Approved') {
      const connection = await getConnection();
      try {
        await connection.beginTransaction();

        const [[stock]] = await connection.execute(
          'SELECT units_available FROM stock WHERE blood_group = ? FOR UPDATE',
          [request.blood_group]
        );

        if (!stock || stock.units_available < request.units) {
          await connection.rollback();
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
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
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

module.exports = {
  createHospitalRequest,
  listHospitalRequests,
  updateHospitalRequestStatus,
  listHospitals
};

