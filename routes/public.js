const express = require('express');
const router = express.Router();

const publicController = require('../controllers/publicController');

router.get('/stock/search', publicController.searchStock);
router.get('/camps', publicController.listPublicCamps);

module.exports = router;

