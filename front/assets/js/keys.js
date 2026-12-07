document.addEventListener('DOMContentLoaded', () => {
    // Guard: esta pantalla requiere sesion activa
    if (!haySesion()) {
        window.location.href = './login.html';
        return;
    }

    const currentUser = JSON.parse(sessionStorage.getItem(USER_KEY) || '{}');
    const isAdmin = currentUser.rol === 'admin' && !currentUser.visual;
    const isViewOnly = currentUser.rol === 'admin' && currentUser.visual === true;
    const canViewAllClients = isAdmin || isViewOnly;
    const ownUuid = currentUser.uuid;

    const modalAlert = document.getElementById('modal-alert');
    const searchInput = document.getElementById('search-input');
    const tbody = document.getElementById('keys-tbody');
    const emptyState = document.getElementById('empty-state');

    const clientColumn = document.querySelector('.col-client');
    const dateFromInput = document.getElementById('date-from');
    const dateToInput = document.getElementById('date-to');
    const btnClearDateFilter = document.getElementById('btn-clear-date-filter');

    const modalOverlay = document.getElementById('modal-overlay');
    const btnOpenModal = document.getElementById('btn-open-modal');
    const btnCloseModal = document.getElementById('btn-close-modal');
    const createForm = document.getElementById('create-key-form');
    const submitBtn = document.getElementById('btn-submit-key');

    const keyClientGroup = document.getElementById('key-client-group');
    const keyClientSelect = document.getElementById('key-client');
    const algorithmSelect = document.getElementById('key-algorithm');
    const pvkeyInput = document.getElementById('key-pvkey');
    const pvkeyFeedback = document.getElementById('key-pvkey-feedback');
    const btnGenerateKey = document.getElementById('btn-generate-key');
    const dynamicCheckbox = document.getElementById('key-dynamic');
    const dynamicFields = document.getElementById('dynamic-fields');

    const linkLogout = document.getElementById('link-logout');
    const navAdmins = document.getElementById('nav-admins');

    // Longitud exacta que exige cada algoritmo simetrico
    const KEY_LENGTH_BY_ALGORITHM = { '3DES': 24, AES: 32 };
    const KEY_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

    let keys = [];
    let clients = [];

    if (canViewAllClients) {
        clientColumn.style.display = '';
    }
    if (isAdmin) {
        keyClientGroup.style.display = 'block';
    }
    if (isViewOnly) {
        btnOpenModal.style.display = 'none';
    }
    if (isAdmin || isViewOnly) {
        if (navAdmins) navAdmins.style.display = 'flex';
    }

    // ---------- Helpers ----------
    // escapeHtml: en config.js (escapa tambien comillas para usar en atributos)

    // Intenta parsear fechas en formatos no ISO (ej. dd/mm/yyyy) ademas de lo que ya entiende Date()
    function parseFlexibleDate(value) {
        if (value === undefined || value === null || value === '') return null;

        if (typeof value === 'number') {
            // Algunos backends envian epoch en segundos en vez de milisegundos
            const asMs = value < 1e12 ? value * 1000 : value;
            const fromNumber = new Date(asMs);
            return Number.isNaN(fromNumber.getTime()) ? null : fromNumber;
        }

        const direct = new Date(value);
        if (!Number.isNaN(direct.getTime())) return direct;

        const match = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(String(value).trim());
        if (match) {
            const [, day, month, year, hour = '0', minute = '0', second = '0'] = match;
            const fromParts = new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));
            return Number.isNaN(fromParts.getTime()) ? null : fromParts;
        }

        return null;
    }

    function formatDate(value) {
        if (!value) return '-';
        const date = parseFlexibleDate(value);
        if (!date) return escapeHtml(value);
        // Fecha y hora en dos lineas cortas: 20/11/2026 y 05:00
        const dia = date.toLocaleDateString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' });
        const hora = date.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false });
        return `${dia}<br><span class="text-muted">${hora}</span>`;
    }

    function toIsoOrUndefined(value) {
        if (!value) return undefined;
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
    }

    function getClientName(idClient) {
        const client = clients.find((c) => c.uuid === idClient);
        return client ? client.nameApp || client.nombre || client.email || idClient : idClient || '-';
    }

    // El servicio externo no siempre usa el mismo nombre para la fecha de creacion
    function getCreatedAt(key) {
        const known =
            key.createdAt || key.created_at || key.fechaCreacion || key.createDate || key.fecha ||
            key.creationDate || key.dateCreated || key.createdOn || key.registeredAt;
        if (known) return known;

        // Fallback: cualquier campo cuyo nombre sugiera fecha de creacion/alta
        const entry = Object.entries(key).find(([fieldName]) => /creat|alta|registr/i.test(fieldName));
        return entry ? entry[1] : null;
    }

    // Usa el estado que reporte el servicio externo y, si no viene, lo deduce de la vigencia
    function getKeyStatus(key) {
        // Destruida: ya no tiene material (lo que se cifro con ella no abre)
        if (key.destroyedDate) return { label: 'Destruida', variant: 'danger' };
        const reported = key.state ?? key.status ?? key.estado ?? key.active ?? key.enabled ?? key.activo;

        if (typeof reported === 'boolean') {
            return reported
                ? { label: 'Habilitada', variant: 'success' }
                : { label: 'Inhabilitada', variant: 'danger' };
        }

        if (typeof reported === 'string' && reported.trim()) {
            const normalized = reported.trim().toLowerCase();
            if (normalized === 'true') return { label: 'Habilitada', variant: 'success' };
            if (normalized === 'false') return { label: 'Inhabilitada', variant: 'danger' };
            const isOk = ['activa', 'active', 'activo', 'ok', 'valid', 'vigente', 'enabled'].includes(normalized);
            return { label: reported.trim(), variant: isOk ? 'success' : 'danger' };
        }

        if (key.validToDate) {
            const validTo = new Date(key.validToDate);
            if (!Number.isNaN(validTo.getTime())) {
                return validTo.getTime() < Date.now()
                    ? { label: 'Expirada', variant: 'danger' }
                    : { label: 'Vigente', variant: 'success' };
            }
        }

        return { label: '-', variant: 'simple' };
    }

    // ---------- Solicitudes de eliminacion ----------
    // El cliente pide eliminar una llave suya; solo un administrador la aprueba o la rechaza.
    const solicitudPendiente = (key) => Boolean(key.solicitudEliminacion && key.solicitudEliminacion.estado === 'pendiente');
    const llaveActiva = (key) => key.state !== false && !key.deleteDate && !key.deactiveDate;

    // ---------- Destruccion (solo administradores) ----------
    // Una llave desactivada hace N dias (30 por defecto) se puede destruir: un administrador
    // la pide y otro la aprueba con el codigo de su correo. El vault revisa todo.
    let destrucciones = { diasAntesDeDestruir: 30, pendientes: [], destruibles: [] };
    const destruccionPendiente = (key) => Boolean(key.destruccion && key.destruccion.estado === 'pendiente' && !key.destroyedDate);
    const esDestruible = (key) => destrucciones.destruibles.some((k) => k.uuid === key.uuid);

    async function cargarDestrucciones() {
        if (!canViewAllClients) return;
        try {
            const data = await apiFetch('/keys/destrucciones', { method: 'GET' });
            destrucciones = {
                diasAntesDeDestruir: data.diasAntesDeDestruir || 30,
                pendientes: Array.isArray(data.pendientes) ? data.pendientes : [],
                destruibles: Array.isArray(data.destruibles) ? data.destruibles : []
            };
        } catch (error) {
            if (!esSinDatos(error)) showResultModal(`No se pudieron cargar las destrucciones: ${error.message}`, 'danger', 'Error al cargar');
        }
    }

    async function solicitarDestruccion(keyUuid) {
        const motivo = await pedirTexto({
            titulo: 'Pedir destrucción de la llave',
            mensaje: 'Al destruirla se borra para siempre: las huellas que se cifraron con ella ya no se podrán abrir. Otro administrador debe aprobarlo.',
            etiqueta: 'Motivo',
            obligatorio: true,
            boton: 'Pedir destrucción',
            claseBoton: 'btn-danger'
        });
        if (motivo === null) return;
        try {
            await apiFetch('/keys/destruccion/solicitar', { method: 'POST', body: JSON.stringify({ uuid: keyUuid, motivo }) });
            await recargarLlaves();
            showResultModal('La solicitud quedó registrada. Otro administrador la debe aprobar.', 'success', 'Destrucción pedida');
        } catch (error) {
            showResultModal(`No se pudo pedir la destrucción: ${error.message}`, 'danger', 'Error');
        }
    }

    async function aprobarDestruccion(keyUuid) {
        const key = keys.find((k) => k.uuid === keyUuid) || {};
        const motivo = (key.destruccion && key.destruccion.motivo) || '';
        const respuesta = await pedirTexto({
            titulo: 'Aprobar la destrucción',
            mensaje: 'La llave se borrará para siempre y lo que se cifró con ella ya no se podrá abrir. Te enviaremos un código al correo para confirmar.'
                + (motivo ? ` Motivo: "${motivo}"` : ''),
            etiqueta: 'Comentario (opcional)',
            obligatorio: false,
            boton: 'Enviarme el código',
            claseBoton: 'btn-danger'
        });
        if (respuesta === null) return;
        try {
            await apiFetch('/keys/destruccion/codigo', { method: 'POST', body: '{}' });
        } catch (error) {
            showResultModal(`No se pudo enviar el código: ${error.message}`, 'danger', 'Error');
            return;
        }
        const codigo = await pedirTexto({
            titulo: 'Confirmar la destrucción',
            mensaje: 'Escribe el código de 6 dígitos que te llegó al correo.',
            etiqueta: 'Código',
            obligatorio: true,
            boton: 'Destruir la llave',
            claseBoton: 'btn-danger'
        });
        if (codigo === null) return;
        try {
            await apiFetch('/keys/destruccion/resolver', {
                method: 'POST',
                body: JSON.stringify({ uuid: keyUuid, aprobar: true, respuesta, codigoConfirmacion: codigo.replace(/\s+/g, '') })
            });
            await recargarLlaves();
            showResultModal('La llave fue destruida.', 'success', 'Llave destruida');
        } catch (error) {
            showResultModal(`No se pudo destruir la llave: ${error.message}`, 'danger', 'Error');
        }
    }

    async function rechazarDestruccion(keyUuid) {
        const respuesta = await pedirTexto({
            titulo: 'Rechazar la destrucción',
            mensaje: 'La llave queda como está (desactivada) y se puede volver a pedir.',
            etiqueta: 'Comentario (opcional)',
            obligatorio: false,
            boton: 'Rechazar',
            claseBoton: 'btn-primary'
        });
        if (respuesta === null) return;
        try {
            await apiFetch('/keys/destruccion/resolver', { method: 'POST', body: JSON.stringify({ uuid: keyUuid, aprobar: false, respuesta }) });
            await recargarLlaves();
            showResultModal('La solicitud de destrucción fue rechazada.', 'success', 'Solicitud resuelta');
        } catch (error) {
            showResultModal(`No se pudo rechazar: ${error.message}`, 'danger', 'Error');
        }
    }

    // ---------- Historial de una llave ----------
    const ETIQUETAS_HISTORIAL = {
        'llave.crear': 'Creada',
        'llave.rotar': 'Rotó (llave nueva)',
        'llave.editar': 'Desactivada',
        'llave.borrar': 'Eliminada',
        'llave.ver': 'Alguien vio la llave',
        'llave.leer': 'Entregada',
        'llave.solicitarEliminacion': 'Eliminación solicitada',
        'llave.resolverSolicitud': 'Solicitud resuelta',
        'llave.solicitarDestruccion': 'Destrucción pedida',
        'llave.resolverDestruccion': 'Destrucción resuelta'
    };

    function textoEvento(e) {
        const d = e.detalles || {};
        let texto = ETIQUETAS_HISTORIAL[e.accion] || e.accion;
        if (e.accion === 'llave.resolverSolicitud') texto = d.aprobada ? 'Solicitud aprobada: llave eliminada' : 'Solicitud rechazada';
        if (e.accion === 'llave.resolverDestruccion') texto = d.destruida ? 'Llave destruida (aprobada)' : 'Destrucción rechazada';
        if (e.resultado !== 'ok') texto += e.resultado === 'denegado' ? ' (denegado)' : ' (con error)';
        const extra = [];
        if (d.motivo && e.accion !== 'llave.rotar') extra.push(`Motivo: ${d.motivo}`);
        if (d.respuesta) extra.push(`Comentario: ${d.respuesta}`);
        if (e.accion === 'llave.rotar') extra.push('Rotación automática al vencer');
        return { texto, extra: extra.join(' · ') };
    }

    async function abrirHistorial(keyUuid) {
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay show';
        overlay.innerHTML = `
            <div class="modal-box historial-box">
                <div class="modal-header">
                    <h2 class="modal-title">Historial de la llave</h2>
                    <button type="button" class="modal-close" data-action="close">&times;</button>
                </div>
                <p class="form-hint mono historial-uuid"></p>
                <div class="historial-lista"><p class="form-hint">Cargando...</p></div>
            </div>`;
        overlay.querySelector('.historial-uuid').textContent = keyUuid;
        const cerrar = () => overlay.remove();
        overlay.querySelector('[data-action="close"]').addEventListener('click', cerrar);
        overlay.addEventListener('click', (ev) => { if (ev.target === overlay) cerrar(); });
        document.body.appendChild(overlay);

        const lista = overlay.querySelector('.historial-lista');
        try {
            const data = await apiFetch(`/keys/historial?uuid=${encodeURIComponent(keyUuid)}`, { method: 'GET' });
            const eventos = data.eventos || [];
            if (!eventos.length) {
                lista.innerHTML = '<p class="form-hint">Todavía no hay eventos registrados para esta llave.</p>';
                return;
            }
            lista.innerHTML = '<ol class="linea-tiempo"></ol>';
            const ol = lista.querySelector('ol');
            eventos.forEach((e) => {
                const { texto, extra } = textoEvento(e);
                const fecha = new Date(e.ts);
                const quien = e.actorTipo === 'sistema' ? 'Sistema' : (e.actorId || 'sin sesión');
                const li = document.createElement('li');
                li.className = `evento-${e.resultado}`;
                li.innerHTML = `
                    <div class="evento-titulo">${escapeHtml(texto)}</div>
                    <div class="evento-meta">${escapeHtml(fecha.toLocaleString('es-CO'))} · ${escapeHtml(quien)}</div>
                    ${extra ? `<div class="evento-extra">${escapeHtml(extra)}</div>` : ''}`;
                ol.appendChild(li);
            });
        } catch (error) {
            lista.innerHTML = '';
            const p = document.createElement('p');
            p.className = 'form-hint';
            p.textContent = `No se pudo cargar el historial: ${error.message}`;
            lista.appendChild(p);
        }
    }

    function accionesDeLlave(key) {
        const partes = [];
        // Ver la llave: solo quien puede (el vault vuelve a revisar el permiso y lo audita)
        if ((key.tieneLlave || key.pvkey) && !isViewOnly) {
            partes.push(`<button type="button" class="btn-key" data-action="view-key">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                        stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3"></path>
                    </svg>
                    Ver llave
                </button>`);
        }
        if (destruccionPendiente(key)) {
            const quien = key.destruccion.pedidaPor === ownUuid ? ' (la pediste tú)' : '';
            partes.push(`<span class="badge-typeauth danger" title="${escapeHtml('Motivo: ' + (key.destruccion.motivo || '-'))}">Destrucción pendiente${quien}</span>`);
            if (isAdmin) {
                if (key.destruccion.pedidaPor !== ownUuid) {
                    partes.push('<button type="button" class="btn-key btn-aprobar" data-action="approve-destroy">Aprobar destrucción</button>');
                }
                partes.push('<button type="button" class="btn-key btn-rechazar" data-action="reject-destroy">Rechazar</button>');
            }
        } else if (isAdmin && esDestruible(key)) {
            partes.push('<button type="button" class="btn-key btn-rechazar" data-action="request-destroy">Destruir</button>');
        }
        if (solicitudPendiente(key)) {
            partes.push('<span class="badge-typeauth other">Eliminación pendiente</span>');
            if (isAdmin) {
                partes.push('<button type="button" class="btn-key btn-aprobar" data-action="approve-delete">Aprobar</button>');
                partes.push('<button type="button" class="btn-key btn-rechazar" data-action="reject-delete">Rechazar</button>');
            }
        } else if (!canViewAllClients) {
            // Si un administrador rechazo la ultima solicitud, se avisa (el comentario al pasar el mouse)
            const sol = key.solicitudEliminacion;
            if (sol && sol.estado === 'rechazada') {
                const comentario = sol.respuesta ? `Comentario: ${sol.respuesta}` : 'Sin comentario';
                partes.push(`<span class="badge-typeauth simple" title="${escapeHtml(comentario)}">Solicitud rechazada</span>`);
            }
            if (llaveActiva(key) && key.flujo === 'nuevo') {
                partes.push('<button type="button" class="btn-key btn-rechazar" data-action="request-delete">Solicitar eliminación</button>');
            }
        }
        partes.push('<button type="button" class="btn-key btn-historial" data-action="history">Historial</button>');
        return `<div class="acciones-flex">${partes.join('')}</div>`;
    }

    function pintarAvisoSolicitudes() {
        const aviso = document.getElementById('solicitudes-aviso');
        const pendientes = canViewAllClients ? keys.filter(solicitudPendiente).length : 0;
        const destruir = canViewAllClients ? keys.filter(destruccionPendiente).length : 0;
        const textos = [];
        if (pendientes) textos.push(pendientes === 1
            ? 'Hay 1 solicitud de eliminación de llave pendiente de revisión.'
            : `Hay ${pendientes} solicitudes de eliminación de llaves pendientes de revisión.`);
        if (destruir) textos.push(destruir === 1
            ? 'Hay 1 llave con destrucción pendiente de aprobar.'
            : `Hay ${destruir} llaves con destrucción pendiente de aprobar.`);
        aviso.style.display = textos.length ? '' : 'none';
        aviso.textContent = textos.join(' ');
    }

    // Modal con un campo de texto; devuelve el texto o null si se cancela
    function pedirTexto({ titulo, mensaje, etiqueta, obligatorio, boton, claseBoton = 'btn-primary' }) {
        return new Promise((resolve) => {
            const overlay = document.createElement('div');
            overlay.className = 'modal-overlay show';
            overlay.innerHTML = `
                <div class="modal-box">
                    <div class="modal-header">
                        <h2 class="modal-title"></h2>
                        <button type="button" class="modal-close" data-action="close">&times;</button>
                    </div>
                    <p class="form-hint texto-mensaje"></p>
                    <div class="form-group">
                        <label class="form-label texto-etiqueta"></label>
                        <textarea class="form-control" rows="3" maxlength="500"></textarea>
                        <small class="form-hint texto-error"></small>
                    </div>
                    <button type="button" class="btn ${claseBoton}" data-action="ok"></button>
                </div>`;
            overlay.querySelector('.modal-title').textContent = titulo;
            overlay.querySelector('.texto-mensaje').textContent = mensaje;
            overlay.querySelector('.texto-etiqueta').textContent = etiqueta;
            overlay.querySelector('[data-action="ok"]').textContent = boton;
            const campo = overlay.querySelector('textarea');
            const cerrar = (valor) => { overlay.remove(); resolve(valor); };
            overlay.querySelector('[data-action="close"]').addEventListener('click', () => cerrar(null));
            overlay.querySelector('[data-action="ok"]').addEventListener('click', () => {
                const valor = campo.value.trim();
                if (obligatorio && !valor) {
                    overlay.querySelector('.texto-error').textContent = 'Este campo es obligatorio';
                    return;
                }
                cerrar(valor);
            });
            document.body.appendChild(overlay);
            campo.focus();
        });
    }

    async function recargarLlaves() {
        keys = await fetchKeys();
        await cargarDestrucciones();
        renderTable();
    }

    async function solicitarEliminacion(keyUuid) {
        const motivo = await pedirTexto({
            titulo: 'Solicitar eliminación',
            mensaje: 'La llave seguirá activa hasta que un administrador apruebe la solicitud. Una llave eliminada no se puede volver a activar.',
            etiqueta: 'Motivo',
            obligatorio: true,
            boton: 'Enviar solicitud',
            claseBoton: 'btn-danger'
        });
        if (motivo === null) return;
        try {
            await apiFetch('/keys/request-delete', { method: 'POST', body: JSON.stringify({ uuid: keyUuid, motivo }) });
            await recargarLlaves();
            showResultModal('Tu solicitud fue enviada. Un administrador la revisará.', 'success', 'Solicitud enviada');
        } catch (error) {
            showResultModal(`No se pudo enviar la solicitud: ${error.message}`, 'danger', 'Error');
        }
    }

    async function resolverSolicitud(keyUuid, aprobar) {
        const key = keys.find((k) => k.uuid === keyUuid) || {};
        const motivo = (key.solicitudEliminacion && key.solicitudEliminacion.motivo) || '';
        const respuesta = await pedirTexto({
            titulo: aprobar ? 'Aprobar y eliminar la llave' : 'Rechazar la solicitud',
            mensaje: (aprobar
                ? 'La llave se eliminará y no se podrá volver a activar. '
                : 'La llave seguirá activa. ') + (motivo ? `Motivo del cliente: "${motivo}"` : ''),
            etiqueta: 'Comentario (opcional)',
            obligatorio: false,
            boton: aprobar ? 'Aprobar y eliminar' : 'Rechazar',
            claseBoton: aprobar ? 'btn-danger' : 'btn-primary'
        });
        if (respuesta === null) return;
        try {
            await apiFetch('/keys/resolve-delete', { method: 'POST', body: JSON.stringify({ uuid: keyUuid, aprobar, respuesta }) });
            await recargarLlaves();
            showResultModal(aprobar ? 'La llave fue eliminada.' : 'La solicitud fue rechazada.', 'success', 'Solicitud resuelta');
        } catch (error) {
            showResultModal(`No se pudo resolver la solicitud: ${error.message}`, 'danger', 'Error');
        }
    }

    // ---------- Render ----------
    function renderTable() {
        const query = searchInput.value.trim();

        // Filtro por rango de fecha de creacion (inclusive); "hasta" cubre el dia completo
        const fromDate = dateFromInput.value ? new Date(`${dateFromInput.value}T00:00:00`) : null;
        const toDate = dateToInput.value ? new Date(`${dateToInput.value}T23:59:59.999`) : null;

        let rows = keys
            .filter((key) => {
                if (!fromDate && !toDate) return true;
                const createdAt = getCreatedAt(key);
                const createdDate = createdAt ? parseFlexibleDate(createdAt) : null;
                if (!createdDate) return false;
                if (fromDate && createdDate < fromDate) return false;
                if (toDate && createdDate > toDate) return false;
                return true;
            })
            .map((key) => {
                const isDynamic = Boolean(key.dynamic);
                const status = getKeyStatus(key);
                // Un solo campo de busqueda difusa (Levenshtein) sobre nombre, tipo, estado, algoritmo y uuid
                const candidates = [
                    key.clientName || getClientName(key.idClient),
                    isDynamic ? 'Dinámica' : 'Estática',
                    status.label,
                    key.algorithm,
                    key.uuid
                ];
                return { key, score: query ? bestSimilarityAmong(query, candidates) : null };
            });

        if (query) {
            rows = rows.filter((row) => row.score > 0.3).sort((a, b) => b.score - a.score);
        }

        tbody.innerHTML = '';
        emptyState.style.display = rows.length === 0 ? 'block' : 'none';
        pintarAvisoSolicitudes();

        rows.forEach(({ key }, index) => {
            const tr = document.createElement('tr');
            if (query && index === 0) tr.classList.add('best-match');
            const isDynamic = Boolean(key.dynamic);
            const status = getKeyStatus(key);
            const clientCell = canViewAllClients
                ? `<td>${escapeHtml(key.clientName || getClientName(key.idClient))}</td>`
                : '';
            const accionesCell = `<td class="acciones-llave">${accionesDeLlave(key)}</td>`;

            tr.innerHTML = `
                <td class="client-name mono uuid-corto" title="${escapeHtml(key.uuid || '')}">${escapeHtml(key.uuid ? key.uuid.slice(0, 8) + '…' : '-')}</td>
                ${clientCell}
                <td><span class="badge-typeauth ${key.algorithm === 'AES' ? 'auth' : 'simple'}">${escapeHtml(key.algorithm || '-')}</span></td>
                <td><span class="badge-typeauth ${isDynamic ? 'other' : 'simple'}">${isDynamic ? 'Dinámica' : 'Estática'}</span>${key.main ? ' <span class="badge-admin">Principal</span>' : ''}</td>
                <td><span class="badge-typeauth ${status.variant}">${escapeHtml(status.label)}</span></td>
                <td>${formatDate(getCreatedAt(key))}</td>
            `;
            tr.insertAdjacentHTML('beforeend', accionesCell);
            // Solo se guarda el uuid: la llave se pide al abrir el modal
            tr.dataset.keyUuid = key.uuid || '';
            tbody.appendChild(tr);
        });
    }

    // ---------- Modal de la llave con copiado al portapapeles ----------
    async function copyToClipboard(text) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch {
            // navigator.clipboard no existe fuera de contextos seguros (http en otra IP)
            const textarea = document.createElement('textarea');
            textarea.value = text;
            textarea.setAttribute('readonly', '');
            textarea.style.position = 'fixed';
            textarea.style.opacity = '0';
            document.body.appendChild(textarea);
            textarea.select();
            const copied = document.execCommand('copy');
            textarea.remove();
            return copied;
        }
    }

    // Pide la llave al vault solo cuando se va a mostrar (queda en la auditoria)
    async function openKeyModal(keyUuid) {
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay show';
        overlay.innerHTML = `
            <div class="modal-box key-box">
                <div class="modal-header">
                    <h2 class="modal-title">Llave privada</h2>
                    <button type="button" class="modal-close" data-action="close">&times;</button>
                </div>
                <p class="form-hint key-uuid"></p>
                <div class="key-display mono"></div>
                <button type="button" class="btn btn-primary" data-action="copy">Copiar llave</button>
            </div>
        `;
        overlay.querySelector('.key-uuid').textContent = keyUuid ? `UUID: ${keyUuid}` : '';
        const display = overlay.querySelector('.key-display');
        const copyBtn = overlay.querySelector('[data-action="copy"]');
        display.textContent = 'Cargando...';
        copyBtn.disabled = true;
        let pvkey = '';

        copyBtn.addEventListener('click', async () => {
            if (!pvkey) return;
            const copied = await copyToClipboard(pvkey);
            copyBtn.textContent = copied ? '¡Copiada!' : 'No se pudo copiar';
            copyBtn.classList.toggle('btn-danger', !copied);
            setTimeout(() => {
                copyBtn.textContent = 'Copiar llave';
                copyBtn.classList.remove('btn-danger');
            }, 2000);
        });

        const close = () => overlay.remove();
        overlay.querySelector('[data-action="close"]').addEventListener('click', close);
        overlay.addEventListener('click', (event) => {
            if (event.target === overlay) close();
        });

        document.body.appendChild(overlay);

        try {
            const data = await apiFetch('/keys/view', { method: 'POST', body: JSON.stringify({ uuid: keyUuid }) });
            pvkey = data.llave || '';
            display.textContent = pvkey || 'Sin llave';
            copyBtn.disabled = !pvkey;
        } catch (error) {
            display.textContent = error.message || 'No se pudo obtener la llave';
        }
    }

    tbody.addEventListener('click', (event) => {
        const accion = event.target.closest('[data-action]');
        const fila = accion && accion.closest('tr');
        if (accion && fila && accion.dataset.action === 'history') return abrirHistorial(fila.dataset.keyUuid);
        if (accion && fila && accion.dataset.action === 'request-delete') return solicitarEliminacion(fila.dataset.keyUuid);
        if (accion && fila && accion.dataset.action === 'approve-delete') return resolverSolicitud(fila.dataset.keyUuid, true);
        if (accion && fila && accion.dataset.action === 'reject-delete') return resolverSolicitud(fila.dataset.keyUuid, false);
        if (accion && fila && accion.dataset.action === 'request-destroy') return solicitarDestruccion(fila.dataset.keyUuid);
        if (accion && fila && accion.dataset.action === 'approve-destroy') return aprobarDestruccion(fila.dataset.keyUuid);
        if (accion && fila && accion.dataset.action === 'reject-destroy') return rechazarDestruccion(fila.dataset.keyUuid);
        const viewBtn = event.target.closest('[data-action="view-key"]');
        if (!viewBtn) return;
        const tr = viewBtn.closest('tr');
        openKeyModal(tr.dataset.keyUuid);
    });

    searchInput.addEventListener('input', renderTable);
    dateFromInput.addEventListener('change', renderTable);
    dateToInput.addEventListener('change', renderTable);
    btnClearDateFilter.addEventListener('click', () => {
        dateFromInput.value = '';
        dateToInput.value = '';
        renderTable();
    });

    // ---------- Carga de datos ----------
    async function fetchKeys(idClient) {
        try {
            const query = idClient ? `?idClient=${encodeURIComponent(idClient)}` : '';
            const data = await apiFetch(`/keys/list${query}`, { method: 'GET' });
            return Array.isArray(data.keys) ? data.keys : [];
        } catch (error) {
            if (!esSinDatos(error)) showResultModal(`No se pudo cargar la lista de llaves: ${error.message}`, 'danger', 'Error al cargar llaves');
            return [];
        }
    }

    async function fetchClients() {
        try {
            // Cacheada en sessionStorage: solo se pide al backend una vez por sesion
            return await fetchAllClientsCached();
        } catch (error) {
            if (!esSinDatos(error)) showResultModal(`No se pudo cargar la lista de clientes: ${error.message}`, 'danger', 'Error al cargar clientes');
            return [];
        }
    }

    function fillClientSelects() {
        keyClientSelect.innerHTML = clients
            .filter((client) => client.uuid)
            .map((client) => `<option value="${escapeHtml(client.uuid)}">${escapeHtml(getClientName(client.uuid))}</option>`)
            .join('');
    }

    // ---------- Modal ----------
    function updatePvkeyFeedback() {
        const expected = KEY_LENGTH_BY_ALGORITHM[algorithmSelect.value];
        const length = pvkeyInput.value.length;
        if (!length) {
            pvkeyFeedback.textContent = `Debe tener ${expected} caracteres`;
            pvkeyFeedback.classList.remove('hint-invalid', 'hint-valid');
            return;
        }
        const isValid = length === expected;
        pvkeyFeedback.textContent = isValid ? 'Longitud correcta' : `Debe tener ${expected} caracteres (actual: ${length})`;
        pvkeyFeedback.classList.toggle('hint-invalid', !isValid);
        pvkeyFeedback.classList.toggle('hint-valid', isValid);
    }

    function generatePvkey() {
        const length = KEY_LENGTH_BY_ALGORITHM[algorithmSelect.value];
        const bytes = new Uint32Array(length);
        crypto.getRandomValues(bytes);
        pvkeyInput.value = Array.from(bytes, (n) => KEY_ALPHABET[n % KEY_ALPHABET.length]).join('');
        updatePvkeyFeedback();
    }

    pvkeyInput.addEventListener('input', updatePvkeyFeedback);
    algorithmSelect.addEventListener('change', updatePvkeyFeedback);
    btnGenerateKey.addEventListener('click', generatePvkey);
    dynamicCheckbox.addEventListener('change', () => {
        dynamicFields.style.display = dynamicCheckbox.checked ? 'block' : 'none';
    });

    function openModal() {
        modalOverlay.classList.add('show');
        hideAlert(modalAlert);
        createForm.reset();
        dynamicFields.style.display = 'none';
        updatePvkeyFeedback();
    }

    function closeModal() {
        modalOverlay.classList.remove('show');
    }

    btnOpenModal.addEventListener('click', openModal);
    btnCloseModal.addEventListener('click', closeModal);
    modalOverlay.addEventListener('click', (event) => {
        if (event.target === modalOverlay) closeModal();
    });

    // ---------- Crear llave ----------
    createForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        hideAlert(modalAlert);

        const algorithm = algorithmSelect.value;
        const pvkey = pvkeyInput.value.trim();
        const dynamic = dynamicCheckbox.checked;

        if (pvkey.length !== KEY_LENGTH_BY_ALGORITHM[algorithm]) {
            showAlert(modalAlert, `La llave debe tener ${KEY_LENGTH_BY_ALGORITHM[algorithm]} caracteres para ${algorithm}`);
            return;
        }

        const idClient = isAdmin ? keyClientSelect.value : ownUuid;
        if (isAdmin && !idClient) {
            showAlert(modalAlert, 'Selecciona el cliente dueño de la llave');
            return;
        }

        const payload = {
            uuid: crypto.randomUUID(),
            pvkey,
            algorithm,
            dynamic,
            main: document.getElementById('key-main').checked,
            idClient
        };

        if (dynamic) {
            payload.dynamicFreqSeg = Number(document.getElementById('key-dynamic-freq').value) || undefined;
            payload.dynamicWindowsTime = Number(document.getElementById('key-dynamic-window').value) || undefined;
            payload.dynamicValidFrom = toIsoOrUndefined(document.getElementById('key-dynamic-from').value);
            payload.dynamicValidTo = toIsoOrUndefined(document.getElementById('key-dynamic-to').value);
        }

        submitBtn.disabled = true;
        submitBtn.textContent = 'Creando...';

        try {
            const data = await apiFetch('/keys/create', { method: 'POST', body: JSON.stringify(payload) });
            closeModal();

            keys = await fetchKeys();
            renderTable();
            showResultModal(`La llave ${payload.uuid} se creó correctamente.`, 'success', 'Llave creada');
        } catch (error) {
            closeModal();
            showResultModal(`No se pudo crear la llave: ${error.message}`, 'danger', 'Error al crear la llave');
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Crear llave';
        }
    });

    linkLogout.addEventListener('click', (event) => {
        event.preventDefault();
        cerrarSesion();
    });

    // ---------- Carga inicial ----------
    (async function init() {
        if (canViewAllClients) {
            clients = await fetchClients();
            fillClientSelects();
        }
        keys = await fetchKeys();
        await cargarDestrucciones();
        renderTable();
    })();
});
