// Passkeys y confirmacion de acciones delicadas (F3). El vault decide todo; aqui solo
// se pasa lo que hace falta con el token del vault que vive en la sesion del servidor.
//   GET  /passkeys                          las mias (sin llaves)
//   POST /passkeys/opciones-registro        reto para crear una en el navegador
//   POST /passkeys/registrar                { respuesta, nombre, codigoConfirmacion }
//   POST /passkeys/quitar                   { id, codigoConfirmacion }
//   POST /confirmacion/codigo               envia el codigo de confirmacion al correo
//   POST /confirmacion/passkey/opciones     reto para confirmar con passkey
//   POST /confirmacion/passkey              { respuesta } -> { codigoConfirmacion }
// El ingreso con passkey (sin sesion) esta en authRoutes.js.
const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const crypto = require('../utils/crypto');

const router = express.Router();
const EXTERNAL_CLIENTS_BASE_URL = process.env.EXTERNAL_CLIENTS_BASE_URL || 'http://127.0.0.1:3073/logic';

const conVault = (req, res, next) => {
    if (!req.user || !req.user.ts) return res.status(400).json({ message: 'Este usuario no puede usar passkeys' });
    next();
};

const alVault = (ruta, campos = []) => async (req, res) => {
    try {
        const b = req.body || {};
        const body = Object.fromEntries(campos.map((c) => [c, b[c]]));
        const response = await fetch(`${EXTERNAL_CLIENTS_BASE_URL}${ruta}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'token-gse': crypto.decrypt(req.user.ts) },
            body: JSON.stringify(body)
        });
        const data = await response.json().catch(() => ({}));
        res.set('Cache-Control', 'no-store');
        if (!response.ok) return res.status(response.status).json({ message: data.error || data.message || 'No se pudo completar' });
        return res.status(200).json(data);
    } catch (error) {
        console.error(`Error en ${ruta} (proxy):`, error.message);
        return res.status(502).json({ message: 'No se pudo conectar con el vault' });
    }
};

const sesion = [authMiddleware, conVault];
router.get('/passkeys', ...sesion, alVault('/passkeys'));
router.post('/passkeys/opciones-registro', ...sesion, alVault('/passkeyOpcionesRegistro'));
router.post('/passkeys/registrar', ...sesion, alVault('/passkeyRegistrar', ['respuesta', 'nombre', 'codigoConfirmacion']));
router.post('/passkeys/quitar', ...sesion, alVault('/passkeyQuitar', ['id', 'codigoConfirmacion']));
router.post('/confirmacion/codigo', ...sesion, alVault('/pedirCodigoConfirmacion'));
router.post('/confirmacion/passkey/opciones', ...sesion, alVault('/passkeyOpcionesConfirmar'));
router.post('/confirmacion/passkey', ...sesion, alVault('/passkeyConfirmar', ['respuesta']));

module.exports = router;
