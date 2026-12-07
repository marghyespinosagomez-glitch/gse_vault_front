const express = require('express');
const authController = require('../controllers/authController');
const { validateLoginInput } = require('../middleware/validators');
const { limiteLogin, limiteOlvide, limiteRestablecer } = require('../middleware/limiteIntentos');
const authMiddleware = require('../middleware/authMiddleware');

const router = express.Router();

// Primero el limite por IP: tambien protege al admin de pruebas
router.post('/login', limiteLogin, validateLoginInput, authController.login);
router.post('/logout', authController.logout);
// Segundo paso: codigo por correo (los codigos errados cuentan en el limite por IP del login)
router.post('/login/codigo', limiteLogin, authController.loginCodigo);
router.post('/login/reenviar', limiteOlvide, authController.reenviarCodigo);
// Entrar con passkey (sin contraseña ni codigo); los fallos cuentan en el limite por IP del login
router.post('/login/passkey/opciones', limiteLogin, authController.loginPasskeyOpciones);
router.post('/login/passkey', limiteLogin, authController.loginPasskey);

// Contraseña: olvide y restablecer (publicas, con limite por IP) y cambiar (con sesion)
router.post('/olvide', limiteOlvide, authController.olvide);
router.post('/restablecer', limiteRestablecer, authController.restablecer);
router.post('/cambiar-contrasena', authMiddleware, authController.cambiarContrasena);

module.exports = router;
