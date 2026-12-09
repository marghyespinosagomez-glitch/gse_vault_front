// Pagina "Estado": salud de los servicios del vault, alertas y actividad reciente.
// Solo administradores (tambien los de solo lectura). Se actualiza cada 30 segundos.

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
    document.getElementById('link-logout').addEventListener('click', (e) => { e.preventDefault(); cerrarSesion(); });
    const navAdmins = document.getElementById('nav-admins');
    if (navAdmins) navAdmins.style.display = 'flex';

    const NOMBRES = {
        dynamo: 'DynamoDB',
        valkey: 'Valkey',
        auditoria: 'Auditoría',
        matcher: 'Matcher',
        correo: 'Correo'
    };

    const duracion = (seg) => {
        const d = Math.floor(seg / 86400);
        const h = Math.floor((seg % 86400) / 3600);
        const m = Math.floor((seg % 3600) / 60);
        return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
    };

    const pintarServicios = (deps) => {
        document.getElementById('estado-servicios').innerHTML = Object.entries(deps).map(([id, d]) => `
            <div class="estado-servicio ${d.ok ? '' : 'falla'}">
                <strong>${escapeHtml(NOMBRES[id] || id)}</strong>
                <span class="badge-typeauth ${d.ok ? 'success' : 'danger'}">${d.ok ? 'Responde' : 'Falla'}</span>
                <div class="text-muted">${d.ok ? `${escapeHtml(d.ms)} ms${d.detalle ? ` · ${escapeHtml(d.detalle)}` : ''}` : escapeHtml(d.detalle || '')}</div>
            </div>`).join('');
    };

    const pintarAlertas = (a) => {
        document.getElementById('estado-alertas-nota').textContent = a.activas
            ? `Se avisa por correo a los superusuarios, como máximo una vez cada ${a.silencioMin} minutos por alerta.`
            : 'Las alertas por correo están apagadas en la configuración del vault (alertas.activas).';
        const filas = a.reglas.map((r) => {
            const estado = r.activa
                ? `<span class="badge-typeauth danger">${r.avisada ? 'Activa (ya se avisó)' : 'Activa'}</span>`
                : '<span class="badge-typeauth success">Normal</span>';
            return `<tr>
                <td>${escapeHtml(r.titulo)}</td>
                <td>${escapeHtml(r.valor)} <span class="text-muted">en ${escapeHtml(r.ventanaMin)} min</span></td>
                <td>${escapeHtml(r.umbral)}</td>
                <td>${estado}</td>
            </tr>`;
        });
        for (const s of a.servicios) {
            filas.unshift(`<tr>
                <td>${escapeHtml(s.titulo)}<br><span class="text-muted">${escapeHtml(s.detalle || '')}</span></td>
                <td>-</td><td>-</td>
                <td><span class="badge-typeauth danger">Activa</span></td>
            </tr>`);
        }
        document.getElementById('estado-alertas').innerHTML = filas.join('');
    };

    const pintarMetricas = (lista) => {
        document.getElementById('estado-metricas').innerHTML = lista.map((m) => `<tr>
            <td>${escapeHtml(m.descripcion)}</td>
            <td>${escapeHtml(m.ultimos15)}</td>
            <td>${escapeHtml(m.ultimaHora)}</td>
        </tr>`).join('');
    };

    const servidor = document.getElementById('estado-servidor');
    const cargar = async () => {
        try {
            const data = await apiFetch('/auditoria/estado', { method: 'GET' });
            const s = data.servidor || {};
            servidor.textContent = `Servidor ${s.nombre || '-'} · encendido hace ${duracion(s.activoDesdeSeg || 0)} · ${s.memoriaMB || '-'} MB · Node ${s.node || '-'} · actualizado ${new Date().toLocaleTimeString('es-CO', { hour12: false })}`;
            pintarServicios(data.dependencias || {});
            pintarAlertas(data.alertas || { reglas: [], servicios: [] });
            pintarMetricas(data.metricas || []);
        } catch (error) {
            servidor.textContent = `No se pudo cargar el estado: ${error.message}`;
        }
    };

    document.getElementById('btn-actualizar').addEventListener('click', cargar);
    cargar();
    setInterval(cargar, 30000);
});
