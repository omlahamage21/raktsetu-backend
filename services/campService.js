const { promisePool } = require('../config/database');

const CAMP_SORT_MAP = {
  date_asc: 'date ASC, start_time ASC',
  date_desc: 'date DESC, start_time DESC',
  newest: 'created_at DESC',
  oldest: 'created_at ASC'
};

const buildStatusClause = (status) => {
  switch (status) {
    case 'today':
      return 'DATE(date) = CURDATE()';
    case 'past':
      return 'DATE(date) < CURDATE()';
    case 'all':
      return '1=1';
    case 'upcoming':
    default:
      return 'DATE(date) >= CURDATE()';
  }
};

const mapCampRow = (row) => {
  // Get today's date in YYYY-MM-DD format (local timezone)
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayStr = today.toISOString().split('T')[0];
  
  // Parse camp date (handle both Date objects and strings)
  let campDateStr;
  if (row.date instanceof Date) {
    campDateStr = row.date.toISOString().split('T')[0];
  } else if (typeof row.date === 'string') {
    // Handle MySQL date format YYYY-MM-DD
    campDateStr = row.date.split('T')[0].split(' ')[0];
  } else {
    campDateStr = todayStr;
  }
  
  let category = 'past';
  if (campDateStr > todayStr) {
    category = 'upcoming';
  } else if (campDateStr === todayStr) {
    category = 'today';
  }

  return {
    ...row,
    date: campDateStr, // Ensure consistent date format
    status: category
  };
};

const fetchCamps = async ({ status = 'upcoming', limit = 9, page = 1, search = '', sort = 'date_asc' }) => {
  try {
    const params = [];
    const whereParts = [];

    // Build status clause (no parameters needed)
    whereParts.push(buildStatusClause(status));

    // Build search clause with parameters
    if (search && search.trim()) {
      whereParts.push('(camp_name LIKE ? OR location LIKE ? OR organizer LIKE ?)');
      const like = `%${search.trim()}%`;
      params.push(like, like, like);
    }

    const whereSql = whereParts.length ? `WHERE ${whereParts.join(' AND ')}` : '';
    const sortClause = CAMP_SORT_MAP[sort] || CAMP_SORT_MAP.date_asc;
    const pageNum = parseInt(page, 10) || 1;
    const limitNum = parseInt(limit, 10) || 9;
    const offset = (pageNum - 1) * limitNum;

    // Get total count
    const countQuery = `SELECT COUNT(*) as total FROM camps ${whereSql}`;
    const [countRows] = await promisePool.execute(countQuery, params);
    const total = countRows[0]?.total || 0;

    // Get paginated results - use LIMIT and OFFSET as separate integers
    const query = `SELECT id, camp_name, date, start_time, end_time, location, organizer, description, created_at, updated_at
      FROM camps
      ${whereSql}
      ORDER BY ${sortClause}
      LIMIT ${limitNum} OFFSET ${offset}`;
    
    const [rows] = await promisePool.execute(query, params);

    return {
      rows: rows.map(mapCampRow),
      meta: {
        total: Number(total),
        page: Number(page),
        limit: limitNum,
        totalPages: Math.ceil(Number(total) / limitNum) || 1
      }
    };
  } catch (error) {
    console.error('fetchCamps error:', error);
    throw error;
  }
};

const fetchCampById = async (id) => {
  const [rows] = await promisePool.execute(
    `SELECT id, camp_name, date, start_time, end_time, location, organizer, description, created_at, updated_at
     FROM camps
     WHERE id = ?`,
    [id]
  );
  return rows[0] ? mapCampRow(rows[0]) : null;
};

const createCamp = async (payload) => {
  const { camp_name, date, start_time, end_time, location, organizer, description } = payload;
  
  try {
    const [result] = await promisePool.execute(
      `INSERT INTO camps (camp_name, date, start_time, end_time, location, organizer, description)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [camp_name, date, start_time, end_time, location, organizer, description || null]
    );
    
    if (result.insertId) {
      return await fetchCampById(result.insertId);
    }
    throw new Error('Failed to get inserted camp ID');
  } catch (error) {
    console.error('Create camp error:', error);
    throw error;
  }
};

const updateCamp = async (id, payload) => {
  const { camp_name, date, start_time, end_time, location, organizer, description } = payload;
  const [result] = await promisePool.execute(
    `UPDATE camps
     SET camp_name = ?, date = ?, start_time = ?, end_time = ?, location = ?, organizer = ?, description = ?
     WHERE id = ?`,
    [camp_name, date, start_time, end_time, location, organizer, description || null, id]
  );
  if (result.affectedRows === 0) {
    return null;
  }
  return fetchCampById(id);
};

const deleteCamp = async (id) => {
  const [result] = await promisePool.execute('DELETE FROM camps WHERE id = ?', [id]);
  return result.affectedRows > 0;
};

const getCampStats = async () => {
  const [[{ upcoming }]] = await promisePool.query(
    'SELECT COUNT(*) as upcoming FROM camps WHERE date > CURRENT_DATE()'
  );
  const [[{ today }]] = await promisePool.query(
    'SELECT COUNT(*) as today FROM camps WHERE date = CURRENT_DATE()'
  );
  const [[{ past }]] = await promisePool.query(
    'SELECT COUNT(*) as past FROM camps WHERE date < CURRENT_DATE()'
  );

  const [nextCampRows] = await promisePool.query(
    `SELECT id, camp_name, date, start_time, location
     FROM camps
     WHERE date >= CURRENT_DATE()
     ORDER BY date ASC, start_time ASC
     LIMIT 3`
  );

  return {
    counts: { upcoming, today, past },
    next: nextCampRows.map(mapCampRow)
  };
};

module.exports = {
  fetchCamps,
  fetchCampById,
  createCamp,
  updateCamp,
  deleteCamp,
  getCampStats
};

