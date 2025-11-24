const { promisePool } = require('../config/database');

const createNotification = async ({ recipientType, recipientId, title, message, metadata = null }) => {
  try {
    await promisePool.execute(
      `INSERT INTO notifications (recipient_type, recipient_id, title, message, metadata)
       VALUES (?, ?, ?, ?, ?)`,
      [recipientType, recipientId, title, message, metadata ? JSON.stringify(metadata) : null]
    );
  } catch (error) {
    console.error('Notification error:', error.message);
  }
};

module.exports = {
  createNotification
};

