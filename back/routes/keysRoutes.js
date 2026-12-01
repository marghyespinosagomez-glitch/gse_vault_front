const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const { validateCreateKeyInput } = require('../middleware/validators');
const { createKey, getKeys, viewKey } = require('../controllers/keysProxyController');

const router = express.Router();

// Proxy hacia el servicio externo de llaves (127.0.0.1:3073)
router.post('/create', authMiddleware, authMiddleware.requireEditPermission, validateCreateKeyInput, createKey);
router.get('/list', authMiddleware, getKeys);
// Ver una llave: el admin visual no puede (solo lectura de datos, no de llaves)
router.post('/view', authMiddleware, authMiddleware.requireEditPermission, viewKey);

module.exports = router;
