// Passkeys (F3) en el navegador: crear, usar para entrar y confirmar acciones delicadas.
// El vault genera los retos y verifica todo; aqui solo se llama a WebAuthn y se pasa
// la respuesta tal cual. Va despues de config.js.

const pkSoportado = () => Boolean(window.PublicKeyCredential && navigator.credentials);

const b64uABuffer = (t) => {
    const b64 = String(t).replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64 + '==='.slice((b64.length + 3) % 4));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0)).buffer;
};
const bufferAB64u = (buf) => {
    const bytes = new Uint8Array(buf);
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const credencialesABuffer = (lista) => (lista || []).map((c) => ({ ...c, id: b64uABuffer(c.id) }));

// Mensajes del navegador en palabras de la persona
const errorPasskey = (e) => {
    if (e && e.name === 'NotAllowedError') return new Error('Se canceló o se agotó el tiempo. Inténtalo de nuevo.');
    if (e && e.name === 'InvalidStateError') return new Error('Esta passkey ya está registrada en tu cuenta.');
    if (e && e.name === 'SecurityError') return new Error('Las passkeys no funcionan en esta dirección (revisa que la web esté en el dominio configurado).');
    return e instanceof Error ? e : new Error('No se pudo usar la passkey');
};

// Crea una passkey con las opciones del vault y devuelve la respuesta en JSON
const pkCrear = async (opciones) => {
    let cred;
    try {
        cred = await navigator.credentials.create({
            publicKey: {
                ...opciones,
                challenge: b64uABuffer(opciones.challenge),
                user: { ...opciones.user, id: b64uABuffer(opciones.user.id) },
                excludeCredentials: credencialesABuffer(opciones.excludeCredentials)
            }
        });
    } catch (e) {
        throw errorPasskey(e);
    }
    return {
        id: cred.id,
        rawId: bufferAB64u(cred.rawId),
        type: cred.type,
        authenticatorAttachment: cred.authenticatorAttachment || undefined,
        clientExtensionResults: cred.getClientExtensionResults ? cred.getClientExtensionResults() : {},
        response: {
            clientDataJSON: bufferAB64u(cred.response.clientDataJSON),
            attestationObject: bufferAB64u(cred.response.attestationObject),
            transports: cred.response.getTransports ? cred.response.getTransports() : []
        }
    };
};

// Usa una passkey con las opciones del vault y devuelve la respuesta en JSON
const pkObtener = async (opciones) => {
    let cred;
    try {
        cred = await navigator.credentials.get({
            publicKey: {
                ...opciones,
                challenge: b64uABuffer(opciones.challenge),
                allowCredentials: credencialesABuffer(opciones.allowCredentials)
            }
        });
    } catch (e) {
        throw errorPasskey(e);
    }
    return {
        id: cred.id,
        rawId: bufferAB64u(cred.rawId),
        type: cred.type,
        authenticatorAttachment: cred.authenticatorAttachment || undefined,
        clientExtensionResults: cred.getClientExtensionResults ? cred.getClientExtensionResults() : {},
        response: {
            clientDataJSON: bufferAB64u(cred.response.clientDataJSON),
            authenticatorData: bufferAB64u(cred.response.authenticatorData),
            signature: bufferAB64u(cred.response.signature),
            userHandle: cred.response.userHandle ? bufferAB64u(cred.response.userHandle) : undefined
        }
    };
};

// Guarda cuantas passkeys tiene la persona (para ofrecer confirmar con ellas)
const guardarCantidadPasskeys = (n) => {
    const u = getStoredUser();
    if (u) saveSession({ ...u, passkeys: n });
};

// ---------- Confirmar que eres tu (acciones delicadas) ----------
// Devuelve el codigoConfirmacion (6 digitos del correo, o el comprobante de la passkey),
// o null si la persona cancela. Con passkey no hace falta esperar el correo.
const confirmarIdentidad = ({ titulo = 'Confirma que eres tú', mensaje = 'Esta acción es delicada: confirma que eres tú para continuar.' } = {}) => new Promise((resolve) => {
    const usuario = getStoredUser() || {};
    const conPasskey = pkSoportado() && Number(usuario.passkeys) > 0;
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay show';
    overlay.innerHTML = `
        <div class="modal-box">
            <div class="modal-header">
                <h2 class="modal-title"></h2>
                <button type="button" class="modal-close" data-action="cancelar">&times;</button>
            </div>
            <div class="alert alert-danger ci-alerta"></div>
            <div class="alert alert-success ci-ok"></div>
            <p class="confirmar-mensaje"></p>
            <div class="confirmar-botones ci-opciones">
                ${conPasskey ? '<button type="button" class="btn btn-primary" data-action="passkey">Usar mi passkey</button>' : ''}
                <button type="button" class="btn ${conPasskey ? 'btn-outline' : 'btn-primary'}" data-action="correo">Enviarme un código al correo</button>
            </div>
            <div class="ci-codigo" style="display: none;">
                <p class="codigo-ayuda">Escribe el código de 6 dígitos que te enviamos al correo. Vence en 10 minutos.</p>
                <div class="form-group">
                    <input type="text" class="form-control ci-input" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" />
                </div>
                <div class="confirmar-botones">
                    <button type="button" class="btn btn-outline" data-action="cancelar">Cancelar</button>
                    <button type="button" class="btn btn-primary" data-action="enviar">Confirmar</button>
                </div>
            </div>
        </div>`;
    overlay.querySelector('.modal-title').textContent = titulo;
    overlay.querySelector('.confirmar-mensaje').textContent = mensaje;
    const alerta = overlay.querySelector('.ci-alerta');
    const ok = overlay.querySelector('.ci-ok');
    const input = overlay.querySelector('.ci-input');
    const terminar = (v) => { overlay.remove(); resolve(v); };
    overlay.querySelectorAll('[data-action="cancelar"]').forEach((b) => b.addEventListener('click', () => terminar(null)));

    const btnPasskey = overlay.querySelector('[data-action="passkey"]');
    if (btnPasskey) btnPasskey.addEventListener('click', async () => {
        hideAlert(alerta);
        btnPasskey.disabled = true;
        try {
            const { opciones } = await apiFetch('/confirmacion/passkey/opciones', { method: 'POST', body: '{}' });
            const respuesta = await pkObtener(opciones);
            const data = await apiFetch('/confirmacion/passkey', { method: 'POST', body: JSON.stringify({ respuesta }) });
            terminar(data.codigoConfirmacion);
        } catch (error) {
            showAlert(alerta, error.message);
            btnPasskey.disabled = false;
        }
    });

    const btnCorreo = overlay.querySelector('[data-action="correo"]');
    btnCorreo.addEventListener('click', async () => {
        hideAlert(alerta);
        btnCorreo.disabled = true;
        try {
            await apiFetch('/confirmacion/codigo', { method: 'POST', body: '{}' });
            overlay.querySelector('.ci-opciones').style.display = 'none';
            overlay.querySelector('.ci-codigo').style.display = '';
            showAlert(ok, 'Te enviamos un código. Revisa tu correo (y la carpeta de spam).', 'success');
            input.focus();
        } catch (error) {
            showAlert(alerta, error.message);
            btnCorreo.disabled = false;
        }
    });

    const enviar = () => {
        const c = input.value.replace(/\s+/g, '');
        if (!/^\d{6}$/.test(c)) return showAlert(alerta, 'Escribe los 6 dígitos del código');
        terminar(c);
    };
    input.addEventListener('input', () => { input.value = input.value.replace(/\D/g, '').slice(0, 6); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') enviar(); });
    overlay.querySelector('[data-action="enviar"]').addEventListener('click', enviar);
    document.body.appendChild(overlay);
});

// ---------- "Passkeys" en el menu lateral: ver, agregar y quitar las mias ----------

const fechaPasskey = (iso) => {
    if (!iso) return 'Nunca';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '-' : d.toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short', hour12: false });
};

const abrirPasskeys = () => {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay show';
    overlay.innerHTML = `
        <div class="modal-box">
            <div class="modal-header">
                <h2 class="modal-title">Mis passkeys</h2>
                <button type="button" class="modal-close" data-action="close">&times;</button>
            </div>
            <div class="alert alert-danger pk-alerta"></div>
            <p class="form-hint">Con una passkey entras con la huella, la cara o el PIN de tu equipo, sin contraseña ni código. También sirve para confirmar acciones delicadas.</p>
            <div class="pk-lista"><p class="text-muted">Cargando...</p></div>
            <div class="form-group">
                <label class="form-label" for="pk-nombre">Nombre de la passkey nueva</label>
                <input type="text" id="pk-nombre" class="form-control" maxlength="60" placeholder="Ej. Portátil del trabajo" />
            </div>
            <button type="button" class="btn btn-primary" data-action="agregar">Agregar passkey</button>
        </div>`;
    const alerta = overlay.querySelector('.pk-alerta');
    const listaEl = overlay.querySelector('.pk-lista');
    const cerrar = () => overlay.remove();
    overlay.querySelector('[data-action="close"]').addEventListener('click', cerrar);

    const pintar = (passkeys) => {
        guardarCantidadPasskeys(passkeys.length);
        if (!passkeys.length) {
            listaEl.innerHTML = '<p class="text-muted">Aún no tienes passkeys.</p>';
            return;
        }
        listaEl.innerHTML = passkeys.map((p) => `
            <div class="pk-item" style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:8px 0;border-bottom:1px solid #eee;">
                <div>
                    <strong>${escapeHtml(p.nombre)}</strong>${p.respaldada ? ' <span class="text-muted">(sincronizada)</span>' : ''}<br>
                    <span class="text-muted">Creada: ${escapeHtml(fechaPasskey(p.creada))} · Último uso: ${escapeHtml(fechaPasskey(p.usadaEn))}</span>
                </div>
                <button type="button" class="btn btn-outline btn-sm" data-quitar="${escapeHtml(p.id)}">Quitar</button>
            </div>`).join('');
    };

    const cargar = async () => {
        try {
            const data = await apiFetch('/passkeys', { method: 'GET' });
            pintar(data.passkeys || []);
        } catch (error) {
            listaEl.innerHTML = '';
            showAlert(alerta, error.message);
        }
    };

    listaEl.addEventListener('click', async (event) => {
        const id = event.target.getAttribute('data-quitar');
        if (!id) return;
        hideAlert(alerta);
        if (!(await confirmar({ titulo: 'Quitar passkey', mensaje: 'Ya no podrás entrar ni confirmar con esta passkey. Bórrala también del equipo si no la vas a usar.', boton: 'Quitar', peligro: true }))) return;
        const codigoConfirmacion = await confirmarIdentidad();
        if (!codigoConfirmacion) return;
        try {
            await apiFetch('/passkeys/quitar', { method: 'POST', body: JSON.stringify({ id, codigoConfirmacion }) });
            await cargar();
        } catch (error) {
            showAlert(alerta, error.message);
        }
    });

    const btnAgregar = overlay.querySelector('[data-action="agregar"]');
    btnAgregar.addEventListener('click', async () => {
        hideAlert(alerta);
        if (!pkSoportado()) return showAlert(alerta, 'Este navegador no permite passkeys');
        const nombre = overlay.querySelector('#pk-nombre').value.trim();
        const codigoConfirmacion = await confirmarIdentidad({ mensaje: 'Para agregar una passkey a tu cuenta, confirma que eres tú.' });
        if (!codigoConfirmacion) return;
        btnAgregar.disabled = true;
        try {
            const { opciones } = await apiFetch('/passkeys/opciones-registro', { method: 'POST', body: '{}' });
            const respuesta = await pkCrear(opciones);
            await apiFetch('/passkeys/registrar', { method: 'POST', body: JSON.stringify({ respuesta, nombre, codigoConfirmacion }) });
            overlay.querySelector('#pk-nombre').value = '';
            await cargar();
        } catch (error) {
            showAlert(alerta, error.message);
        } finally {
            btnAgregar.disabled = false;
        }
    });

    document.body.appendChild(overlay);
    cargar();
};

document.addEventListener('DOMContentLoaded', () => {
    const cambiar = document.getElementById('link-cambiar-contrasena') || document.getElementById('link-logout');
    if (!cambiar || document.getElementById('link-passkeys')) return;
    const enlace = document.createElement('a');
    enlace.href = '#';
    enlace.id = 'link-passkeys';
    enlace.className = 'sidebar-link sidebar-cambiar-contrasena';
    enlace.innerHTML = `
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
            stroke-linecap="round" stroke-linejoin="round">
            <circle cx="8" cy="15" r="4"></circle>
            <path d="M10.85 12.15 19 4"></path>
            <path d="m18 5 2 2"></path>
            <path d="m15 8 2 2"></path>
        </svg>
        Passkeys`;
    enlace.addEventListener('click', (event) => {
        event.preventDefault();
        abrirPasskeys();
    });
    cambiar.parentNode.insertBefore(enlace, cambiar);
});
