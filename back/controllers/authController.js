const sesiones = require('../utils/sesiones');
const { HARDCODED_ADMIN } = require('../config/hardcodedAdmin');
const crypto = require('../utils/crypto');

// Mismo servicio externo usado para el CRUD de clientes (127.0.0.1:3073)
const EXTERNAL_CLIENTS_BASE_URL = process.env.EXTERNAL_CLIENTS_BASE_URL || 'http://127.0.0.1:3073/logic';

// Abre la sesion: el navegador solo recibe la cookie httpOnly, nunca un token
const abrirSesion = (res, usuario) => sesiones.ponerCookie(res, sesiones.crear(usuario));

// Abre la sesion con la respuesta del vault (despues de la contraseña y del codigo)
const responderConSesion = (res, externalData, email) => {
    // El cliente puede venir en distintas propiedades segun la respuesta del servicio externo
    const client = externalData.client || externalData.cliente || externalData.newClient || externalData;
    const name = client.nameApp || client.nombre || email;
    // Nunca reenviar al front la contrasena ni el keyToken interno del servicio externo
    const { pass: _omitPass, keyToken: _omitKeyToken, success: _omitSuccess, tokenSession, processId: _omitProcessId, ...safeClient } = client;

    // El token de sesion contra el servicio externo puede venir como tokenSession o como keyToken
    const externalSessionToken = tokenSession || client.keyToken;
    const encryptedSession = externalSessionToken ? crypto.encriptar(externalSessionToken) : null;

    // Los permisos se basan en "rol" (admin | cliente) mas el flag "visual" (admin de solo lectura).
    // El superusuario es un admin con algo mas (la configuracion): aqui viaja como rol "admin"
    // con la marca superusuario, y el vault (con su propio token) es quien le da la configuracion.
    const superusuario = client.rol === 'superusuario';
    const rol = superusuario ? 'admin' : (client.rol || (client.admin ? 'admin' : 'cliente'));
    const isAdminRole = rol === 'admin';
    const visual = superusuario ? false : Boolean(client.visual);
    // Solo un admin sin visual puede crear/editar; el admin visual solo lee
    const canManage = isAdminRole && !visual;

    // uuid, rol y visual quedan en la sesion del servidor para autorizar sin confiar en el body del front
    // Las llaves se consultan siempre por el uuid del cliente, no por idClient
    abrirSesion(res, {
        email,
        name,
        role: isAdminRole ? 'admin' : 'client',
        rol,
        visual,
        superusuario,
        uuid: client.uuid,
        admin: canManage,
        ts: encryptedSession
    });
    return res.status(200).json({
        message: 'Login exitoso',
        user: { ...safeClient, email, name, rol, visual, superusuario, admin: canManage }
    });
};

// POST /login
const login = async (req, res) => {
    try {
        const { email, password } = req.body;

        // Usuario admin quemado en el codigo: no consulta la base de datos ni el servicio externo
        if (email === HARDCODED_ADMIN.email && password === HARDCODED_ADMIN.password) {
            abrirSesion(res, {
                id: HARDCODED_ADMIN.id,
                email: HARDCODED_ADMIN.email,
                name: HARDCODED_ADMIN.name,
                role: HARDCODED_ADMIN.role,
                rol: HARDCODED_ADMIN.role,
                uuid: HARDCODED_ADMIN.id,
                admin: true
            });
            return res.status(200).json({
                message: 'Login exitoso',
                user: {
                    id: HARDCODED_ADMIN.id,
                    name: HARDCODED_ADMIN.name,
                    email: HARDCODED_ADMIN.email,
                    role: HARDCODED_ADMIN.role,
                    rol: HARDCODED_ADMIN.role,
                    admin: true
                }
            });
        }

        // Resto de usuarios: se validan contra el servicio externo de clientes (127.0.0.1:3073/logic/login)
        let externalData;
        try {
            const response = await fetch(`${EXTERNAL_CLIENTS_BASE_URL}/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, pass: password })
            });
            externalData = await response.json().catch(() => ({}));

            // Cuenta bloqueada por intentos fallidos en el vault: se avisa que espere
            if (response.status === 429) {
                return res.status(429).json({ message: externalData.error || 'Demasiados intentos fallidos. Espera unos minutos e intenta de nuevo' });
            }
            if (!response.ok || externalData.success === false) {
                return res.status(401).json({ message: 'Credenciales invalidas' });
            }
        } catch (error) {
            console.error('Error validando login en servicio externo:', error);
            return res.status(502).json({ message: 'No se pudo conectar con el servicio de clientes' });
        }

        // Segundo paso: el vault envio un codigo al correo; todavia no hay sesion
        if (externalData.segundoPaso) {
            return res.status(200).json({
                segundoPaso: true,
                reto: externalData.reto,
                correo: externalData.correo,
                message: externalData.message
            });
        }

        return responderConSesion(res, externalData, email);
    } catch (error) {
        console.error('Error en login:', error);
        return res.status(500).json({ message: 'Error al iniciar sesion' });
    }
};

// ---------- Contraseña ----------

// Llama al vault y devuelve { status, data }
const alVault = async (ruta, body, externalToken) => {
    const response = await fetch(`${EXTERNAL_CLIENTS_BASE_URL}${ruta}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(externalToken ? { 'token-gse': externalToken } : {}) },
        body: JSON.stringify(body)
    });
    return { status: response.status, data: await response.json().catch(() => ({})) };
};

const responder = (res, { status, data }, mensajeError) => {
    if (status >= 400) return res.status(status).json({ message: data.error || data.message || mensajeError });
    return res.status(200).json({ message: data.message });
};

// POST /olvide { email }
const olvide = async (req, res) => {
    try {
        const email = typeof req.body.email === 'string' ? req.body.email.trim() : '';
        if (!email) return res.status(400).json({ message: 'Ingresa tu correo' });
        return responder(res, await alVault('/olvideContrasena', { email }), 'No se pudo procesar la solicitud');
    } catch (error) {
        console.error('Error en olvide:', error.message);
        return res.status(502).json({ message: 'No se pudo conectar con el servicio, intenta de nuevo' });
    }
};

// POST /restablecer { token, nueva }
const restablecer = async (req, res) => {
    try {
        const { token, nueva } = req.body || {};
        const r = await alVault('/restablecerContrasena', { token, nueva });
        // Con la contraseña nueva se cierran todas las sesiones abiertas de esa cuenta
        if (r.status < 400 && r.data.idClient) sesiones.cerrarDeUsuario(r.data.idClient);
        return responder(res, r, 'No se pudo restablecer la contraseña');
    } catch (error) {
        console.error('Error en restablecer:', error.message);
        return res.status(502).json({ message: 'No se pudo conectar con el servicio, intenta de nuevo' });
    }
};

// POST /cambiar-contrasena { actual, nueva } (con sesion)
const cambiarContrasena = async (req, res) => {
    try {
        if (!req.user.ts) return res.status(400).json({ message: 'Este usuario no puede cambiar su contraseña desde aquí' });
        const { actual, nueva } = req.body || {};
        const externalToken = crypto.decrypt(req.user.ts);
        const r = await alVault('/cambiarContrasena', { actual, nueva }, externalToken);
        // Se cierran las demas sesiones de la cuenta (otros navegadores); esta sigue abierta
        if (r.status < 400) sesiones.cerrarDeUsuario(req.user.uuid, req.sesionId);
        return responder(res, r, 'No se pudo cambiar la contraseña');
    } catch (error) {
        console.error('Error en cambiarContrasena:', error.message);
        return res.status(502).json({ message: 'No se pudo conectar con el servicio, intenta de nuevo' });
    }
};

// POST /login/codigo { reto, codigo }: segundo paso del login
const loginCodigo = async (req, res) => {
    try {
        const { reto, codigo } = req.body || {};
        const { status, data } = await alVault('/verificarCodigo', { reto, codigo });
        if (status >= 400) return res.status(status).json({ message: data.error || data.message || 'No se pudo verificar el código' });
        return responderConSesion(res, data, data.email);
    } catch (error) {
        console.error('Error en loginCodigo:', error.message);
        return res.status(502).json({ message: 'No se pudo conectar con el servicio, intenta de nuevo' });
    }
};

// POST /login/reenviar { reto }
const reenviarCodigo = async (req, res) => {
    try {
        const { reto } = req.body || {};
        const { status, data } = await alVault('/reenviarCodigo', { reto });
        if (status >= 400) return res.status(status).json({ message: data.error || data.message || 'No se pudo reenviar el código' });
        return res.status(200).json({ message: data.message, correo: data.correo });
    } catch (error) {
        console.error('Error en reenviarCodigo:', error.message);
        return res.status(502).json({ message: 'No se pudo conectar con el servicio, intenta de nuevo' });
    }
};

// POST /login/passkey/opciones { email }: reto para entrar con passkey
const loginPasskeyOpciones = async (req, res) => {
    try {
        const email = typeof (req.body || {}).email === 'string' ? req.body.email.trim() : '';
        if (!email) return res.status(400).json({ message: 'Ingresa tu correo' });
        const { status, data } = await alVault('/passkeyOpcionesIngreso', { email });
        if (status >= 400) return res.status(status).json({ message: data.error || data.message || 'No se pudo iniciar el ingreso con passkey' });
        return res.status(200).json({ reto: data.reto, opciones: data.opciones });
    } catch (error) {
        console.error('Error en loginPasskeyOpciones:', error.message);
        return res.status(502).json({ message: 'No se pudo conectar con el servicio, intenta de nuevo' });
    }
};

// POST /login/passkey { reto, respuesta }: si el vault la acepta, se abre la sesion
const loginPasskey = async (req, res) => {
    try {
        const { reto, respuesta } = req.body || {};
        const { status, data } = await alVault('/passkeyIngreso', { reto, respuesta });
        if (status >= 400) return res.status(status).json({ message: data.error || data.message || 'No se pudo verificar la passkey' });
        return responderConSesion(res, data, data.email);
    } catch (error) {
        console.error('Error en loginPasskey:', error.message);
        return res.status(502).json({ message: 'No se pudo conectar con el servicio, intenta de nuevo' });
    }
};

// POST /logout: anula la sesion en el servidor (no solo en el navegador)
const logout = (req, res) => {
    sesiones.cerrar(sesiones.idDeCookie(req));
    sesiones.quitarCookie(res);
    return res.status(200).json({ message: 'Sesion cerrada' });
};

module.exports = { login, loginCodigo, reenviarCodigo, loginPasskeyOpciones, loginPasskey, logout, olvide, restablecer, cambiarContrasena };
