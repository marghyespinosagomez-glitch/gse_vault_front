const express = require('express');
const authController = require('../controllers/authController');
const { validateLoginInput } = require('../middleware/validators');
const { limiteLogin } = require('../middleware/limiteIntentos');

const router = express.Router();

// Primero el limite por IP: tambien protege al admin de pruebas
router.post('/login', limiteLogin, validateLoginInput, authController.login);

module.exports = router;
