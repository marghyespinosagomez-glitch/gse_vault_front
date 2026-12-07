// Arma la aplicacion (sin escuchar): server.js la levanta y las pruebas la usan directo
const express = require('express');
const cors = require('cors');

const authRoutes = require('./routes/authRoutes');
const clientsRoutes = require('./routes/clientsRoutes');
const keysRoutes = require('./routes/keysRoutes');
const auditoriaRoutes = require('./routes/auditoriaRoutes');
const configuracionRoutes = require('./routes/configuracionRoutes');
const credencialesRoutes = require('./routes/credencialesRoutes');
const passkeysRoutes = require('./routes/passkeysRoutes');

function crearApp() {
    const app = express();

    // Si hay un proxy delante (nginx), TRUST_PROXY=1 hace que req.ip sea la IP real del
    // usuario (X-Forwarded-For). Sin proxy no se pone: si no, cualquiera podria
    // inventarse la IP en ese encabezado y saltarse el limite de intentos.
    if (process.env.TRUST_PROXY) {
        const v = process.env.TRUST_PROXY;
        app.set('trust proxy', /^\d+$/.test(v) ? Number(v) : v);
    }

    // CORS: solo el portal puede llamar a este back desde el navegador, con su cookie.
    // PORTAL_ORIGENES: direcciones del portal separadas por coma (en desarrollo, el front en el 5500).
    const ORIGENES = (process.env.PORTAL_ORIGENES || 'http://localhost:5500')
        .split(',').map((o) => o.trim()).filter(Boolean);
    app.use(cors({ origin: ORIGENES, credentials: true }));
    // Defensa extra: una peticion que no sea GET desde otro origen se rechaza aunque el navegador la deje salir
    app.use((req, res, next) => {
        const origen = req.headers.origin;
        if (req.method !== 'GET' && req.method !== 'OPTIONS' && origen && !ORIGENES.includes(origen)) {
            return res.status(403).json({ message: 'Origen no permitido' });
        }
        next();
    });
    app.use(express.json());

    app.use('/', authRoutes);
    app.use('/clients', clientsRoutes);
    app.use('/keys', keysRoutes);
    app.use('/auditoria', auditoriaRoutes);
    app.use('/configuracion', configuracionRoutes);
    app.use('/credenciales', credencialesRoutes);
    app.use('/', passkeysRoutes);

    app.get('/health', (req, res) => res.status(200).json({ status: 'ok' }));

    // Manejo de rutas no encontradas
    app.use((req, res) => {
        res.status(404).json({ message: 'Ruta no encontrada' });
    });
    return app;
}

module.exports = { crearApp };
