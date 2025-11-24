const express = require('express');
const router = express.Router();

const campController = require('../controllers/campController');
const { authenticateToken, authenticateAdmin } = require('../middleware/auth');

router.get('/', ...campController.campQueryValidators, campController.listCamps);
router.get('/stats/summary', campController.campStats);
router.get('/upcoming', campController.listUpcomingCamps);
router.get('/past', campController.listPastCamps);
router.get('/today', campController.listTodayCamps);
router.get('/:id', campController.getCamp);

router.post(
  '/',
  authenticateToken,
  authenticateAdmin,
  campController.campValidators,
  campController.createCamp
);

router.post(
  '/create',
  authenticateToken,
  authenticateAdmin,
  campController.campValidators,
  campController.createCamp
);

router.put(
  '/:id',
  authenticateToken,
  authenticateAdmin,
  campController.campValidators,
  campController.updateCamp
);

router.delete(
  '/:id',
  authenticateToken,
  authenticateAdmin,
  campController.removeCamp
);

module.exports = router;

