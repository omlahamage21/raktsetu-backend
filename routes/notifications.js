const express = require('express');
const router = express.Router();
const { promisePool } = require('../config/database');
const { authenticateToken, authenticateDonor, authenticatePatient, authenticateAdmin } = require('../middleware/auth');

/**
 * Get notifications for the authenticated user based on their role
 */
const getMyNotifications = async (req, res) => {
  try {
    const { role, id } = req.user;
    const recipientType = role;
    const recipientId = id;
    const limit = Math.min(parseInt(req.query.limit) || 50, 100);
    const offset = parseInt(req.query.offset) || 0;
    const unreadOnly = req.query.unread === 'true';

    let query = `SELECT id, title, message, metadata, is_read, created_at
      FROM notifications
      WHERE recipient_type = ? AND recipient_id = ?`;
    const params = [recipientType, recipientId];

    if (unreadOnly) {
      query += ' AND is_read = 0';
    }

    query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
    params.push(limit, offset);

    const [rows] = await promisePool.execute(query, params);

    // Get unread count
    const [[{ count }]] = await promisePool.execute(
      'SELECT COUNT(*) as count FROM notifications WHERE recipient_type = ? AND recipient_id = ? AND is_read = 0',
      [recipientType, recipientId]
    );

    res.json({
      success: true,
      data: rows,
      unreadCount: count
    });
  } catch (error) {
    console.error('Get notifications error:', error);
    res.status(500).json({ success: false, message: 'Unable to fetch notifications' });
  }
};

/**
 * Mark notification(s) as read
 */
const markAsRead = async (req, res) => {
  try {
    const { role, id } = req.user;
    const recipientType = role;
    const recipientId = id;
    const { ids } = req.body; // array of notification IDs, or "all"

    if (ids === 'all') {
      await promisePool.execute(
        'UPDATE notifications SET is_read = 1 WHERE recipient_type = ? AND recipient_id = ?',
        [recipientType, recipientId]
      );
    } else if (Array.isArray(ids) && ids.length > 0) {
      const placeholders = ids.map(() => '?').join(',');
      await promisePool.execute(
        `UPDATE notifications SET is_read = 1 
         WHERE id IN (${placeholders}) AND recipient_type = ? AND recipient_id = ?`,
        [...ids, recipientType, recipientId]
      );
    } else {
      return res.status(400).json({ success: false, message: 'Invalid request' });
    }

    res.json({ success: true, message: 'Notifications marked as read' });
  } catch (error) {
    console.error('Mark read error:', error);
    res.status(500).json({ success: false, message: 'Unable to update notifications' });
  }
};

// Donor notifications
router.get('/donor', authenticateToken, authenticateDonor, getMyNotifications);
router.put('/donor/read', authenticateToken, authenticateDonor, markAsRead);

// Patient notifications
router.get('/patient', authenticateToken, authenticatePatient, getMyNotifications);
router.put('/patient/read', authenticateToken, authenticatePatient, markAsRead);

// Admin notifications
router.get('/admin', authenticateToken, authenticateAdmin, getMyNotifications);
router.put('/admin/read', authenticateToken, authenticateAdmin, markAsRead);

module.exports = router;
