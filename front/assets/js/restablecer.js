document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('restablecer-form');
    const alertBox = document.getElementById('alert-box');
    const okBox = document.getElementById('ok-box');
    const btn = document.getElementById('btn-guardar');
    const nueva = document.getElementById('nueva');
    const confirmar = document.getElementById('confirmar');
    const requisitos = document.getElementById('nueva-requisitos');

    // El token viene despues de "#" en el enlace del correo: no llega al servidor web ni a sus logs
    const token = new URLSearchParams(window.location.hash.slice(1)).get('t');
    // Se quita de la barra de direcciones y del historial
    history.replaceState(null, '', window.location.pathname);

    if (!token) {
        showAlert(alertBox, 'El enlace no es válido. Pide uno nuevo desde "¿Olvidaste tu contraseña?".');
        form.style.display = 'none';
        return;
    }

    nueva.addEventListener('input', () => marcarRequisitos(requisitos, nueva.value));

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        hideAlert(alertBox);
        if (!PASSWORD_REGEX_GLOBAL.test(nueva.value)) {
            showAlert(alertBox, 'La contraseña debe tener entre 12 y 128 caracteres, con mayúscula, minúscula, número y símbolo');
            return;
        }
        if (nueva.value !== confirmar.value) {
            showAlert(alertBox, 'Las contraseñas no coinciden');
            return;
        }
        btn.disabled = true;
        btn.textContent = 'Guardando...';
        try {
            await apiFetch('/restablecer', { method: 'POST', body: JSON.stringify({ token, nueva: nueva.value }) });
            form.style.display = 'none';
            showAlert(okBox, 'Tu contraseña fue guardada. Ya puedes iniciar sesión.', 'success');
        } catch (error) {
            showAlert(alertBox, error.message);
            btn.disabled = false;
            btn.textContent = 'Guardar contraseña';
        }
    });
});
