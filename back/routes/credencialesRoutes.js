// Credenciales del backend de cada empresa (el vault decide de quien es cada una:
// un cliente solo ve y maneja las suyas; el admin visual solo ve).
const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const crypto = require('../utils/crypto');

const router = express.Router();
const EXTERNAL_CLIENTS_BASE_URL = process.env.EXTERNAL_CLIENTS_BASE_URL || 'http://127.0.0.1:3073/logic';

const alVault = async (req, res, ruta, body) => {
    try {
        const response = await fetch(`${EXTERNAL_CLIENTS_BASE_URL}${ruta}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'token-gse': crypto.decrypt(req.user.ts) },
            body: JSON.stringify(body)
        });
        const data = await response.json().catch(() => ({}));
        // La respuesta de crear trae el secreto: nunca se guarda ni se escribe en el log aqui
        res.set('Cache-Control', 'no-store');
        if (!response.ok) return res.status(response.status).json({ message: data.error || data.message || 'No se pudo completar' });
        return res.status(200).json(data);
    } catch (error) {
        console.error('Error en credenciales (proxy):', error.message);
        return res.status(502).json({ message: 'No se pudo conectar con el vault' });
    }
};

const texto = (v, max) => (typeof v === 'string' ? v.slice(0, max) : undefined);

// GET /credenciales?idCliente=...
router.get('/', authMiddleware, (req, res) => alVault(req, res, '/credenciales', { idCliente: texto(req.query.idCliente, 100) }));

// POST /credenciales { idCliente, nombre, ips, codigoConfirmacion }
router.post('/', authMiddleware, authMiddleware.requireEditPermission, (req, res) => {
    const b = req.body || {};
    const ips = Array.isArray(b.ips) ? b.ips.filter((x) => typeof x === 'string').slice(0, 50) : texto(b.ips, 2000);
    return alVault(req, res, '/credencialCrear', { idCliente: texto(b.idCliente, 100), nombre: texto(b.nombre, 100), ips, codigoConfirmacion: texto(b.codigoConfirmacion, 100) });
});

// POST /credenciales/revocar { idCredencial }
router.post('/revocar', authMiddleware, authMiddleware.requireEditPermission, (req, res) =>
    alVault(req, res, '/credencialRevocar', { idCredencial: texto((req.body || {}).idCredencial, 100) }));

// Llave de huella (GSV1) de la empresa: ver versiones y rotar ya
// GET /credenciales/llave-huella?idCliente=...
router.get('/llave-huella', authMiddleware, (req, res) => alVault(req, res, '/llaveHuella', { idCliente: texto(req.query.idCliente, 100) }));

// POST /credenciales/rotar-llave-huella { idCliente, cortar, codigoConfirmacion (si cortar) }
router.post('/rotar-llave-huella', authMiddleware, authMiddleware.requireEditPermission, (req, res) => {
    const b = req.body || {};
    return alVault(req, res, '/rotarLlaveHuella', { idCliente: texto(b.idCliente, 100), cortar: b.cortar === true, codigoConfirmacion: texto(b.codigoConfirmacion, 100) });
});

module.exports = router;
