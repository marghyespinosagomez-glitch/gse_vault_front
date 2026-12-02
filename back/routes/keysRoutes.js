const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const { validateCreateKeyInput } = require('../middleware/validators');
const { createKey, getKeys, viewKey, requestDelete, resolveDelete, keyHistory } = require('../controllers/keysProxyController');

const router = express.Router();

// Proxy hacia el servicio externo de llaves (127.0.0.1:3073)
router.post('/create', authMiddleware, authMiddleware.requireEditPermission, validateCreateKeyInput, createKey);
router.get('/list', authMiddleware, getKeys);
router.get('/historial', authMiddleware, keyHistory);
// Ver una llave: el admin visual no puede (solo lectura de datos, no de llaves)
router.post('/view', authMiddleware, authMiddleware.requireEditPermission, viewKey);
// Solicitudes de eliminacion: el cliente pide, solo un administrador (no visual) resuelve
router.post('/request-delete', authMiddleware, authMiddleware.requireEditPermission, requestDelete);
router.post('/resolve-delete', authMiddleware, authMiddleware.requireAdmin, authMiddleware.requireEditPermission, resolveDelete);

module.exports = router;
