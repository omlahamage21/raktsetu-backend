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
    const { blood_group } = req.query;
    let query = 'SELECT blood_group, units_available FROM stock WHERE units_available > 0';
    const params = [];

    if (blood_group) {
      query += ' AND blood_group = ?';
      params.push(blood_group);
    }

    query += ' ORDER BY blood_group';

    const [rows] = await promisePool.execute(query, params);

    res.json({
      success: true,
      data: rows
    });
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

