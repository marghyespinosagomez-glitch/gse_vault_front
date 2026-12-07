// Configuracion del vault: solo el superusuario.
// El vault es quien de verdad decide (su token dice el rol y pide el codigo del correo);
// aqui se filtra antes para no molestar al vault, y se arma lo que se le envia.
const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const crypto = require('../utils/crypto');

const router = express.Router();
const EXTERNAL_CLIENTS_BASE_URL = process.env.EXTERNAL_CLIENTS_BASE_URL || 'http://127.0.0.1:3073/logic';

const soloSuperusuario = (req, res, next) => {
    if (!req.user || req.user.superusuario !== true) {
        return res.status(403).json({ message: 'Solo el superusuario puede ver y cambiar la configuración' });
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
        if (!response.ok) return res.status(response.status).json({ message: data.error || data.message || 'No se pudo completar' });
        return res.status(200).json(data);
    } catch (error) {
        console.error('Error en configuracion (proxy):', error.message);
        return res.status(502).json({ message: 'No se pudo conectar con el vault' });
    }
};

// Valores que se pueden mandar: texto, numero, si/no o lista de esos
const valorPermitido = (v) => ['string', 'number', 'boolean'].includes(typeof v)
    || (Array.isArray(v) && v.every((x) => ['string', 'number', 'boolean'].includes(typeof x)));
const RUTA = /^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*$/;
const PROHIBIDAS = ['__proto__', 'prototype', 'constructor'];
const rutaPermitida = (ruta) => RUTA.test(ruta) && !ruta.split('.').some((p) => PROHIBIDAS.includes(p));

// GET /configuracion -> la vigente y las ultimas versiones (sin secretos)
router.get('/', authMiddleware, soloSuperusuario, (req, res) => alVault(req, res, '/getHash', {}));

// POST /configuracion/codigo -> envia el codigo de confirmacion al correo
router.post('/codigo', authMiddleware, soloSuperusuario, (req, res) => alVault(req, res, '/pedirCodigoConfirmacion', {}));

// POST /configuracion { cambios: { "serv.time_token": 8, ... }, codigo: "123456" o "pkc_..." }
router.post('/', authMiddleware, soloSuperusuario, (req, res) => {
    const { cambios, codigo } = req.body || {};
    if (!cambios || typeof cambios !== 'object' || Array.isArray(cambios) || !Object.keys(cambios).length) {
        return res.status(400).json({ message: 'No hay cambios para guardar' });
    }
    const malos = Object.entries(cambios).filter(([ruta, v]) => !rutaPermitida(ruta) || ruta === 'codigoConfirmacion' || !valorPermitido(v));
    if (malos.length) return res.status(400).json({ message: `Cambios no válidos: ${malos.map(([r]) => r).join(', ')}` });
    // El codigo del correo (6 digitos) o el comprobante de la passkey (pkc_...)
    if (typeof codigo !== 'string' || !/^(\d{6}|pkc_[A-Za-z0-9_-]{43})$/.test(codigo.trim())) {
        return res.status(400).json({ message: 'Escribe el código de 6 dígitos que llegó a tu correo' });
    }
    return alVault(req, res, '/changeConfig', { ...cambios, codigoConfirmacion: codigo.trim() });
});

module.exports = router;
