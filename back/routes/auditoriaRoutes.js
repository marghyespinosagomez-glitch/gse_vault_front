const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const crypto = require('../utils/crypto');

const router = express.Router();
const EXTERNAL_CLIENTS_BASE_URL = process.env.EXTERNAL_CLIENTS_BASE_URL || 'http://127.0.0.1:3073/logic';

// Solo administradores (tambien el admin visual: la auditoria es de lectura)
const soloAdministradores = (req, res, next) => {
    if (!req.user || req.user.rol !== 'admin') {
        return res.status(403).json({ message: 'Solo los administradores pueden ver la auditoría' });
    }
    next();
};

const alVault = async (req, res, ruta, body) => {
    try {
        const response = await fetch(`${EXTERNAL_CLIENTS_BASE_URL}${ruta}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'token-gse': crypto.decrypt(req.user.ts) },
            body: JSON.stringify(body)
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) return res.status(response.status).json({ message: data.error || data.message || 'No se pudo consultar la auditoría' });
        return res.status(200).json(data);
    } catch (error) {
        console.error('Error en auditoria (proxy):', error.message);
        return res.status(502).json({ message: 'No se pudo conectar con el servicio de auditoría' });
    }
};

// GET /auditoria?desde&hasta&actor&accion&objetivo&resultado&antesDe
router.get('/', authMiddleware, soloAdministradores, (req, res) => {
    const permitidos = ['desde', 'hasta', 'actor', 'accion', 'objetivo', 'resultado', 'antesDe', 'limite'];
    const filtros = Object.fromEntries(Object.entries(req.query).filter(([k, v]) => permitidos.includes(k) && typeof v === 'string' && v));
    return alVault(req, res, '/auditoria', filtros);
});

// GET /auditoria/estado: panel "Estado" (salud de los servicios, metricas y alertas)
router.get('/estado', authMiddleware, soloAdministradores, (req, res) => alVault(req, res, '/estado', {}));

// POST /auditoria/verificar
router.post('/verificar', authMiddleware, soloAdministradores, (req, res) => alVault(req, res, '/verificarAuditoria', {}));

module.exports = router;
