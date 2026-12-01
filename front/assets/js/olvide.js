document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('olvide-form');
    const alertBox = document.getElementById('alert-box');
    const okBox = document.getElementById('ok-box');
    const btn = document.getElementById('btn-enviar');

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        hideAlert(alertBox);
        hideAlert(okBox);
        const email = document.getElementById('email').value.trim();
        if (!EMAIL_REGEX_GLOBAL.test(email)) {
            showAlert(alertBox, 'Ingresa un correo válido');
            return;
        }
        btn.disabled = true;
        btn.textContent = 'Enviando...';
        try {
            const data = await apiFetch('/olvide', { method: 'POST', body: JSON.stringify({ email }) });
            // Mismo mensaje exista o no la cuenta
            showAlert(okBox, `${data.message} Revisa tu bandeja de entrada (y la de spam). El enlace vence en 30 minutos.`, 'success');
            form.reset();
        } catch (error) {
            showAlert(alertBox, error.message);
        } finally {
            btn.disabled = false;
            btn.textContent = 'Enviar enlace';
        }
    });
});
