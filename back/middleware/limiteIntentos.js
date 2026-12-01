// Limite de intentos FALLIDOS de login por IP.
//
// Frena a quien prueba contraseñas contra muchos correos desde una misma conexion
// (el bloqueo por cuenta lo hace el vault). Solo cuentan los fallos: entrar bien
// no suma. Va aqui y no en el vault porque este back es el que ve la IP real; el
// vault solo ve la de este back.
//
// Se guarda en memoria del proceso: sirve con un solo servidor. Con varios
// servidores habria que pasarlo a Valkey.
//
// Configuracion (.env, opcional):
//   LOGIN_IP_MAX_FALLOS=20      fallos permitidos por IP
//   LOGIN_IP_VENTANA_SEG=600    se olvidan tras este tiempo sin nuevos fallos
//   TRUST_PROXY=1               si hay nginx u otro proxy delante (ver server.js)

const MAXIMO = Number(process.env.LOGIN_IP_MAX_FALLOS) || 20;
const VENTANA_MS = (Number(process.env.LOGIN_IP_VENTANA_SEG) || 600) * 1000;
const MAX_IPS = 100000; // tope de memoria
const MENSAJE = 'Demasiados intentos fallidos desde esta conexion. Espera unos minutos e intenta de nuevo';

const fallos = new Map(); // ip -> { n, hasta }

const ipDe = (req) => req.ip || (req.socket && req.socket.remoteAddress) || 'desconocida';

function vigente(ip, ahora = Date.now()) {
    const f = fallos.get(ip);
    if (f && f.hasta <= ahora) {
        fallos.delete(ip);
        return null;
    }
    return f || null;
}

function registrarFallo(ip, ahora = Date.now()) {
    const f = vigente(ip, ahora);
    if (f) {
        f.n += 1;
        f.hasta = ahora + VENTANA_MS;
        return;
    }
    if (fallos.size >= MAX_IPS) fallos.delete(fallos.keys().next().value); // la mas vieja
    fallos.set(ip, { n: 1, hasta: ahora + VENTANA_MS });
}

// Limpieza periodica de las vencidas
setInterval(() => {
    const ahora = Date.now();
    for (const [ip, f] of fallos) if (f.hasta <= ahora) fallos.delete(ip);
}, 60 * 1000).unref();

const limiteLogin = (req, res, next) => {
    const ip = ipDe(req);
    const f = vigente(ip);
    if (f && f.n >= MAXIMO) {
        return res.status(429).json({ message: MENSAJE });
    }
    // Cuenta el intento si termina en credenciales invalidas
    res.on('finish', () => {
        if (res.statusCode === 401) registrarFallo(ip);
    });
    next();
};

// Solo para pruebas
limiteLogin._reiniciar = () => fallos.clear();

module.exports = { limiteLogin, MAXIMO, MENSAJE };
