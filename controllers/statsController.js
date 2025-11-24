const { promisePool } = require('../config/database');

const getImpactStats = async (_req, res) => {
  try {
    const [[{ donors }]] = await promisePool.query(
      'SELECT COUNT(*) AS donors FROM donors WHERE is_active = 1'
    );
    const [[{ camps }]] = await promisePool.query(
      'SELECT COUNT(*) AS camps FROM camps'
    );
    const [[{ units }]] = await promisePool.query(
      'SELECT COALESCE(SUM(units_available), 0) AS units FROM stock'
    );

    res.json({
      success: true,
      data: {
        donors,
        camps,
        units
      }
    });
  } catch (error) {
    console.error('Impact stats error:', error);
    res.status(500).json({ success: false, message: 'Unable to load impact stats' });
  }
};

module.exports = {
  getImpactStats
};

