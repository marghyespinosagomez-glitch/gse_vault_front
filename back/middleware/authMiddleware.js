const sesiones = require('../utils/sesiones');

// Exige una sesion vigente (cookie httpOnly, ver utils/sesiones.js)
const authMiddleware = (req, res, next) => {
    const id = sesiones.idDeCookie(req);
    const sesion = sesiones.leer(id);
    if (!sesion) {
        if (id) sesiones.quitarCookie(res);
        return res.status(401).json({ message: 'Tu sesión expiró. Inicia sesión de nuevo', sesionExpirada: true });
    }
    req.user = sesion.usuario;
    req.sesionId = id;
    next();
};

// Solo deja pasar a usuarios con rol 'admin'; usar despues de authMiddleware
const requireAdmin = (req, res, next) => {
    if (!req.user || !req.user.admin) {
        return res.status(403).json({ message: 'No tienes permisos de administrador para esta accion' });
    }
    next();
};

// El admin visual (visual:true) solo puede leer: bloquea cualquier accion de creacion/edicion
const requireEditPermission = (req, res, next) => {
    if (req.user && req.user.visual) {
        return res.status(403).json({ message: 'Tu rol solo tiene permisos de lectura' });
    }
    next();
};

module.exports = authMiddleware;
module.exports.requireAdmin = requireAdmin;
module.exports.requireEditPermission = requireEditPermission;
