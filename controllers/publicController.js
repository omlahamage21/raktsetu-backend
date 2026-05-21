const { promisePool } = require('../config/database');
const campService = require('../services/campService');

const buildErrorPayload = (message, error) => {
  const payload = { success: false, message };
  if (process.env.NODE_ENV !== 'production') {
    payload.detail = error?.message || 'Unknown database error';
  }
  return payload;
};

const searchStock = async (req, res) => {
  try {
    const { blood_group, city, blood_bank, component } = req.query;
    let hasBloodBanks = false;
    try {
      const [check] = await promisePool.execute('SELECT 1 FROM blood_banks LIMIT 1');
      hasBloodBanks = check.length > 0;
    } catch (e) { /* ignore */ }

    if (hasBloodBanks) {
      let query = `
        SELECT bb.id as blood_bank_id, bb.name as blood_bank_name, bb.city, bb.state, bb.address, bb.contact, bb.email,
               bi.blood_group, bi.component, bi.units_available, bi.last_updated
        FROM blood_inventory bi
        JOIN blood_banks bb ON bb.id = bi.blood_bank_id AND bb.is_active = 1
        WHERE bi.units_available > 0
      `;
      const params = [];
      if (blood_group) { query += ' AND bi.blood_group = ?'; params.push(blood_group); }
      if (city) { query += ' AND LOWER(bb.city) LIKE ?'; params.push(`%${city.toLowerCase()}%`); }
      if (blood_bank) { query += ' AND LOWER(bb.name) LIKE ?'; params.push(`%${blood_bank.toLowerCase()}%`); }
      if (component) { query += ' AND bi.component = ?'; params.push(component); }
      query += ' ORDER BY bb.city, bb.name, bi.blood_group, bi.component';

      const [rows] = await promisePool.execute(query, params);
      return res.json({ success: true, data: rows, source: 'blood_banks' });
    }

    let query = 'SELECT blood_group, units_available, last_updated FROM stock WHERE units_available > 0';
    const params = [];
    if (blood_group) { query += ' AND blood_group = ?'; params.push(blood_group); }
    query += ' ORDER BY blood_group';
    const [rows] = await promisePool.execute(query, params);
    res.json({ success: true, data: rows, source: 'stock' });
  } catch (error) {
    console.error('Public stock search error:', error);
    res.status(500).json(buildErrorPayload('Unable to fetch stock availability', error));
  }
};

const listPublicCamps = async (req, res) => {
  try {
    const status = req.query.status || 'upcoming';
    const limit = Number(req.query.limit) || 9;
    const page = Number(req.query.page) || 1;
    const sort = req.query.sort || 'date_asc';
    const search = req.query.search || '';

    console.log('Fetching camps with params:', { status, limit, page, sort, search });

    const camps = await campService.fetchCamps({
      status,
      limit,
      page,
      sort,
      search
    });

    console.log('Camps fetched successfully:', camps.rows.length, 'camps');

    res.json({
      success: true,
      data: camps.rows || [],
      meta: camps.meta || { total: 0, page: 1, limit, totalPages: 1 }
    });
  } catch (error) {
    console.error('Public camps error:', error);
    console.error('Error stack:', error.stack);
    res.status(500).json({
      success: false,
      message: 'Unable to load camps',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
};

module.exports = {
  searchStock,
  listPublicCamps
};

