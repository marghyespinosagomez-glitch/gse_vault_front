document.addEventListener('DOMContentLoaded', () => {
    // Si ya hay una sesion activa, ir directo al gestor de clientes
    if (haySesion()) {
        window.location.href = './clients.html';
        return;
    }

    const form = document.getElementById('login-form');
    const alertBox = document.getElementById('alert-box');
    const submitBtn = document.getElementById('btn-login');
    const linkOlvide = document.getElementById('link-olvide');
    const codigoForm = document.getElementById('codigo-form');
    const codigoInput = document.getElementById('codigo');
    const codigoBtn = document.getElementById('btn-codigo');
    const codigoAyuda = document.getElementById('codigo-ayuda');
    const okBox = document.getElementById('ok-box');
    const subtitulo = document.querySelector('.subtitle');

    // Solo en memoria de esta pagina: identifica el intento de ingreso para el segundo paso
    let reto = null;

    // Llego aqui porque la sesion vencio o se cerro desde otro lado
    if (new URLSearchParams(window.location.search).get('sesion') === 'expirada') {
        showAlert(alertBox, 'Tu sesión expiró o se cerró. Inicia sesión de nuevo.', 'warning');
        history.replaceState(null, '', window.location.pathname);
    }

    const entrar = (user) => {
        saveSession(user);
        window.location.href = './clients.html';
    };

    function mostrarPasoCodigo(correo) {
        form.style.display = 'none';
        linkOlvide.style.display = 'none';
        codigoForm.style.display = '';
        subtitulo.textContent = 'Verifica que eres tú';
        codigoAyuda.textContent = `Te enviamos un código de 6 dígitos a ${correo || 'tu correo'}. Vence en 10 minutos.`;
        codigoInput.value = '';
        codigoInput.focus();
    }

    function volverAlInicio(mensaje) {
        reto = null;
        codigoForm.style.display = 'none';
        form.style.display = '';
        linkOlvide.style.display = '';
        subtitulo.textContent = 'Inicia sesión con tu cuenta';
        hideAlert(okBox);
        document.getElementById('password').value = '';
        if (mensaje) showAlert(alertBox, mensaje);
    }

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        hideAlert(alertBox);

        const email = document.getElementById('email').value.trim();
        const password = document.getElementById('password').value;

        if (!email || !password) {
            showAlert(alertBox, 'Ingresa tu email y tu contraseña');
            return;
        }

        submitBtn.disabled = true;
        submitBtn.textContent = 'Ingresando...';

        try {
            const data = await apiFetch('/login', {
                method: 'POST',
                body: JSON.stringify({ email, password })
            });
            if (data.segundoPaso) {
                reto = data.reto;
                mostrarPasoCodigo(data.correo);
            } else {
                entrar(data.user);
            }
        } catch (error) {
            showAlert(alertBox, error.message);
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Iniciar sesión';
        }
    });

    // Entrar con passkey: solo el correo; la passkey reemplaza la contraseña y el codigo
    const btnPasskey = document.getElementById('btn-passkey');
    if (!pkSoportado()) btnPasskey.style.display = 'none';
    btnPasskey.addEventListener('click', async () => {
        hideAlert(alertBox);
        const email = document.getElementById('email').value.trim();
        if (!email) {
            showAlert(alertBox, 'Escribe tu correo y vuelve a pulsar "Entrar con passkey"');
            document.getElementById('email').focus();
            return;
        }
        btnPasskey.disabled = true;
        btnPasskey.textContent = 'Esperando la passkey...';
        try {
            const { reto: retoPasskey, opciones } = await apiFetch('/login/passkey/opciones', { method: 'POST', body: JSON.stringify({ email }) });
            const respuesta = await pkObtener(opciones);
            const data = await apiFetch('/login/passkey', { method: 'POST', body: JSON.stringify({ reto: retoPasskey, respuesta }) });
            entrar(data.user);
        } catch (error) {
            showAlert(alertBox, error.message);
        } finally {
            btnPasskey.disabled = false;
            btnPasskey.textContent = 'Entrar con passkey';
        }
    });

    codigoForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        hideAlert(alertBox);
        hideAlert(okBox);
        const codigo = codigoInput.value.replace(/\s+/g, '');
        if (!/^\d{6}$/.test(codigo)) {
            showAlert(alertBox, 'Escribe los 6 dígitos del código');
            return;
        }
        codigoBtn.disabled = true;
        codigoBtn.textContent = 'Verificando...';
        try {
            const data = await apiFetch('/login/codigo', { method: 'POST', body: JSON.stringify({ reto, codigo }) });
            entrar(data.user);
        } catch (error) {
            // Si el intento ya no sirve (vencio o se agotaron los intentos), se vuelve a empezar
            if (/Inicia sesión de nuevo|Espera unos minutos/.test(error.message)) volverAlInicio(error.message);
            else showAlert(alertBox, error.message);
        } finally {
            codigoBtn.disabled = false;
            codigoBtn.textContent = 'Ingresar';
        }
    });

    document.getElementById('link-reenviar').addEventListener('click', async (event) => {
        event.preventDefault();
        hideAlert(alertBox);
        hideAlert(okBox);
        try {
            const data = await apiFetch('/login/reenviar', { method: 'POST', body: JSON.stringify({ reto }) });
            showAlert(okBox, `${data.message} Revisa tu correo (y la carpeta de spam).`, 'success');
            codigoInput.value = '';
            codigoInput.focus();
        } catch (error) {
            if (/Inicia sesión de nuevo/.test(error.message)) volverAlInicio(error.message);
            else showAlert(alertBox, error.message);
        }
    });

    document.getElementById('link-volver').addEventListener('click', (event) => {
        event.preventDefault();
        hideAlert(alertBox);
        volverAlInicio();
    });
});
