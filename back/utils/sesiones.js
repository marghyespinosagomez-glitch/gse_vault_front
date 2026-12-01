// Sesiones de la web, guardadas en el servidor.
//
// El navegador solo recibe una cookie con un identificador al azar:
//   - httpOnly: ningun script de la pagina la puede leer (un XSS no se la lleva)
//   - SameSite=Strict: no se envia desde otros sitios
//   - Secure: solo por HTTPS (en localhost los navegadores tambien la aceptan)
// Aqui se guarda el hash de ese identificador, no el identificador.
//
// Una sesion vence tras SESION_INACTIVIDAD_MIN minutos sin uso (15) o
// SESION_MAX_MIN minutos desde que se inicio (480 = 8 horas), lo que pase primero.
// Cerrar sesion o cambiar la contraseña las anula de inmediato.
//
// En memoria del proceso: sirve con un solo servidor (con varios, pasar a Valkey).

const crypto = require('crypto');

const COOKIE = 'gv_sesion';
const INACTIVIDAD_MS = (Number(process.env.SESION_INACTIVIDAD_MIN) || 15) * 60 * 1000;
const MAXIMO_MS = (Number(process.env.SESION_MAX_MIN) || 480) * 60 * 1000;
const MAX_SESIONES = 50000;

const sesiones = new Map(); // sha256(id) -> { usuario, creada, ultimoUso }
const hash = (id) => crypto.createHash('sha256').update(String(id)).digest('hex');

function crear(usuario, ahora = Date.now()) {
    const id = crypto.randomBytes(32).toString('base64url');
    if (sesiones.size >= MAX_SESIONES) sesiones.delete(sesiones.keys().next().value);
    sesiones.set(hash(id), { usuario, creada: ahora, ultimoUso: ahora });
    return id;
}

// Devuelve la sesion si sigue vigente (y renueva su ultimo uso); si no, null
function leer(id, ahora = Date.now()) {
    if (!id) return null;
    const clave = hash(id);
    const s = sesiones.get(clave);
    if (!s) return null;
    if (ahora - s.ultimoUso > INACTIVIDAD_MS || ahora - s.creada > MAXIMO_MS) {
        sesiones.delete(clave);
        return null;
    }
    s.ultimoUso = ahora;
    return s;
}

function cerrar(id) {
    if (id) sesiones.delete(hash(id));
}

// Cierra todas las sesiones de un usuario (menos, si se indica, la actual)
function cerrarDeUsuario(uuid, exceptoId) {
    if (!uuid) return 0;
    const excepto = exceptoId ? hash(exceptoId) : null;
    let n = 0;
    for (const [clave, s] of sesiones) {
        if (s.usuario && s.usuario.uuid === uuid && clave !== excepto) {
            sesiones.delete(clave);
            n++;
        }
    }
    return n;
}

setInterval(() => {
    const ahora = Date.now();
    for (const [clave, s] of sesiones) {
        if (ahora - s.ultimoUso > INACTIVIDAD_MS || ahora - s.creada > MAXIMO_MS) sesiones.delete(clave);
    }
}, 60 * 1000).unref();

const opcionesCookie = () => ({
    httpOnly: true,
    secure: process.env.COOKIE_SECURE !== 'false',
    sameSite: 'strict',
    path: '/',
    maxAge: MAXIMO_MS
});

// Lee la cookie de sesion del encabezado (sin dependencias)
function idDeCookie(req) {
    const texto = req.headers.cookie || '';
    for (const parte of texto.split(';')) {
        const i = parte.indexOf('=');
        if (i > 0 && parte.slice(0, i).trim() === COOKIE) return decodeURIComponent(parte.slice(i + 1).trim());
    }
    return null;
}

function ponerCookie(res, id) {
    res.cookie(COOKIE, id, opcionesCookie());
}

function quitarCookie(res) {
    const { maxAge, ...opciones } = opcionesCookie();
    res.clearCookie(COOKIE, opciones);
}

module.exports = {
    crear, leer, cerrar, cerrarDeUsuario, idDeCookie, ponerCookie, quitarCookie,
    COOKIE, INACTIVIDAD_MS, MAXIMO_MS,
    _reiniciar: () => sesiones.clear() // solo para pruebas
};
