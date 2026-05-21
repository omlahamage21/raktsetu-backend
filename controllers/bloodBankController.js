const { promisePool } = require('../config/database');

const getProfile = async (req, res) => {
  try {
    const bank = req.bloodBank;
    res.json({
      success: true,
      data: {
        id: bank.id,
        name: bank.name,
        license_number: bank.license_number,
        city: bank.city,
        state: bank.state,
        address: bank.address,
        pincode: bank.pincode,
        contact: bank.contact,
        email: bank.email,
        is_active: bank.is_active
      }
    });
  } catch (error) {
    console.error('Blood bank profile error:', error);
    res.status(500).json({ success: false, message: 'Unable to fetch profile' });
  }
};

const getInventory = async (req, res) => {
  try {
    const bankId = req.bloodBank.id;
    const [rows] = await promisePool.execute(
      `SELECT blood_group, component, units_available, last_updated 
       FROM blood_inventory 
       WHERE blood_bank_id = ? AND units_available > 0
       ORDER BY blood_group, component`,
      [bankId]
    );
    const all = await promisePool.execute(
      `SELECT blood_group, component, units_available, last_updated 
       FROM blood_inventory 
       WHERE blood_bank_id = ?
       ORDER BY blood_group, component`,
      [bankId]
    );
    res.json({
      success: true,
      data: rows,
      fullInventory: all[0]
    });
  } catch (error) {
    console.error('Blood bank inventory error:', error);
    res.status(500).json({ success: false, message: 'Unable to fetch inventory' });
  }
};

const updateInventory = async (req, res) => {
  try {
    const bankId = req.bloodBank.id;
    const { blood_group, component, units } = req.body;
    if (!blood_group || component === undefined) {
      return res.status(400).json({ success: false, message: 'blood_group and component are required' });
    }
    const unitsVal = Math.max(0, parseInt(units, 10) || 0);
    const comp = ['Whole Blood', 'Plasma', 'Platelets', 'RBC'].includes(component) ? component : 'Whole Blood';
    const validGroups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
    if (!validGroups.includes(blood_group)) {
      return res.status(400).json({ success: false, message: 'Invalid blood group' });
    }

    await promisePool.execute(
      `INSERT INTO blood_inventory (blood_bank_id, blood_group, component, units_available)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE units_available = VALUES(units_available), last_updated = CURRENT_TIMESTAMP`,
      [bankId, blood_group, comp, unitsVal]
    );

    const [[updated]] = await promisePool.execute(
      'SELECT units_available, last_updated FROM blood_inventory WHERE blood_bank_id = ? AND blood_group = ? AND component = ?',
      [bankId, blood_group, comp]
    );
    res.json({
      success: true,
      message: 'Inventory updated',
      data: updated
    });
  } catch (error) {
    console.error('Update inventory error:', error);
    res.status(500).json({ success: false, message: 'Unable to update inventory' });
  }
};

const bulkUpdateInventory = async (req, res) => {
  try {
    const bankId = req.bloodBank.id;
    const { updates } = req.body;
    if (!Array.isArray(updates) || updates.length === 0) {
      return res.status(400).json({ success: false, message: 'updates array is required' });
    }

    const validGroups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
    const validComponents = ['Whole Blood', 'Plasma', 'Platelets', 'RBC'];

    for (const u of updates) {
      const bg = validGroups.includes(u.blood_group) ? u.blood_group : null;
      const comp = validComponents.includes(u.component) ? u.component : 'Whole Blood';
      const units = Math.max(0, parseInt(u.units, 10) || 0);
      if (!bg) continue;
      await promisePool.execute(
        `INSERT INTO blood_inventory (blood_bank_id, blood_group, component, units_available)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE units_available = VALUES(units_available), last_updated = CURRENT_TIMESTAMP`,
        [bankId, bg, comp, units]
      );
    }

    res.json({ success: true, message: 'Inventory updated' });
  } catch (error) {
    console.error('Bulk update inventory error:', error);
    res.status(500).json({ success: false, message: 'Unable to update inventory' });
  }
};

const getDashboardStats = async (req, res) => {
  try {
    const bankId = req.bloodBank.id;
    const [[{ total }]] = await promisePool.execute(
      'SELECT COALESCE(SUM(units_available), 0) as total FROM blood_inventory WHERE blood_bank_id = ?',
      [bankId]
    );
    const [byGroup] = await promisePool.execute(
      `SELECT blood_group, SUM(units_available) as units 
       FROM blood_inventory 
       WHERE blood_bank_id = ?
       GROUP BY blood_group
       ORDER BY blood_group`,
      [bankId]
    );
    res.json({
      success: true,
      data: { totalUnits: total, byBloodGroup: byGroup }
    });
  } catch (error) {
    console.error('Blood bank dashboard error:', error);
    res.status(500).json({ success: false, message: 'Unable to fetch stats' });
  }
};

module.exports = {
  getProfile,
  getInventory,
  updateInventory,
  bulkUpdateInventory,
  getDashboardStats
};
