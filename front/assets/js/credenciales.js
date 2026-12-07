// Credenciales de integracion: las usa el backend de cada empresa para llamar al
// servicio de verificacion de huellas. Admin: elige la empresa. Cliente: las suyas.
// Admin visual: solo ve. El secreto se muestra una vez, al crearla.
document.addEventListener('DOMContentLoaded', () => {
    if (!haySesion()) {
        window.location.href = './login.html';
        return;
    }
    const usuario = getStoredUser() || {};
    const esAdmin = usuario.rol === 'admin';
    const puedeEditar = !usuario.visual;
    const navAdmins = document.getElementById('nav-admins');
    if (navAdmins && esAdmin) navAdmins.style.display = 'flex';
    document.getElementById('link-logout').addEventListener('click', (e) => { e.preventDefault(); cerrarSesion(); });

    const EMPRESA_KEY = 'gse_vault_cred_empresa';
    const selEmpresa = document.getElementById('empresa');
    const btnNueva = document.getElementById('btn-nueva');
    const tbody = document.getElementById('cred-tbody');
    const vacio = document.getElementById('cred-vacio');

    let credenciales = [];
    const seccionHuella = document.getElementById('seccion-huella');
    const huellaTbody = document.getElementById('huella-tbody');
    const huellaVacio = document.getElementById('huella-vacio');
    const btnRotar = document.getElementById('btn-rotar');
    const btnRotarCortar = document.getElementById('btn-rotar-cortar');

    const empresaActual = () => (esAdmin ? selEmpresa.value : usuario.uuid);

    function mostrarVacio(texto) {
        tbody.innerHTML = '';
        vacio.textContent = texto;
        vacio.style.display = 'block';
    }

    function render() {
        if (!credenciales.length) {
            mostrarVacio(puedeEditar ? 'Esta empresa todavía no tiene credenciales. Crea una con "Nueva credencial".' : 'Esta empresa todavía no tiene credenciales.');
            return;
        }
        vacio.style.display = 'none';
        tbody.innerHTML = credenciales.map((c) => {
            const activa = c.estado === 'activa';
            const ips = c.ips && c.ips.length
                ? c.ips.map((ip) => `<span class="mono">${escapeHtml(ip)}</span>`).join('<br>')
                : '<span class="text-muted">Cualquiera</span>';
            const estado = activa
                ? '<span class="badge-typeauth success">Activa</span>'
                : `<span class="badge-typeauth danger">Revocada</span><br><span class="text-muted">${fechaCorta(c.revocada).replace('<br>', ' ')}</span>`;
            const accion = activa && puedeEditar
                ? `<button type="button" class="btn-key" data-revocar="${escapeHtml(c.idCredencial)}">Revocar</button>`
                : '';
            return `<tr>
                <td class="client-name">${escapeHtml(c.nombre)}</td>
                <td><span class="mono">${escapeHtml(c.idCredencial)}</span></td>
                <td>${ips}</td>
                <td>${estado}</td>
                <td class="celda-fecha">${fechaCorta(c.creada)}</td>
                <td class="celda-fecha">${fechaCorta(c.ultimoUso)}</td>
                <td>${accion}</td>
            </tr>`;
        }).join('');
    }

    async function cargar() {
        const idCliente = empresaActual();
        cargarHuella(idCliente);
        btnNueva.style.display = puedeEditar && idCliente ? '' : 'none';
        if (!idCliente) {
            credenciales = [];
            mostrarVacio('Elige una empresa para ver sus credenciales.');
            return;
        }
        mostrarVacio('Cargando...');
        try {
            const data = await apiFetch(`/credenciales?idCliente=${encodeURIComponent(idCliente)}`, { method: 'GET' });
            credenciales = Array.isArray(data.credenciales) ? data.credenciales : [];
            render();
        } catch (error) {
            credenciales = [];
            mostrarVacio('');
            if (!esSinDatos(error)) showResultModal(`No se pudieron cargar las credenciales: ${error.message}`, 'danger', 'Error al cargar');
        }
    }

    // ---------- Empresa (solo administradores) ----------
    async function cargarEmpresas() {
        document.getElementById('caja-empresa').style.display = '';
        let empresas = [];
        try {
            empresas = (await fetchAllClientsCached()).filter((c) => c.rol === 'cliente');
        } catch (error) {
            if (!esSinDatos(error)) showResultModal(`No se pudo cargar la lista de empresas: ${error.message}`, 'danger', 'Error al cargar');
        }
        empresas.sort((a, b) => String(a.nameApp || a.email).localeCompare(String(b.nameApp || b.email), 'es'));
        selEmpresa.innerHTML = '<option value="">Elige una empresa</option>' + empresas.map((c) =>
            `<option value="${escapeHtml(c.uuid)}">${escapeHtml(c.nameApp || c.email || c.uuid)}${c.activo === false ? ' (desactivada)' : ''}</option>`).join('');
        let guardada = '';
        try { guardada = sessionStorage.getItem(EMPRESA_KEY) || ''; } catch { guardada = ''; }
        if (guardada && empresas.some((c) => c.uuid === guardada)) selEmpresa.value = guardada;
        selEmpresa.addEventListener('change', () => {
            try { sessionStorage.setItem(EMPRESA_KEY, selEmpresa.value); } catch { /* sin almacenamiento */ }
            cargar();
        });
    }

    // ---------- Revocar ----------
    tbody.addEventListener('click', async (e) => {
        const boton = e.target.closest('[data-revocar]');
        if (!boton) return;
        const c = credenciales.find((x) => x.idCredencial === boton.dataset.revocar);
        if (!c) return;
        const ok = await confirmar({
            titulo: 'Revocar credencial',
            mensaje: `"${c.nombre}" dejará de funcionar de inmediato y no se puede volver a activar. El backend que la use no podrá verificar huellas hasta que le pongas una credencial nueva.`,
            boton: 'Revocar',
            peligro: true
        });
        if (!ok) return;
        try {
            const data = await apiFetch('/credenciales/revocar', { method: 'POST', body: JSON.stringify({ idCredencial: c.idCredencial }) });
            showResultModal(data.message || 'Credencial revocada', 'success', 'Credencial revocada');
            await cargar();
        } catch (error) {
            showResultModal(error.message, 'danger', 'No se pudo revocar');
        }
    });

    // ---------- Crear ----------
    btnNueva.addEventListener('click', () => {
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay show';
        overlay.innerHTML = `
            <div class="modal-box">
                <div class="modal-header">
                    <h2 class="modal-title">Nueva credencial</h2>
                    <button type="button" class="modal-close" data-action="cerrar">&times;</button>
                </div>
                <div class="alert"></div>
                <form novalidate>
                    <div class="form-group">
                        <label class="form-label" for="cred-nombre">Nombre</label>
                        <input type="text" id="cred-nombre" class="form-control" maxlength="60" placeholder="Ej.: Backend producción" />
                        <p class="form-hint">Para reconocerla: dónde se usa o qué servidor la tiene.</p>
                    </div>
                    <div class="form-group">
                        <label class="form-label" for="cred-ips">IP permitidas (opcional)</label>
                        <textarea id="cred-ips" class="form-control" rows="3" placeholder="203.0.113.10&#10;198.51.100.0/24"></textarea>
                        <p class="form-hint">Una por línea; también rangos como 198.51.100.0/24. Si la dejas vacía se acepta desde cualquier IP: es mejor poner la del servidor de la empresa.</p>
                    </div>
                    <button type="submit" class="btn btn-primary">Crear credencial</button>
                </form>
            </div>`;
        const alerta = overlay.querySelector('.alert');
        const boton = overlay.querySelector('button[type="submit"]');
        const cerrar = () => overlay.remove();
        overlay.querySelector('[data-action="cerrar"]').addEventListener('click', cerrar);
        overlay.querySelector('form').addEventListener('submit', async (e) => {
            e.preventDefault();
            hideAlert(alerta);
            const nombre = overlay.querySelector('#cred-nombre').value.trim();
            const ips = overlay.querySelector('#cred-ips').value.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);
            if (!nombre) {
                showAlert(alerta, 'Escribe un nombre para la credencial.');
                return;
            }
            // Crear una credencial pide confirmar que eres tu (codigo del correo o passkey)
            const codigoConfirmacion = await confirmarIdentidad({ mensaje: 'La credencial da acceso a la API del vault: confirma que eres tú para crearla.' });
            if (!codigoConfirmacion) return;
            boton.disabled = true;
            boton.textContent = 'Creando...';
            try {
                const data = await apiFetch('/credenciales', { method: 'POST', body: JSON.stringify({ idCliente: empresaActual(), nombre, ips, codigoConfirmacion }) });
                cerrar();
                mostrarSecreto(data.credencial, data.secreto);
                cargar();
            } catch (error) {
                showAlert(alerta, error.message);
                boton.disabled = false;
                boton.textContent = 'Crear credencial';
            }
        });
        document.body.appendChild(overlay);
        overlay.querySelector('#cred-nombre').focus();
    });

    // El secreto se ve UNA vez: con botones para copiar y aviso claro
    function mostrarSecreto(credencial, secreto) {
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay show';
        overlay.innerHTML = `
            <div class="modal-box key-box">
                <div class="modal-header">
                    <h2 class="modal-title">Credencial creada</h2>
                </div>
                <p class="form-hint cred-nombre-creada"></p>
                <label class="form-label">Identificador</label>
                <div class="key-display mono" data-valor="id"></div>
                <button type="button" class="btn btn-outline" data-copiar="id">Copiar identificador</button>
                <label class="form-label cred-etiqueta-secreto">Secreto</label>
                <div class="key-display mono" data-valor="secreto"></div>
                <button type="button" class="btn btn-outline" data-copiar="secreto">Copiar secreto</button>
                <div class="alert alert-warning show cred-aviso">Copia el secreto ahora y guárdalo en el servidor de la empresa (variable de entorno o gestor de secretos). No se volverá a mostrar: si se pierde, revoca esta credencial y crea otra.</div>
                <button type="button" class="btn btn-primary" data-action="listo">Ya lo guardé</button>
            </div>`;
        const valores = { id: credencial.idCredencial, secreto };
        overlay.querySelector('.cred-nombre-creada').textContent = credencial.nombre;
        overlay.querySelector('[data-valor="id"]').textContent = valores.id;
        overlay.querySelector('[data-valor="secreto"]').textContent = valores.secreto;
        overlay.querySelectorAll('[data-copiar]').forEach((b) => {
            const texto = b.textContent;
            b.addEventListener('click', async () => {
                let ok = false;
                try { await navigator.clipboard.writeText(valores[b.dataset.copiar]); ok = true; } catch { ok = false; }
                b.textContent = ok ? '¡Copiado!' : 'No se pudo copiar';
                setTimeout(() => { b.textContent = texto; }, 2000);
            });
        });
        overlay.querySelector('[data-action="listo"]').addEventListener('click', async () => {
            const seguro = await confirmar({ titulo: '¿Guardaste el secreto?', mensaje: 'Al cerrar esta ventana el secreto no se vuelve a mostrar.', boton: 'Sí, cerrar' });
            if (seguro) {
                valores.secreto = '';
                overlay.remove();
            }
        });
        document.body.appendChild(overlay);
    }

    // ---------- Llave de huella (GSV1) ----------
    const ESTADOS_HUELLA = {
        activa: ['Activa', 'success'],
        retiro: ['Anterior: aún abre huellas', 'simple'],
        cortada: ['Cortada', 'danger'],
        vencida: ['Vencida', 'simple'],
    };

    async function cargarHuella(idCliente) {
        seccionHuella.style.display = idCliente ? '' : 'none';
        btnRotar.style.display = 'none';
        btnRotarCortar.style.display = 'none';
        if (!idCliente) return;
        huellaTbody.innerHTML = '';
        huellaVacio.textContent = 'Cargando...';
        huellaVacio.style.display = 'block';
        let data;
        try {
            data = await apiFetch(`/credenciales/llave-huella?idCliente=${encodeURIComponent(idCliente)}`, { method: 'GET' });
        } catch (error) {
            huellaVacio.textContent = esSinDatos(error) ? '' : `No se pudo cargar la llave de huella: ${error.message}`;
            return;
        }
        if (idCliente !== empresaActual()) return; // cambiaron de empresa mientras cargaba
        document.getElementById('huella-dias').textContent = data.rotacionDias || 30;
        const versiones = Array.isArray(data.versiones) ? data.versiones : [];
        const hayActiva = versiones.some((v) => v.estado === 'activa');
        if (puedeEditar) {
            btnRotar.style.display = '';
            btnRotar.textContent = hayActiva ? 'Rotar ya' : 'Crear llave';
            btnRotarCortar.style.display = hayActiva ? '' : 'none';
        }
        if (!versiones.length) {
            huellaVacio.textContent = 'Esta empresa todavía no tiene llave de huella: se crea sola la primera vez que su backend la pide.';
            return;
        }
        huellaVacio.style.display = 'none';
        huellaTbody.innerHTML = versiones.map((v) => {
            const [texto, clase] = ESTADOS_HUELLA[v.estado] || [v.estado, 'simple'];
            const hasta = v.estado === 'activa' ? v.rotaDespuesDe : v.retiroHasta;
            return `<tr>
                <td>${escapeHtml(String(v.version))}</td>
                <td><span class="mono">${escapeHtml(v.kid || '')}</span></td>
                <td><span class="badge-typeauth ${clase}">${escapeHtml(texto)}</span></td>
                <td class="celda-fecha">${fechaCorta(v.creada)}</td>
                <td class="celda-fecha">${fechaCorta(hasta)}</td>
            </tr>`;
        }).join('');
    }

    async function rotar(cortar) {
        const idCliente = empresaActual();
        if (!idCliente) return;
        const ok = await confirmar(cortar
            ? {
                titulo: 'Rotar y cortar la llave anterior',
                mensaje: 'Se crea una llave nueva y las anteriores dejan de abrir huellas en este momento. Úsalo si se perdió o robaron un equipo. Las huellas que estén en camino con la llave anterior fallarán y el backend de la empresa tendrá que pedir la llave nueva.',
                boton: 'Rotar y cortar',
                peligro: true
            }
            : {
                titulo: 'Rotar la llave de huella',
                mensaje: 'Se crea una llave nueva. La anterior sigue abriendo huellas durante la gracia, para las que se cifraron justo antes del cambio.',
                boton: 'Rotar'
            });
        if (!ok) return;
        // Rotar y cortar pide confirmar que eres tu (codigo del correo o passkey)
        let codigoConfirmacion;
        if (cortar) {
            codigoConfirmacion = await confirmarIdentidad();
            if (!codigoConfirmacion) return;
        }
        try {
            const data = await apiFetch('/credenciales/rotar-llave-huella', { method: 'POST', body: JSON.stringify({ idCliente, cortar, codigoConfirmacion }) });
            showResultModal(data.mensaje || 'Llave rotada', 'success', 'Llave de huella');
        } catch (error) {
            showResultModal(error.message, 'danger', 'No se pudo rotar');
        }
        cargarHuella(idCliente);
    }
    btnRotar.addEventListener('click', () => rotar(false));
    btnRotarCortar.addEventListener('click', () => rotar(true));

    (async () => {
        if (esAdmin) await cargarEmpresas();
        cargar();
    })();
});
