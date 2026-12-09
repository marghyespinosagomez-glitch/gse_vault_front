// Pantalla de auditoria: quien hizo que, cuando y con que resultado.
// Solo para administradores (tambien el admin visual, que solo lee).
document.addEventListener('DOMContentLoaded', () => {
    if (!haySesion()) {
        window.location.href = './login.html';
        return;
    }
    const usuario = getStoredUser() || {};
    if (usuario.rol !== 'admin') {
        window.location.href = './keys.html';
        return;
    }
    const navAdmins = document.getElementById('nav-admins');
    if (navAdmins) navAdmins.style.display = 'flex';
    document.getElementById('link-logout').addEventListener('click', (e) => { e.preventDefault(); cerrarSesion(); });

    const tbody = document.getElementById('auditoria-tbody');
    const vacio = document.getElementById('empty-state');
    const btnMas = document.getElementById('btn-mas');
    const verificacion = document.getElementById('verificacion');
    const campo = (id) => document.getElementById(id);

    // Nombres legibles de las acciones que registra el vault (core/auditoria/acciones.js)
    const ACCIONES = {
        'sesion.ingresar': 'Inicio de sesión (contraseña)',
        'sesion.codigo': 'Inicio de sesión (código)',
        'sesion.passkey': 'Inicio de sesión (passkey)',
        'passkey.registrar': 'Registró una passkey',
        'passkey.quitar': 'Quitó una passkey',
        'passkey.confirmar': 'Confirmó con passkey',
        'alerta.enviar': 'Alerta enviada por correo',
        'sesion.reenviarCodigo': 'Reenvío del código de ingreso',
        'contrasena.olvide': 'Pidió restablecer contraseña',
        'contrasena.restablecer': 'Restableció la contraseña',
        'contrasena.cambiar': 'Cambió la contraseña',
        'cliente.crear': 'Creó un cliente',
        'cliente.editar': 'Editó un cliente',
        'cliente.borrar': 'Borró un cliente',
        'llave.crear': 'Creó una llave',
        'llave.editar': 'Desactivó una llave',
        'llave.borrar': 'Eliminó una llave',
        'llave.leer': 'Pidió una llave',
        'llave.listar': 'Consultó llaves',
        'llave.ver': 'Vio una llave',
        'llave.solicitarEliminacion': 'Solicitó eliminar una llave',
        'llave.resolverSolicitud': 'Resolvió una solicitud de eliminación',
        'llave.solicitarDestruccion': 'Pidió destruir una llave',
        'llave.resolverDestruccion': 'Resolvió la destrucción de una llave',
        'credencial.crear': 'Creó una credencial de integración',
        'credencial.listar': 'Consultó credenciales',
        'credencial.revocar': 'Revocó una credencial de integración',
        'llaveHuella.ver': 'Vio la llave de huella de una empresa',
        'llaveHuella.rotar': 'Rotó la llave de huella de una empresa',
        'credencial.token': 'El backend de la empresa pidió un token',
        'huella.descifrar': 'Verificó una huella',
        'huella.traducir': 'Tradujo una huella',
        'huella.verificar': 'Verificó una huella (backend de la empresa)',
        'huella.verificarLote': 'Verificó un lote de huellas (backend de la empresa)',
        'huella.llave': 'Pidió la llave pública para cifrar huellas',
        'token.emitir': 'Pidió token del SDK',
        'config.cambiar': 'Cambió la configuración',
        'config.guardarHash': 'Guardó configuración',
        'auditoria.consultar': 'Consultó la auditoría',
        'auditoria.verificar': 'Verificó la auditoría'
    };
    const RESULTADOS = {
        ok: { texto: 'Correcto', clase: 'success' },
        denegado: { texto: 'Denegado', clase: 'danger' },
        error: { texto: 'Error', clase: 'other' }
    };

    let siguiente = null;

    function filtros() {
        const f = {
            desde: campo('f-desde').value ? `${campo('f-desde').value}T00:00:00` : '',
            hasta: campo('f-hasta').value ? `${campo('f-hasta').value}T23:59:59.999` : '',
            actor: campo('f-actor').value.trim(),
            accion: campo('f-accion').value,
            resultado: campo('f-resultado').value,
            objetivo: campo('f-objetivo').value.trim()
        };
        // Las fechas se mandan en hora local convertida a ISO
        if (f.desde) f.desde = new Date(f.desde).toISOString();
        if (f.hasta) f.hasta = new Date(f.hasta).toISOString();
        return f;
    }

    function fecha(iso) {
        const d = new Date(iso);
        const dia = d.toLocaleDateString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' });
        const hora = d.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
        return `${dia}<br><span class="text-muted">${hora}</span>`;
    }

    // Detalle en una linea: clave: valor (solo lo que guardo el vault, nunca secretos)
    function detalle(e) {
        const d = e.detalles || {};
        const partes = Object.entries(d)
            .filter(([k]) => k !== 'status')
            .map(([k, v]) => (k === 'motivo' && MOTIVOS[v]
                ? `motivo: ${MOTIVOS[v]}`
                : `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`));
        if (e.ip) partes.push(`IP: ${e.ip}`);
        return escapeHtml(partes.join(' · ') || '-');
    }

    // Por que se nego un token a una credencial (credencial.token)
    const MOTIVOS = {
        formato: 'datos con formato incorrecto',
        secreto: 'identificador o secreto incorrectos',
        revocada: 'credencial revocada',
        ip: 'IP no permitida',
        empresa: 'empresa desactivada',
        bloqueo: 'bloqueada por intentos fallidos',
        limite: 'demasiados tokens por minuto',
    };

    function fila(e) {
        const r = RESULTADOS[e.resultado] || { texto: e.resultado, clase: 'simple' };
        const tr = document.createElement('tr');
        const quien = e.actorId ? escapeHtml(e.actorId) : '<span class="text-muted">sin sesión</span>';
        const sobre = e.objetivoId
            ? `<span class="text-muted">${escapeHtml(e.objetivoTipo || '')}</span><br><span class="mono" title="${escapeHtml(e.objetivoId)}">${escapeHtml(e.objetivoId.length > 14 ? e.objetivoId.slice(0, 8) + '…' : e.objetivoId)}</span>`
            : '<span class="text-muted">-</span>';
        tr.innerHTML = `
            <td>${fecha(e.ts)}</td>
            <td class="celda-quien">${quien}<br><span class="text-muted">${escapeHtml(e.actorTipo || '')}</span></td>
            <td>${escapeHtml(ACCIONES[e.accion] || e.accion)}</td>
            <td>${sobre}</td>
            <td><span class="badge-typeauth ${r.clase}">${escapeHtml(r.texto)}</span></td>
            <td class="celda-detalle">${detalle(e)}</td>`;
        return tr;
    }

    async function cargar(continuar = false) {
        const f = filtros();
        const params = new URLSearchParams(Object.entries(f).filter(([, v]) => v));
        if (continuar && siguiente) params.set('antesDe', siguiente);
        try {
            const data = await apiFetch(`/auditoria?${params}`, { method: 'GET' });
            if (!continuar) tbody.innerHTML = '';
            (data.eventos || []).forEach((e) => tbody.appendChild(fila(e)));
            siguiente = data.siguiente || null;
            btnMas.style.display = siguiente ? '' : 'none';
            vacio.style.display = tbody.children.length ? 'none' : 'block';
        } catch (error) {
            if (!esSinDatos(error)) showResultModal(`No se pudo cargar la auditoría: ${error.message}`, 'danger', 'Error');
        }
    }

    campo('btn-buscar').addEventListener('click', () => cargar());
    btnMas.addEventListener('click', () => cargar(true));
    campo('btn-limpiar').addEventListener('click', () => {
        ['f-desde', 'f-hasta', 'f-actor', 'f-objetivo'].forEach((id) => (campo(id).value = ''));
        campo('f-accion').value = '';
        campo('f-resultado').value = '';
        cargar();
    });
    ['f-actor', 'f-objetivo'].forEach((id) => campo(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') cargar(); }));

    campo('btn-verificar').addEventListener('click', async () => {
        verificacion.style.display = '';
        verificacion.className = 'aviso-verificacion';
        verificacion.textContent = 'Revisando la cadena de eventos...';
        try {
            const r = await apiFetch('/auditoria/verificar', { method: 'POST' });
            verificacion.className = `aviso-verificacion ${r.ok ? 'ok' : 'mal'}`;
            verificacion.textContent = r.ok
                ? `Integridad correcta: ${r.total} eventos, ninguno fue modificado ni borrado.`
                : `¡Alerta! La cadena está rota en el evento ${r.posicion}: ${r.motivo}. Alguien modificó o borró eventos.`;
        } catch (error) {
            verificacion.className = 'aviso-verificacion mal';
            verificacion.textContent = `No se pudo verificar: ${error.message}`;
        }
    });

    cargar();
});
