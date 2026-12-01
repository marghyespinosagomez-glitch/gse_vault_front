// Limites por IP para las rutas publicas de cuenta (login, olvide, restablecer).
//
// Van aqui y no en el vault porque este back es el que ve la IP real; el vault
// solo ve la de este back. Se guardan en memoria del proceso: sirve con un solo
// servidor (con varios habria que pasarlo a Valkey).
//
// Configuracion (.env, opcional):
//   LOGIN_IP_MAX_FALLOS=20      fallos de login permitidos por IP
//   LOGIN_IP_VENTANA_SEG=600    se olvidan tras este tiempo sin nuevos fallos
//   TRUST_PROXY=1               con nginx delante (ver server.js)

const MAX_IPS = 100000; // tope de memoria por limite

const ipDe = (req) => req.ip || (req.socket && req.socket.remoteAddress) || 'desconocida';

// cuenta(statusCode) -> true si esa respuesta suma al contador
function crearLimite({ maximo, ventanaSeg, cuenta, mensaje }) {
    const registros = new Map(); // ip -> { n, hasta }
    const ventanaMs = ventanaSeg * 1000;

    const vigente = (ip, ahora = Date.now()) => {
        const r = registros.get(ip);
        if (r && r.hasta <= ahora) {
            registros.delete(ip);
            return null;
        }
        return r || null;
    };

    const sumar = (ip, ahora = Date.now()) => {
        const r = vigente(ip, ahora);
        if (r) {
            r.n += 1;
            r.hasta = ahora + ventanaMs;
            return;
        }
        if (registros.size >= MAX_IPS) registros.delete(registros.keys().next().value);
        registros.set(ip, { n: 1, hasta: ahora + ventanaMs });
    };

    setInterval(() => {
        const ahora = Date.now();
        for (const [ip, r] of registros) if (r.hasta <= ahora) registros.delete(ip);
    }, 60 * 1000).unref();

    const middleware = (req, res, next) => {
        const ip = ipDe(req);
        const r = vigente(ip);
        if (r && r.n >= maximo) return res.status(429).json({ message: mensaje });
        res.on('finish', () => {
            if (cuenta(res.statusCode)) sumar(ip);
        });
        next();
    };
    middleware._reiniciar = () => registros.clear(); // solo para pruebas
    return middleware;
}

// Login: solo cuentan los fallos (401)
const limiteLogin = crearLimite({
    maximo: Number(process.env.LOGIN_IP_MAX_FALLOS) || 20,
    ventanaSeg: Number(process.env.LOGIN_IP_VENTANA_SEG) || 600,
    cuenta: (status) => status === 401,
    mensaje: 'Demasiados intentos fallidos desde esta conexion. Espera unos minutos e intenta de nuevo',
});

// "Olvide mi contraseña": cuenta cada pedido (siempre responde 200)
const limiteOlvide = crearLimite({
    maximo: 10,
    ventanaSeg: 3600,
    cuenta: () => true,
    mensaje: 'Demasiadas solicitudes desde esta conexion. Intenta de nuevo mas tarde',
});

// Restablecer con enlace: cuentan los intentos con enlace no valido (400)
const limiteRestablecer = crearLimite({
    maximo: 10,
    ventanaSeg: 600,
    cuenta: (status) => status === 400,
    mensaje: 'Demasiados intentos desde esta conexion. Espera unos minutos e intenta de nuevo',
});

module.exports = { crearLimite, limiteLogin, limiteOlvide, limiteRestablecer };
