const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const { validateCreateKeyInput } = require('../middleware/validators');
const { createKey, getKeys, viewKey, requestDelete, resolveDelete, keyHistory, listDestroy, requestDestroy, destroyCode, resolveDestroy } = require('../controllers/keysProxyController');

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
// Destruir una llave desactivada: un administrador la pide y otro la aprueba con el codigo
// de su correo. El admin visual solo ve la lista.
const soloAdmin = [authMiddleware, authMiddleware.requireAdmin];
const adminQueEdita = [...soloAdmin, authMiddleware.requireEditPermission];
router.get('/destrucciones', ...soloAdmin, listDestroy);
router.post('/destruccion/solicitar', ...adminQueEdita, requestDestroy);
router.post('/destruccion/codigo', ...adminQueEdita, destroyCode);
router.post('/destruccion/resolver', ...adminQueEdita, resolveDestroy);

module.exports = router;
