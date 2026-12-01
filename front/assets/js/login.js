document.addEventListener('DOMContentLoaded', () => {
    // Si ya hay una sesion activa, ir directo al gestor de clientes
    if (haySesion()) {
        window.location.href = './clients.html';
        return;
    }

    const form = document.getElementById('login-form');
    const alertBox = document.getElementById('alert-box');
    const submitBtn = document.getElementById('btn-login');

    // Llego aqui porque la sesion vencio o se cerro desde otro lado
    if (new URLSearchParams(window.location.search).get('sesion') === 'expirada') {
        showAlert(alertBox, 'Tu sesión expiró o se cerró. Inicia sesión de nuevo.', 'warning');
        history.replaceState(null, '', window.location.pathname);
    }

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        hideAlert(alertBox);

        const email = document.getElementById('email').value.trim();
        const password = document.getElementById('password').value;

        if (!email || !password) {
            showAlert(alertBox, 'Ingresa tu email y tu contrasena');
            return;
        }

        submitBtn.disabled = true;
        submitBtn.textContent = 'Ingresando...';

        try {
            const data = await apiFetch('/login', {
                method: 'POST',
                body: JSON.stringify({ email, password })
            });

            saveSession(data.user);
            window.location.href = './clients.html';
        } catch (error) {
            showAlert(alertBox, error.message);
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Iniciar sesión';
        }
    });
});
