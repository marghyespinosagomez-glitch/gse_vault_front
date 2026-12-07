// Pantalla de configuracion del vault: solo el superusuario.
// Muestra la configuracion vigente (los secretos llegan tapados con "***" y no se
// pueden editar), deja cambiar valores y guarda con un codigo que llega al correo.
document.addEventListener('DOMContentLoaded', () => {
    if (!haySesion()) {
        window.location.href = './login.html';
        return;
    }
    const usuario = getStoredUser() || {};
    if (usuario.superusuario !== true) {
        window.location.href = './keys.html';
        return;
    }
    const navAdmins = document.getElementById('nav-admins');
    if (navAdmins) navAdmins.style.display = 'flex';
    document.getElementById('link-logout').addEventListener('click', (e) => { e.preventDefault(); cerrarSesion(); });

    const TAPADO = '***';

    // Nombres legibles. Lo que no este aqui se muestra con su ruta.
    const SECCIONES = {
        serv: 'Servicio',
        matcher: 'Comparador de huellas',
        email: 'Servicio de correo',
        auditoria: 'Auditoría',
        llaveMaestra: 'Llave maestra',
        dynamo_vault: 'Dynamo del vault (tablas gsevault_)',
        dynamo: 'Dynamo (tablas compartidas)',
        postgres: 'Postgres (logs)',
        postgres_local: 'Postgres local',
        back_ocr: 'Servicio OCR'
    };
    const CAMPOS = {
        'serv.time_token': 'Duración del token (minutos, de 1 a 60)',
        'serv.sesionWebMinutos': 'Duración máxima de la sesión web (minutos, de 5 a 720)',
        'serv.codigoLogin': 'Pedir código por correo al ingresar',
        'serv.loginIntentos': 'Intentos de ingreso antes de bloquear la cuenta',
        'serv.loginBloqueoSeg': 'Tiempo de bloqueo tras los intentos fallidos (segundos)',
        'serv.urlPortal': 'Dirección del portal (para los enlaces de los correos)',
        'serv.timeExpiredKeys': 'Rotación de llaves por defecto (segundos)',
        'serv.windowTime': 'Ventana de amortiguación por defecto al rotar (segundos)',
        'serv.timeExpiredFinger': 'Tiempo que se guarda una huella verificada (segundos)',
        'serv.validDynamicKey': 'Solo aceptar llaves dinámicas al verificar huellas',
        'serv.validAllUsers': 'Validar todos los usuarios',
        'serv.agentsExcluded': 'Agentes excluidos (separados por coma)',
        'serv.logs': 'Logs en Postgres',
        'auditoria.almacen': 'Dónde se guarda la auditoría ("postgres" o "archivo")',
        'llaveMaestra.proveedor': 'Proveedor de la llave maestra ("local" o "kms")'
    };

    const secciones = document.getElementById('config-secciones');
    const historialBody = document.getElementById('historial-tbody');
    const barra = document.getElementById('barra-cambios');
    const barraTexto = document.getElementById('barra-texto');
    const buscar = document.getElementById('config-buscar');

    let campos = [];   // [{ ruta, valor, tipo, secreto }]
    const cambios = new Map(); // ruta -> valor nuevo (ya con su tipo)
    const invalidos = new Set();

    const tipoDe = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

    // { a: { b: 1 } } -> [{ ruta: 'a.b', valor: 1 }]
    function aplanar(obj, prefijo = '', salida = []) {
        for (const [k, v] of Object.entries(obj || {})) {
            const ruta = prefijo ? `${prefijo}.${k}` : k;
            if (v && typeof v === 'object' && !Array.isArray(v)) aplanar(v, ruta, salida);
            else salida.push({ ruta, valor: v, tipo: tipoDe(v), secreto: v === TAPADO });
        }
        return salida;
    }

    const mostrarValor = (v) => {
        if (v === TAPADO) return 'oculto';
        if (Array.isArray(v)) return v.length ? v.join(', ') : '(vacía)';
        if (typeof v === 'boolean') return v ? 'Sí' : 'No';
        if (v === '') return '(vacío)';
        return String(v);
    };

    const fechaHora = (iso) => {
        if (!iso) return '-';
        const d = new Date(iso);
        return Number.isNaN(d.getTime()) ? '-' : d.toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short', hour12: false });
    };

    // ---------- Editor ----------
    function control(c) {
        const id = `campo-${c.ruta.replace(/[^A-Za-z0-9_-]/g, '_')}`;
        if (c.secreto) return `<input id="${id}" class="form-control" value="Oculto" disabled title="Los secretos se cambian en el servidor" />`;
        if (c.tipo === 'boolean') {
            return `<select id="${id}" class="form-control" data-ruta="${escapeHtml(c.ruta)}">
                <option value="true"${c.valor ? ' selected' : ''}>Sí</option>
                <option value="false"${!c.valor ? ' selected' : ''}>No</option>
            </select>`;
        }
        if (c.tipo === 'number') return `<input id="${id}" type="number" step="any" class="form-control" data-ruta="${escapeHtml(c.ruta)}" value="${escapeHtml(c.valor)}" />`;
        if (c.tipo === 'array') return `<input id="${id}" class="form-control" data-ruta="${escapeHtml(c.ruta)}" value="${escapeHtml(c.valor.join(', '))}" placeholder="Valores separados por coma" />`;
        if (c.tipo === 'string') return `<input id="${id}" class="form-control" data-ruta="${escapeHtml(c.ruta)}" value="${escapeHtml(c.valor)}" />`;
        return `<input id="${id}" class="form-control" value="${escapeHtml(String(c.valor))}" disabled />`;
    }

    function renderEditor() {
        const grupos = new Map();
        for (const c of campos) {
            const seccion = c.ruta.split('.')[0];
            if (!grupos.has(seccion)) grupos.set(seccion, []);
            grupos.get(seccion).push(c);
        }
        // Primero las secciones conocidas, en su orden; luego las demas
        const orden = [...Object.keys(SECCIONES).filter((s) => grupos.has(s)), ...[...grupos.keys()].filter((s) => !SECCIONES[s])];
        secciones.innerHTML = orden.map((s) => `
            <section class="table-card config-seccion" data-seccion="${escapeHtml(s)}">
                <h2 class="config-seccion-titulo">${escapeHtml(SECCIONES[s] || s)}</h2>
                ${grupos.get(s).map((c) => `
                    <div class="config-campo${c.secreto ? ' secreto' : ''}" data-campo="${escapeHtml(c.ruta)}">
                        <label class="config-etiqueta" for="campo-${escapeHtml(c.ruta.replace(/[^A-Za-z0-9_-]/g, '_'))}">
                            <span>${escapeHtml(CAMPOS[c.ruta] || c.ruta.split('.').slice(1).join('.') || c.ruta)}</span>
                            <span class="config-ruta mono">${escapeHtml(c.ruta)}${c.secreto ? ' · secreto' : ''}</span>
                        </label>
                        <div class="config-control">
                            ${control(c)}
                            <span class="config-error"></span>
                        </div>
                    </div>`).join('')}
            </section>`).join('');
        filtrar();
    }

    // Lee el valor del control con el tipo del original; null si no es valido
    function leerValor(c, el) {
        if (c.tipo === 'boolean') return el.value === 'true';
        if (c.tipo === 'number') {
            if (el.value.trim() === '') return { error: 'Escribe un número' };
            const n = Number(el.value);
            return Number.isFinite(n) ? n : { error: 'Escribe un número' };
        }
        if (c.tipo === 'array') {
            const partes = el.value.split(',').map((x) => x.trim()).filter(Boolean);
            const sonNumeros = c.valor.length > 0 && c.valor.every((x) => typeof x === 'number');
            if (!sonNumeros) return partes;
            const nums = partes.map(Number);
            return nums.every(Number.isFinite) ? nums : { error: 'Solo números, separados por coma' };
        }
        return el.value;
    }

    secciones.addEventListener('input', (e) => {
        const el = e.target.closest('[data-ruta]');
        if (!el) return;
        const c = campos.find((x) => x.ruta === el.dataset.ruta);
        if (!c) return;
        const fila = el.closest('.config-campo');
        const error = fila.querySelector('.config-error');
        const v = leerValor(c, el);
        if (v && typeof v === 'object' && !Array.isArray(v) && v.error) {
            invalidos.add(c.ruta);
            cambios.delete(c.ruta);
            error.textContent = v.error;
            fila.classList.add('invalido');
            fila.classList.remove('cambiado');
        } else {
            invalidos.delete(c.ruta);
            error.textContent = '';
            fila.classList.remove('invalido');
            if (JSON.stringify(v) === JSON.stringify(c.valor)) cambios.delete(c.ruta);
            else cambios.set(c.ruta, v);
            fila.classList.toggle('cambiado', cambios.has(c.ruta));
        }
        actualizarBarra();
    });

    function actualizarBarra() {
        const n = cambios.size;
        barra.style.display = n || invalidos.size ? 'flex' : 'none';
        barraTexto.textContent = invalidos.size
            ? 'Hay campos con valores no válidos'
            : `${n} ${n === 1 ? 'campo cambiado' : 'campos cambiados'}`;
        document.getElementById('btn-guardar').disabled = !n || invalidos.size > 0;
    }

    function filtrar() {
        const q = buscar.value.trim().toLowerCase();
        let visibles = 0;
        secciones.querySelectorAll('.config-seccion').forEach((sec) => {
            let enSeccion = 0;
            sec.querySelectorAll('.config-campo').forEach((fila) => {
                const ve = !q || fila.textContent.toLowerCase().includes(q);
                fila.style.display = ve ? '' : 'none';
                if (ve) enSeccion++;
            });
            sec.style.display = enSeccion ? '' : 'none';
            visibles += enSeccion;
        });
        document.getElementById('config-vacio').style.display = visibles ? 'none' : 'block';
    }
    buscar.addEventListener('input', filtrar);

    document.getElementById('btn-descartar').addEventListener('click', () => {
        cambios.clear();
        invalidos.clear();
        renderEditor();
        actualizarBarra();
    });

    // ---------- Historial ----------
    function diferencias(nueva, anterior) {
        const a = new Map(aplanar(anterior).map((c) => [c.ruta, c.valor]));
        const n = new Map(aplanar(nueva).map((c) => [c.ruta, c.valor]));
        const rutas = new Set([...a.keys(), ...n.keys()]);
        return [...rutas].filter((r) => JSON.stringify(a.get(r)) !== JSON.stringify(n.get(r)))
            .map((r) => ({ ruta: r, antes: a.get(r), despues: n.get(r) }));
    }

    function renderHistorial(versiones) {
        document.getElementById('historial-vacio').style.display = versiones.length ? 'none' : 'block';
        historialBody.innerHTML = versiones.map((v, i) => {
            const anterior = versiones[i + 1];
            let detalle;
            if (!anterior) detalle = '<span class="text-muted">Primera versión guardada (o la más antigua que se muestra)</span>';
            else {
                const d = diferencias(v.config, anterior.config);
                detalle = d.length
                    ? `<ul class="config-diferencias">${d.map((x) => `<li><span class="mono">${escapeHtml(x.ruta)}</span>: ${escapeHtml(x.antes === undefined ? '(no existía)' : mostrarValor(x.antes))} → <strong>${escapeHtml(x.despues === undefined ? '(se quitó)' : mostrarValor(x.despues))}</strong></li>`).join('')}</ul>`
                    : '<span class="text-muted">Sin cambios visibles (puede haber cambiado un secreto)</span>';
            }
            const vigente = i === 0 ? ' <span class="badge-typeauth success">Vigente</span>' : '';
            return `<tr>
                <td class="celda-fecha">${escapeHtml(fechaHora(v.Date))}</td>
                <td><span class="mono uuid-corto" title="${escapeHtml(v.idHash || '')}">${escapeHtml((v.idHash || '-').slice(0, 8))}</span>${vigente}</td>
                <td>${detalle}</td>
            </tr>`;
        }).join('');
    }

    // ---------- Carga ----------
    async function cargar() {
        try {
            const data = await apiFetch('/configuracion', { method: 'GET' });
            const actual = data.actual || {};
            document.getElementById('config-origen').textContent = actual.origen === 'base'
                ? `Versión vigente guardada el ${fechaHora(actual.Date)}.`
                : 'Todavía no hay versiones guardadas: se muestra la configuración del archivo del servidor.';
            campos = aplanar(actual.config);
            cambios.clear();
            invalidos.clear();
            renderEditor();
            actualizarBarra();
            renderHistorial(Array.isArray(data.versiones) ? data.versiones : []);
        } catch (error) {
            document.getElementById('config-origen').textContent = '';
            showResultModal(`No se pudo cargar la configuración: ${error.message}`, 'danger', 'Error al cargar');
        }
    }

    // ---------- Guardar: resumen -> codigo del correo (o passkey) -> guardar ----------
    document.getElementById('btn-guardar').addEventListener('click', () => {
        if (!cambios.size || invalidos.size) return;
        const lista = [...cambios.entries()];
        const original = new Map(campos.map((c) => [c.ruta, c.valor]));
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay show';
        overlay.innerHTML = `
            <div class="modal-box config-modal">
                <div class="modal-header">
                    <h2 class="modal-title">Confirmar cambios</h2>
                    <button type="button" class="modal-close" data-action="cerrar">&times;</button>
                </div>
                <ul class="config-diferencias">
                    ${lista.map(([r, v]) => `<li><span class="mono">${escapeHtml(r)}</span>: ${escapeHtml(mostrarValor(original.get(r)))} → <strong>${escapeHtml(mostrarValor(v))}</strong></li>`).join('')}
                </ul>
                <p class="form-hint">Todos los servidores del vault toman la configuración nueva en unos segundos.</p>
                <div class="alert"></div>
                <div class="paso-enviar">
                    ${pkSoportado() && Number((getStoredUser() || {}).passkeys) > 0 ? '<button type="button" class="btn btn-primary" data-action="passkey">Confirmar con mi passkey</button>' : ''}
                    <button type="button" class="btn btn-primary" data-action="enviar">Enviar código a mi correo</button>
                </div>
                <div class="paso-codigo" style="display: none;">
                    <p class="codigo-ayuda">Escribe el código de 6 dígitos que te enviamos al correo. Vence en 10 minutos.</p>
                    <div class="form-group">
                        <input type="text" class="form-control input-codigo" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" />
                    </div>
                    <button type="button" class="btn btn-primary" data-action="guardar">Confirmar y guardar</button>
                    <p class="link-cuenta"><a href="#" data-action="reenviar">Enviar otro código</a></p>
                </div>
            </div>`;
        const alerta = overlay.querySelector('.alert');
        const inputCodigo = overlay.querySelector('.input-codigo');
        const btnEnviar = overlay.querySelector('[data-action="enviar"]');
        const btnGuardar = overlay.querySelector('[data-action="guardar"]');
        const cerrar = () => overlay.remove();
        overlay.querySelector('[data-action="cerrar"]').addEventListener('click', cerrar);

        async function enviarCodigo() {
            hideAlert(alerta);
            btnEnviar.disabled = true;
            try {
                await apiFetch('/configuracion/codigo', { method: 'POST', body: JSON.stringify({}) });
                overlay.querySelector('.paso-enviar').style.display = 'none';
                overlay.querySelector('.paso-codigo').style.display = '';
                inputCodigo.value = '';
                inputCodigo.focus();
                return true;
            } catch (error) {
                showAlert(alerta, error.message);
                return false;
            } finally {
                btnEnviar.disabled = false;
            }
        }
        btnEnviar.addEventListener('click', enviarCodigo);
        overlay.querySelector('[data-action="reenviar"]').addEventListener('click', (e) => {
            e.preventDefault();
            enviarCodigo().then((ok) => { if (ok) showAlert(alerta, 'Te enviamos un código nuevo; el anterior ya no sirve.', 'success'); });
        });
        inputCodigo.addEventListener('input', () => { inputCodigo.value = inputCodigo.value.replace(/\D/g, '').slice(0, 6); });
        inputCodigo.addEventListener('keydown', (e) => { if (e.key === 'Enter') btnGuardar.click(); });

        // Guarda con el codigo del correo o con el comprobante de la passkey
        async function guardar(codigo) {
            btnGuardar.disabled = true;
            btnGuardar.textContent = 'Guardando...';
            try {
                const data = await apiFetch('/configuracion', { method: 'POST', body: JSON.stringify({ cambios: Object.fromEntries(lista), codigo }) });
                cerrar();
                showResultModal(data.message || 'Configuración guardada', 'success', 'Configuración guardada');
                await cargar();
            } catch (error) {
                showAlert(alerta, error.message);
                btnGuardar.disabled = false;
                btnGuardar.textContent = 'Confirmar y guardar';
            }
        }
        btnGuardar.addEventListener('click', () => {
            hideAlert(alerta);
            const codigo = inputCodigo.value.trim();
            if (!/^\d{6}$/.test(codigo)) {
                showAlert(alerta, 'Escribe el código de 6 dígitos.');
                return;
            }
            guardar(codigo);
        });
        const btnPasskey = overlay.querySelector('[data-action="passkey"]');
        if (btnPasskey) btnPasskey.addEventListener('click', async () => {
            hideAlert(alerta);
            btnPasskey.disabled = true;
            try {
                const { opciones } = await apiFetch('/confirmacion/passkey/opciones', { method: 'POST', body: '{}' });
                const respuesta = await pkObtener(opciones);
                const { codigoConfirmacion } = await apiFetch('/confirmacion/passkey', { method: 'POST', body: JSON.stringify({ respuesta }) });
                await guardar(codigoConfirmacion);
            } catch (error) {
                showAlert(alerta, error.message);
            } finally {
                btnPasskey.disabled = false;
            }
        });
        document.body.appendChild(overlay);
    });

    cargar();
});
