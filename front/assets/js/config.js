// Configuracion y helpers compartidos por las paginas del frontend

// En el equipo de desarrollo el back corre aparte (puerto 3000). En el servidor,
// nginx sirve estas paginas y pasa /api/ al back por la misma direccion
// (ver docs/DESPLIEGUE.md del vault, paso 6).
const API_BASE_URL = ['localhost', '127.0.0.1'].includes(location.hostname)
    ? `http://${location.hostname}:3000`
    : '/api';

// Alta de clientes: pasa por el proxy de nuestro backend (POST /clients/create)
// porque el servicio externo real (127.0.0.1:3073/logic/createClient) no tiene CORS habilitado.
const CLIENTS_STORAGE_KEY = 'gse_vault_clients';

// La sesion vive en el servidor (cookie httpOnly que esta pagina no puede leer).
// Aqui solo se guardan los datos para pintar la pagina (nombre, rol), no un token.
const TOKEN_KEY = 'gse_vault_token'; // de la version anterior: solo se borra
const USER_KEY = 'gse_vault_user';
// Cache de /clients/all compartida entre clientes/llaves/administradores durante la sesion
const ALL_CLIENTS_CACHE_KEY = 'gse_vault_all_clients_cache';

// sessionStorage: se borra al cerrar la pestana/navegador, a diferencia de localStorage que persiste indefinidamente
const saveSession = (user) => {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.setItem(USER_KEY, JSON.stringify(user));
};

// Si hay datos de usuario se intenta mostrar la pagina; si la sesion vencio, el back
// responde 401 y apiFetch lleva al login
const haySesion = () => Boolean(sessionStorage.getItem(USER_KEY));

// Escapa texto para meterlo en HTML, tambien dentro de atributos (comillas incluidas)
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const getStoredUser = () => {
    const raw = sessionStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
};

const clearSession = () => {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(USER_KEY);
    sessionStorage.removeItem(ALL_CLIENTS_CACHE_KEY);
};

// Cerrar sesion: se anula en el servidor, no solo en este navegador
const cerrarSesion = async () => {
    try {
        await fetch(`${API_BASE_URL}/logout`, { method: 'POST', credentials: 'include' });
    } catch {
        // aunque falle la red, se limpia este navegador
    }
    clearSession();
    window.location.href = './login.html';
};

// Invalida la cache cuando se crea/edita un cliente para que la proxima vista traiga datos frescos
const clearCachedClients = () => sessionStorage.removeItem(ALL_CLIENTS_CACHE_KEY);

// Trae todos los clientes una sola vez por sesion; el resto de vistas reutilizan la cache en vez de volver al backend
const fetchAllClientsCached = async (forceRefresh = false) => {
    if (!forceRefresh) {
        try {
            const raw = sessionStorage.getItem(ALL_CLIENTS_CACHE_KEY);
            if (raw) return JSON.parse(raw);
        } catch {
            // cache corrupta: se ignora y se vuelve a pedir al backend
        }
    }
    const data = await apiFetch('/clients/all', { method: 'GET' });
    const list = Array.isArray(data.clientes) ? data.clientes : [];
    sessionStorage.setItem(ALL_CLIENTS_CACHE_KEY, JSON.stringify(list));
    return list;
};

// Llama a la API; el navegador envia solo la cookie de sesion (credentials: 'include')
const apiFetch = async (path, options = {}) => {
    const headers = {
        'Content-Type': 'application/json',
        ...(options.headers || {})
    };

    const response = await fetch(`${API_BASE_URL}${path}`, { ...options, headers, credentials: 'include' });
    const data = await response.json().catch(() => ({}));

    // Sesion vencida o cerrada en otro lado: al login con aviso
    if (response.status === 401 && data.sesionExpirada) {
        clearSession();
        window.location.href = './login.html?sesion=expirada';
        throw new Error(data.message || 'Tu sesión expiró');
    }

    if (!response.ok) {
        // El servicio externo de clientes usa "error" (no "message") para describir la falla
        const message = (data.errors && data.errors.join(', ')) || data.message || data.error || 'Ocurrio un error';
        const error = new Error(message);
        error.status = response.status; // 4xx: datos a corregir; 5xx: falla del servicio
        throw error;
    }
    return data;
};

// Una lista vacia no es una falla: el vault responde 404 cuando no hay llaves, clientes
// o registros. En ese caso la pantalla queda vacia, sin ventana emergente; la ventana
// se deja para lo que de verdad fallo.
const esSinDatos = (error) => Boolean(error && error.status === 404);

const showAlert = (element, message, type = 'danger') => {
    element.textContent = message;
    element.className = `alert alert-${type} show`;
};

const hideAlert = (element) => {
    element.className = 'alert';
    element.textContent = '';
};

// ---------- Distancia de Levenshtein (busqueda tolerante a errores de tipeo) ----------
const levenshtein = (a, b) => {
    a = (a || '').toLowerCase();
    b = (b || '').toLowerCase();
    const m = a.length;
    const n = b.length;
    if (m === 0) return n;
    if (n === 0) return m;

    const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
    for (let i = 0; i <= m; i++) dp[i][0] = i;
    for (let j = 0; j <= n; j++) dp[0][j] = j;

    for (let i = 1; i <= m; i++) {
        for (let j = 1; j <= n; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
        }
    }
    return dp[m][n];
};

// Similitud 0-1 (1 = coincidencia exacta) tomando el mejor valor de la lista de candidatos
const bestSimilarityAmong = (query, values) => {
    const normalized = (query || '').toLowerCase();
    let best = 0;
    (values || []).forEach((value) => {
        if (!value) return;
        const text = String(value).toLowerCase();
        // Una coincidencia parcial exacta (substring) siempre es la mejor opcion
        if (text.includes(normalized)) {
            best = 1;
            return;
        }
        const maxLen = Math.max(normalized.length, text.length) || 1;
        const similarity = 1 - levenshtein(normalized, text) / maxLen;
        if (similarity > best) best = similarity;
    });
    return best;
};

// ---------- Modal de resultado reutilizable (exito / error) ----------
// ---------- Reglas de contraseña (las mismas que revisa el vault) ----------
const EMAIL_REGEX_GLOBAL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_REGEX_GLOBAL = /^(?=.*[A-Z])(?=.*[a-z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?~`]).{12,128}$/;
const PASSWORD_RULES_GLOBAL = {
    length: (v) => v.length >= 12 && v.length <= 128,
    upper: (v) => /[A-Z]/.test(v),
    lower: (v) => /[a-z]/.test(v),
    number: (v) => /\d/.test(v),
    symbol: (v) => /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?~`]/.test(v)
};

// Marca en verde/rojo cada requisito de la lista <ul> segun lo escrito
const marcarRequisitos = (lista, valor) => {
    lista.querySelectorAll('li[data-rule]').forEach((li) => {
        const ok = PASSWORD_RULES_GLOBAL[li.dataset.rule](valor);
        li.classList.toggle('req-ok', ok);
        li.classList.toggle('req-fail', !ok);
    });
};

// ---------- "Cambiar contraseña" en el menu lateral de las paginas con sesion ----------
const abrirCambioContrasena = () => {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay show';
    overlay.innerHTML = `
        <div class="modal-box">
            <div class="modal-header">
                <h2 class="modal-title">Cambiar contraseña</h2>
                <button type="button" class="modal-close" data-action="close">&times;</button>
            </div>
            <div class="alert alert-danger cc-alerta"></div>
            <form novalidate>
                <div class="form-group">
                    <label class="form-label" for="cc-actual">Contraseña actual</label>
                    <input type="password" id="cc-actual" class="form-control" autocomplete="current-password" />
                </div>
                <div class="form-group">
                    <label class="form-label" for="cc-nueva">Contraseña nueva</label>
                    <input type="password" id="cc-nueva" class="form-control" placeholder="Mínimo 12 caracteres" autocomplete="new-password" />
                    <ul class="password-requirements cc-requisitos">
                        <li data-rule="length">12 a 128 caracteres</li>
                        <li data-rule="upper">Una mayúscula</li>
                        <li data-rule="lower">Una minúscula</li>
                        <li data-rule="number">Un número</li>
                        <li data-rule="symbol">Un símbolo</li>
                        <li class="req-nota">Sin tu correo, tu nombre ni palabras comunes</li>
                    </ul>
                </div>
                <div class="form-group">
                    <label class="form-label" for="cc-confirmar">Repite la contraseña nueva</label>
                    <input type="password" id="cc-confirmar" class="form-control" autocomplete="new-password" />
                </div>
                <button type="submit" class="btn btn-primary">Cambiar contraseña</button>
            </form>
        </div>`;
    const alerta = overlay.querySelector('.cc-alerta');
    const nueva = overlay.querySelector('#cc-nueva');
    const boton = overlay.querySelector('button[type="submit"]');
    nueva.addEventListener('input', () => marcarRequisitos(overlay.querySelector('.cc-requisitos'), nueva.value));
    const cerrar = () => overlay.remove();
    overlay.querySelector('[data-action="close"]').addEventListener('click', cerrar);
    overlay.querySelector('form').addEventListener('submit', async (event) => {
        event.preventDefault();
        hideAlert(alerta);
        const actual = overlay.querySelector('#cc-actual').value;
        const confirmar = overlay.querySelector('#cc-confirmar').value;
        if (!actual) return showAlert(alerta, 'Escribe tu contraseña actual');
        if (!PASSWORD_REGEX_GLOBAL.test(nueva.value)) return showAlert(alerta, 'La contraseña nueva debe tener entre 12 y 128 caracteres, con mayúscula, minúscula, número y símbolo');
        if (nueva.value !== confirmar) return showAlert(alerta, 'Las contraseñas nuevas no coinciden');
        boton.disabled = true;
        boton.textContent = 'Guardando...';
        try {
            await apiFetch('/cambiar-contrasena', { method: 'POST', body: JSON.stringify({ actual, nueva: nueva.value }) });
            cerrar();
            showResultModal('Tu contraseña fue cambiada. Te enviamos un correo de aviso.', 'success', 'Contraseña cambiada');
        } catch (error) {
            showAlert(alerta, error.message);
            boton.disabled = false;
            boton.textContent = 'Cambiar contraseña';
        }
    });
    document.body.appendChild(overlay);
    overlay.querySelector('#cc-actual').focus();
};

// "Credenciales" en el menu, despues de "Llaves" (todos: admin elige empresa, cliente ve las suyas)
document.addEventListener('DOMContentLoaded', () => {
    const nav = document.querySelector('.sidebar-nav');
    if (!nav || document.getElementById('nav-credenciales')) return;
    const llaves = nav.querySelector('a[href="./keys.html"]');
    const enlace = document.createElement('a');
    enlace.href = './credenciales.html';
    enlace.id = 'nav-credenciales';
    enlace.className = 'sidebar-link' + (location.pathname.endsWith('/credenciales.html') ? ' active' : '');
    enlace.innerHTML = `
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
            stroke-linecap="round" stroke-linejoin="round">
            <rect x="2" y="4" width="20" height="16" rx="2"></rect>
            <circle cx="8" cy="12" r="2.5"></circle>
            <line x1="13" y1="10" x2="18" y2="10"></line>
            <line x1="13" y1="14" x2="16" y2="14"></line>
        </svg>
        Credenciales`;
    if (llaves && llaves.nextSibling) nav.insertBefore(enlace, llaves.nextSibling);
    else nav.appendChild(enlace);
});

// "Auditoria" en el menu, solo para administradores (tambien el admin visual)
document.addEventListener('DOMContentLoaded', () => {
    const nav = document.querySelector('.sidebar-nav');
    const usuario = (() => { try { return JSON.parse(sessionStorage.getItem(USER_KEY) || '{}'); } catch { return {}; } })();
    if (!nav || usuario.rol !== 'admin' || document.getElementById('nav-auditoria')) return;
    const enlace = document.createElement('a');
    enlace.href = './auditoria.html';
    enlace.id = 'nav-auditoria';
    enlace.className = 'sidebar-link' + (location.pathname.endsWith('/auditoria.html') ? ' active' : '');
    enlace.innerHTML = `
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
            stroke-linecap="round" stroke-linejoin="round">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
            <polyline points="14 2 14 8 20 8"></polyline>
            <line x1="8" y1="13" x2="16" y2="13"></line>
            <line x1="8" y1="17" x2="13" y2="17"></line>
        </svg>
        Auditoría`;
    nav.appendChild(enlace);

    // "Estado": salud de los servicios, actividad y alertas (administradores)
    if (!document.getElementById('nav-estado')) {
        const estado = document.createElement('a');
        estado.href = './estado.html';
        estado.id = 'nav-estado';
        estado.className = 'sidebar-link' + (location.pathname.endsWith('/estado.html') ? ' active' : '');
        estado.innerHTML = `
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
            stroke-linecap="round" stroke-linejoin="round">
            <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>
        </svg>
        Estado`;
        nav.appendChild(estado);
    }

    // "Configuracion", solo para el superusuario
    if (usuario.superusuario !== true || document.getElementById('nav-configuracion')) return;
    const config = document.createElement('a');
    config.href = './configuracion.html';
    config.id = 'nav-configuracion';
    config.className = 'sidebar-link' + (location.pathname.endsWith('/configuracion.html') ? ' active' : '');
    config.innerHTML = `
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
            stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="3"></circle>
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
        </svg>
        Configuración`;
    nav.appendChild(config);
});

document.addEventListener('DOMContentLoaded', () => {
    const salir = document.getElementById('link-logout');
    if (!salir || document.getElementById('link-cambiar-contrasena')) return;
    const enlace = document.createElement('a');
    enlace.href = '#';
    enlace.id = 'link-cambiar-contrasena';
    enlace.className = 'sidebar-link sidebar-cambiar-contrasena';
    enlace.innerHTML = `
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
            stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
            <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
        </svg>
        Cambiar contraseña`;
    enlace.addEventListener('click', (event) => {
        event.preventDefault();
        abrirCambioContrasena();
    });
    salir.parentNode.insertBefore(enlace, salir);
});

// ---------- Administracion de usuarios (pantallas de clientes y administradores) ----------

// Ventana de confirmacion; devuelve true si acepta
const confirmar = ({ titulo, mensaje, boton = 'Confirmar', peligro = false }) => new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay show';
    overlay.innerHTML = `
        <div class="modal-box">
            <div class="modal-header">
                <h2 class="modal-title"></h2>
                <button type="button" class="modal-close" data-action="no">&times;</button>
            </div>
            <p class="confirmar-mensaje"></p>
            <div class="confirmar-botones">
                <button type="button" class="btn btn-outline" data-action="no">Cancelar</button>
                <button type="button" class="btn ${peligro ? 'btn-danger' : 'btn-primary'}" data-action="si"></button>
            </div>
        </div>`;
    overlay.querySelector('.modal-title').textContent = titulo;
    overlay.querySelector('.confirmar-mensaje').textContent = mensaje;
    overlay.querySelector('[data-action="si"]').textContent = boton;
    const cerrar = (v) => { overlay.remove(); resolve(v); };
    overlay.querySelectorAll('[data-action="no"]').forEach((b) => b.addEventListener('click', () => cerrar(false)));
    overlay.querySelector('[data-action="si"]').addEventListener('click', () => cerrar(true));
    document.body.appendChild(overlay);
});

const estadoUsuario = (u) => {
    if (u.activo === false) return { texto: 'Desactivado', clase: 'danger' };
    if (u.bloqueado) return { texto: 'Bloqueado por intentos', clase: 'other' };
    return { texto: 'Activo', clase: 'success' };
};

const fechaCorta = (iso) => {
    if (!iso) return '<span class="text-muted">Nunca</span>';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '-';
    return `${escapeHtml(d.toLocaleDateString('es-CO'))}<br><span class="text-muted">${escapeHtml(d.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false }))}</span>`;
};

// Opciones extra del menu de un usuario (solo para administradores completos)
const menuUsuario = (u, { esPaginaAdmins = false } = {}) => {
    const yo = getStoredUser() || {};
    if (yo.rol !== 'admin' || yo.visual) return '';
    const esYo = u.uuid === yo.uuid;
    // A un superusuario solo lo cambia otro superusuario (su rol, solo el script del servidor)
    const esSuper = u.rol === 'superusuario';
    const puedeCambiarlo = !esYo && (!esSuper || yo.superusuario === true);
    const op = (accion, texto) => `<button data-user-action="${accion}">${texto}</button>`;
    const partes = [];
    if (u.activo !== false) partes.push(op('enlace', 'Enviar enlace de contraseña'));
    if (u.bloqueado) partes.push(op('desbloquear', 'Desbloquear'));
    if (esPaginaAdmins && puedeCambiarlo && !esSuper && u.activo !== false) partes.push(u.visual ? op('rol-completo', 'Hacer administrador completo') : op('rol-lectura', 'Hacer de solo lectura'));
    if (puedeCambiarlo) partes.push(u.activo === false ? op('activar', 'Activar') : op('desactivar', 'Desactivar'));
    return partes.join('');
};

// Ejecuta una opcion del menu; devuelve los cambios a aplicar al usuario en la tabla, o null
const accionUsuario = async (accion, u) => {
    const nombre = u.nameApp || u.email || 'este usuario';
    const acciones = {
        enlace: { ruta: '/clients/enlace', cuerpo: {}, cambios: {}, confirmar: null },
        desbloquear: { ruta: '/clients/desbloquear', cuerpo: {}, cambios: { bloqueado: false }, confirmar: null },
        desactivar: { ruta: '/clients/estado', cuerpo: { activo: false }, cambios: { activo: false },
            confirmar: { titulo: 'Desactivar usuario', mensaje: `${nombre} no podrá ingresar y sus sesiones abiertas se cerrarán. Sus llaves no cambian. Puedes volver a activarlo cuando quieras.`, boton: 'Desactivar', peligro: true } },
        activar: { ruta: '/clients/estado', cuerpo: { activo: true }, cambios: { activo: true }, confirmar: null },
        'rol-lectura': { ruta: '/clients/rol', cuerpo: { visual: true }, cambios: { visual: true },
            confirmar: { titulo: 'Administrador de solo lectura', mensaje: `${nombre} podrá ver todo, pero no crear, editar ni eliminar. Tendrá que volver a iniciar sesión.`, boton: 'Cambiar' } },
        'rol-completo': { ruta: '/clients/rol', cuerpo: { visual: false }, cambios: { visual: false },
            confirmar: { titulo: 'Administrador completo', mensaje: `${nombre} podrá crear, editar y eliminar clientes, llaves y usuarios. Tendrá que volver a iniciar sesión.`, boton: 'Cambiar', peligro: true } }
    };
    const a = acciones[accion];
    if (!a) return null;
    if (a.confirmar && !(await confirmar(a.confirmar))) return null;
    // Cambiar el tipo de administrador pide confirmar que eres tu (codigo del correo o passkey)
    let extra = {};
    if (a.ruta === '/clients/rol') {
        const codigoConfirmacion = await confirmarIdentidad();
        if (!codigoConfirmacion) return null;
        extra = { codigoConfirmacion };
    }
    try {
        const data = await apiFetch(a.ruta, { method: 'POST', body: JSON.stringify({ uuid: u.uuid, ...a.cuerpo, ...extra }) });
        showResultModal(data.message || 'Listo', 'success', 'Usuario actualizado');
        return a.cambios;
    } catch (error) {
        showResultModal(error.message, 'danger', 'No se pudo completar');
        return null;
    }
};

// Muestra UNA vez la contraseña que genero el vault, con boton para copiarla
const mostrarContrasenaGenerada = (clave, nombre) => {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay show';
    overlay.innerHTML = `
        <div class="modal-box key-box">
            <div class="modal-header">
                <h2 class="modal-title">Contraseña generada</h2>
                <button type="button" class="modal-close" data-action="close">&times;</button>
            </div>
            <p class="form-hint gen-para"></p>
            <div class="key-display mono"></div>
            <p class="form-hint">Cópiala ahora: no se volverá a mostrar ni se envía por correo. Entrégasela al usuario por un canal seguro.</p>
            <button type="button" class="btn btn-primary" data-action="copy">Copiar contraseña</button>
        </div>
    `;
    overlay.querySelector('.gen-para').textContent = nombre ? `Usuario creado: ${nombre}` : '';
    overlay.querySelector('.key-display').textContent = clave;
    const copyBtn = overlay.querySelector('[data-action="copy"]');
    copyBtn.addEventListener('click', async () => {
        let ok = false;
        try { await navigator.clipboard.writeText(clave); ok = true; } catch { ok = false; }
        copyBtn.textContent = ok ? '¡Copiada!' : 'No se pudo copiar';
        setTimeout(() => { copyBtn.textContent = 'Copiar contraseña'; }, 2000);
    });
    const close = () => overlay.remove();
    overlay.querySelector('[data-action="close"]').addEventListener('click', close);
    document.body.appendChild(overlay);
};

const showResultModal = (message, type = 'success', title) => {
    document.querySelectorAll('.result-modal').forEach((modal) => modal.remove());

    const isSuccess = type === 'success';
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay result-modal show';
    overlay.innerHTML = `
        <div class="modal-box result-box">
            <div class="result-icon ${isSuccess ? 'success' : 'danger'}">${isSuccess ? '✔' : '✕'}</div>
            <h2 class="modal-title result-title"></h2>
            <p class="result-message"></p>
            <button type="button" class="btn ${isSuccess ? 'btn-primary' : 'btn-danger'}">Aceptar</button>
        </div>
    `;
    overlay.querySelector('.result-title').textContent = title || (isSuccess ? 'Operación exitosa' : 'Ocurrió un error');
    overlay.querySelector('.result-message').textContent = message;

    const close = () => overlay.remove();
    overlay.querySelector('button').addEventListener('click', close);
    overlay.addEventListener('click', (event) => {
        if (event.target === overlay) close();
    });

    document.body.appendChild(overlay);
};
