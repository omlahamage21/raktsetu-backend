const { validationResult, body, query } = require('express-validator');
const campService = require('../services/campService');

const campValidators = [
  body('camp_name').trim().notEmpty().withMessage('Camp name is required'),
  body('date').notEmpty().withMessage('Date is required'),
  body('start_time').trim().notEmpty().withMessage('Start time is required'),
  body('end_time').trim().notEmpty().withMessage('End time is required'),
  body('location').trim().notEmpty().withMessage('Location is required'),
  body('organizer').trim().notEmpty().withMessage('Organizer is required'),
  body('description').optional().isLength({ max: 1000 }).withMessage('Description is too long')
];

const campQueryValidators = [
  query('status').optional().isIn(['upcoming', 'past', 'today', 'all']).withMessage('Invalid status'),
  query('page').optional().isInt({ min: 1 }).withMessage('Page must be a positive integer'),
  query('limit').optional().isInt({ min: 1, max: 30 }).withMessage('Limit must be between 1 and 30'),
  query('sort').optional().isIn(['date_asc', 'date_desc', 'newest', 'oldest']).withMessage('Invalid sort option'),
  query('search').optional().isLength({ max: 100 }).withMessage('Search term too long')
];

const handleValidation = (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    res.status(422).json({
      success: false,
      message: 'Validation failed',
      errors: errors.array()
    });
    return false;
  }
  return true;
};

const listCamps = async (req, res) => {
  // Run validation but don't block if optional params are invalid
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    console.warn('Camp query validation warnings:', errors.array());
  }

  try {
    const queryParams = {
      status: req.query.status || 'upcoming',
      page: Number(req.query.page) || 1,
      limit: Number(req.query.limit) || 9,
      sort: req.query.sort || 'date_asc',
      search: req.query.search || ''
    };

    const data = await campService.fetchCamps(queryParams);
    
    res.json({
      success: true,
      data: data.rows || [],
      meta: data.meta || { total: 0, page: 1, limit: 9, totalPages: 1 }
    });
  } catch (error) {
    console.error('List camps error:', error);
    console.error('Error stack:', error.stack);
    res.status(500).json({ 
      success: false, 
      message: 'Unable to load camps',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
};

const getCamp = async (req, res) => {
  try {
    const camp = await campService.fetchCampById(req.params.id);
    if (!camp) {
      return res.status(404).json({ success: false, message: 'Camp not found' });
    }
    res.json({ success: true, data: camp });
  } catch (error) {
    console.error('Get camp error:', error);
    res.status(500).json({ success: false, message: 'Unable to load camp' });
  }
};

const createCamp = async (req, res) => {
  if (!handleValidation(req, res)) return;

  try {
    const camp = await campService.createCamp(req.body);
    res.status(201).json({
      success: true,
      message: 'Camp created successfully',
      data: camp
    });
  } catch (error) {
    console.error('Create camp error:', error);
    res.status(500).json({ success: false, message: 'Unable to create camp' });
  }
};

const updateCamp = async (req, res) => {
  if (!handleValidation(req, res)) return;

  try {
    const camp = await campService.updateCamp(req.params.id, req.body);
    if (!camp) {
      return res.status(404).json({ success: false, message: 'Camp not found' });
    }
    res.json({
      success: true,
      message: 'Camp updated successfully',
      data: camp
    });
  } catch (error) {
    console.error('Update camp error:', error);
    res.status(500).json({ success: false, message: 'Unable to update camp' });
  }
};

const removeCamp = async (req, res) => {
  try {
    const deleted = await campService.deleteCamp(req.params.id);
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Camp not found' });
    }
    res.json({ success: true, message: 'Camp removed successfully' });
  } catch (error) {
    console.error('Delete camp error:', error);
    res.status(500).json({ success: false, message: 'Unable to delete camp' });
  }
};

const listCampsByStatus = async (status, req, res) => {
  try {
    const data = await campService.fetchCamps({
      status,
      page: req.query.page || 1,
      limit: req.query.limit || 6,
      sort: req.query.sort || 'date_asc',
      search: req.query.search || ''
    });
    res.json({ success: true, data: data.rows, meta: data.meta });
  } catch (error) {
    console.error(`List ${status} camps error:`, error);
    res.status(500).json({ success: false, message: 'Unable to load camps' });
  }
};

const listUpcomingCamps = (req, res) => listCampsByStatus('upcoming', req, res);
const listPastCamps = (req, res) => listCampsByStatus('past', req, res);
const listTodayCamps = (req, res) => listCampsByStatus('today', req, res);

const campStats = async (_req, res) => {
  try {
    const stats = await campService.getCampStats();
    res.json({ success: true, data: stats });
  } catch (error) {
    console.error('Camp stats error:', error);
    res.status(500).json({ success: false, message: 'Unable to fetch stats' });
  }
};

module.exports = {
  campValidators,
  campQueryValidators,
  listCamps,
  getCamp,
  createCamp,
  updateCamp,
  removeCamp,
  campStats,
  listUpcomingCamps,
  listPastCamps,
  listTodayCamps
};

