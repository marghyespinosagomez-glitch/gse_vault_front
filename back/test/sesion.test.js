// Sesiones con cookie httpOnly (utils/sesiones.js, middleware/authMiddleware.js)
// con un vault falso: no toca Dynamo, Valkey ni el correo.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');

// ---------- Vault falso ----------
const llamadas = [];
const vault = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => {
        const body = JSON.parse(b || '{}');
        llamadas.push({ ruta: req.url, token: req.headers['token-gse'] });
        res.setHeader('content-type', 'application/json');
        const responder = (status, data) => { res.statusCode = status; res.end(JSON.stringify(data)); };
        if (req.url.endsWith('/login') && body.email === 'dos@x') {
            if (body.pass !== 'Buena#Clave-82x') return responder(401, { success: false, error: 'x' });
            return responder(200, { segundoPaso: true, reto: 'R'.repeat(43), correo: 'do***@x***', message: 'Te enviamos un código' });
        }
        if (req.url.endsWith('/verificarCodigo')) {
            if (body.reto !== 'R'.repeat(43) || body.codigo !== '123456') return responder(401, { success: false, error: 'El código no es correcto' });
            return responder(200, { uuid: 'u3', email: 'dos@x', rol: 'cliente', nameApp: 'Dos', tokenSession: 'gseVault|token-dos' });
        }
        if (req.url.endsWith('/login')) {
            if (body.pass !== 'Buena#Clave-82x') return responder(401, { success: false, error: 'Correo o contraseña incorrectos' });
            const rol = body.email.startsWith('super') ? 'superusuario' : body.email.startsWith('admin') ? 'admin' : 'cliente';
            return responder(200, { uuid: body.email === 'otra@x' ? 'u2' : 'u1', email: body.email, rol, tokenSession: 'gseVault|token-' + body.email });
        }
        if (req.url.endsWith('/getKeys')) return responder(200, { keys: [{ uuid: 'k1' }] });
        if (req.url.endsWith('/logic/auditoria')) return responder(200, { eventos: [{ id: 1, accion: 'llave.ver', filtros: body }], siguiente: null });
        if (req.url.endsWith('/credencialCrear')) return responder(200, { credencial: { idCredencial: 'gsvc_1', nombre: body.nombre }, secreto: 'gsvs_x', recibido: body });
        if (req.url.endsWith('/logic/credenciales')) return responder(200, { credenciales: [], recibido: body });
        if (req.url.endsWith('/credencialRevocar')) return responder(200, { message: 'Credencial revocada', recibido: body });
        if (req.url.endsWith('/llaveHuella')) return responder(200, { versiones: [], recibido: body });
        if (req.url.endsWith('/rotarLlaveHuella')) return responder(200, { version: 2, cortadas: [], recibido: body });
        if (req.url.endsWith('/getHash')) return responder(200, { actual: { origen: 'archivo', config: { serv: { time_token: 8 } } }, versiones: [] });
        if (req.url.endsWith('/pedirCodigoConfirmacion')) return responder(200, { message: 'Te enviamos un código' });
        if (req.url.endsWith('/changeConfig')) return responder(200, { message: 'Configuración guardada', recibido: body });
        if (req.url.endsWith('/verificarAuditoria')) return responder(200, { ok: true, total: 1 });
        if (req.url.endsWith('/usuarioEstado')) return responder(200, { message: 'Usuario desactivado: ya no puede ingresar', recibido: body });
        if (req.url.endsWith('/usuarioRol')) return responder(409, { success: false, error: 'No puedes cambiar tu propio estado ni tu tipo de administrador' });
        if (req.url.endsWith('/historialLlave')) return body.uuid === 'k1' ? responder(200, { uuid: 'k1', eventos: [{ accion: 'llave.crear' }] }) : responder(404, { success: false, error: 'El identificador de la llave ingresada no existe' });
        if (req.url.endsWith('/destrucciones')) return responder(200, { diasAntesDeDestruir: 30, pendientes: [], destruibles: [] });
        if (req.url.endsWith('/solicitarDestruccion')) return responder(200, { message: 'ok', recibido: body });
        if (req.url.endsWith('/resolverDestruccion')) return body.uuid === 'kx' ? responder(409, { success: false, error: 'La destrucción la debe aprobar un administrador distinto del que la pidió' }) : responder(200, { message: 'ok', recibido: body });
        if (req.url.endsWith('/passkeyOpcionesIngreso')) return responder(200, { reto: 'P'.repeat(43), opciones: { challenge: 'abc', allowCredentials: [] }, interno: 'no-sale' });
        if (req.url.endsWith('/passkeyIngreso')) {
            if (body.reto !== 'P'.repeat(43) || !body.respuesta || body.respuesta.id !== 'cred1') return responder(401, { success: false, error: 'No se pudo verificar la passkey' });
            return responder(200, { uuid: 'u4', email: 'pk@x', rol: 'admin', nameApp: 'Pk', passkeys: 1, tokenSession: 'gseVault|token-pk' });
        }
        if (req.url.endsWith('/logic/passkeys')) return responder(200, { passkeys: [{ id: 'cred1', nombre: 'Equipo' }] });
        if (req.url.endsWith('/passkeyRegistrar')) return responder(200, { message: 'ok', recibido: body });
        if (req.url.endsWith('/passkeyConfirmar')) return responder(200, { codigoConfirmacion: 'pkc_' + 'c'.repeat(43), recibido: body });
        if (req.url.endsWith('/logic/estado')) return responder(200, { servidor: { nombre: 'srv' }, dependencias: {}, alertas: { reglas: [], servicios: [] }, metricas: [] });
        if (req.url.endsWith('/cambiarContrasena')) return responder(200, { message: 'ok' });
        if (req.url.endsWith('/restablecerContrasena')) return responder(200, { message: 'ok', idClient: 'u1' });
        responder(404, {});
    });
});

let base, srv, sesiones;
before(async () => {
    await new Promise((r) => vault.listen(0, '127.0.0.1', r));
    Object.assign(process.env, {
        EXTERNAL_CLIENTS_BASE_URL: `http://127.0.0.1:${vault.address().port}/logic`,
        PORTAL_ORIGENES: 'http://localhost:5500',
        LOGIN_IP_MAX_FALLOS: '1000'
    });
    sesiones = require('../utils/sesiones');
    const { crearApp } = require('../app');
    srv = await new Promise((r) => { const s = crearApp().listen(0, '127.0.0.1', () => r(s)); });
    base = `http://127.0.0.1:${srv.address().port}`;
});
after(() => { srv.close(); vault.close(); });
beforeEach(() => { sesiones._reiniciar(); llamadas.length = 0; });

const pedir = async (metodo, ruta, { body, cookie, headers = {} } = {}) => {
    const r = await fetch(base + ruta, {
        method: metodo,
        headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...headers },
        body: body ? JSON.stringify(body) : undefined
    });
    return { status: r.status, setCookie: r.headers.get('set-cookie'), headers: r.headers, body: await r.json().catch(() => ({})) };
};
const cookieDe = (setCookie) => setCookie && setCookie.split(';')[0];
const entrar = async (email = 'ana@x') => cookieDe((await pedir('POST', '/login', { body: { email, password: 'Buena#Clave-82x' } })).setCookie);

test('login: la sesion va en una cookie httpOnly, Secure y SameSite=Strict; la respuesta no trae token', async () => {
    const r = await pedir('POST', '/login', { body: { email: 'ana@x', password: 'Buena#Clave-82x' } });
    assert.equal(r.status, 200);
    assert.match(r.setCookie, /^gv_sesion=[A-Za-z0-9_-]{43};/);
    assert.match(r.setCookie, /HttpOnly/);
    assert.match(r.setCookie, /Secure/);
    assert.match(r.setCookie, /SameSite=Strict/);
    const texto = JSON.stringify(r.body);
    assert.equal(r.body.token, undefined);
    assert.ok(!texto.includes('gseVault|'), 'el token del vault no sale al navegador');
    assert.ok(!texto.includes('"ts"'));
    assert.equal(r.body.user.rol, 'cliente');
});

test('con la cookie se usa el portal; sin ella, 401 con sesionExpirada', async () => {
    const cookie = await entrar();
    const ok = await pedir('GET', '/keys/list', { cookie });
    assert.equal(ok.status, 200);
    assert.equal(llamadas.at(-1).token, 'gseVault|token-ana@x'); // el back usa el token del vault guardado
    const sin = await pedir('GET', '/keys/list');
    assert.equal(sin.status, 401);
    assert.equal(sin.body.sesionExpirada, true);
});

test('una cookie inventada o el viejo Authorization: Bearer no sirven', async () => {
    assert.equal((await pedir('GET', '/keys/list', { cookie: 'gv_sesion=' + 'A'.repeat(43) })).status, 401);
    assert.equal((await pedir('GET', '/keys/list', { headers: { authorization: 'Bearer eyJhbGciOi.x.y' } })).status, 401);
});

test('cerrar sesion la anula en el servidor: la misma cookie ya no sirve', async () => {
    const cookie = await entrar();
    const r = await pedir('POST', '/logout', { cookie });
    assert.equal(r.status, 200);
    assert.match(r.setCookie, /gv_sesion=;/);
    assert.equal((await pedir('GET', '/keys/list', { cookie })).status, 401);
});

test('vence por inactividad y por tiempo maximo', () => {
    const t0 = Date.now();
    const id = sesiones.crear({ uuid: 'u1' }, t0);
    assert.ok(sesiones.leer(id, t0 + sesiones.INACTIVIDAD_MS - 1000)); // usada a tiempo: sigue
    assert.equal(sesiones.leer(id, t0 + 2 * sesiones.INACTIVIDAD_MS), null); // sin uso: vence
    // Aunque se use seguido, no pasa del maximo
    const id2 = sesiones.crear({ uuid: 'u1' }, t0);
    let t = t0;
    while (t < t0 + sesiones.MAXIMO_MS - 60000) { t += 60000; assert.ok(sesiones.leer(id2, t)); }
    assert.equal(sesiones.leer(id2, t0 + sesiones.MAXIMO_MS + 1000), null);
});

test('cambiar la contraseña cierra las demas sesiones de la cuenta, no la actual ni las de otros', async () => {
    const actual = await entrar('ana@x');
    const otroNavegador = await entrar('ana@x');
    const otraCuenta = await entrar('otra@x');
    const r = await pedir('POST', '/cambiar-contrasena', { cookie: actual, body: { actual: 'a', nueva: 'b' } });
    assert.equal(r.status, 200);
    assert.equal((await pedir('GET', '/keys/list', { cookie: actual })).status, 200);
    assert.equal((await pedir('GET', '/keys/list', { cookie: otroNavegador })).status, 401);
    assert.equal((await pedir('GET', '/keys/list', { cookie: otraCuenta })).status, 200);
});

test('restablecer la contraseña cierra todas las sesiones de esa cuenta', async () => {
    const a = await entrar('ana@x');
    const b = await entrar('ana@x');
    assert.equal((await pedir('POST', '/restablecer', { body: { token: 't', nueva: 'n' } })).status, 200);
    assert.equal((await pedir('GET', '/keys/list', { cookie: a })).status, 401);
    assert.equal((await pedir('GET', '/keys/list', { cookie: b })).status, 401);
});

test('CORS: solo el portal, con credenciales; otro origen no puede hacer POST', async () => {
    const pre = await fetch(base + '/login', { method: 'OPTIONS', headers: { origin: 'http://localhost:5500', 'access-control-request-method': 'POST' } });
    assert.equal(pre.headers.get('access-control-allow-origin'), 'http://localhost:5500');
    assert.equal(pre.headers.get('access-control-allow-credentials'), 'true');
    const malo = await fetch(base + '/login', { method: 'OPTIONS', headers: { origin: 'https://sitio-malo.com', 'access-control-request-method': 'POST' } });
    assert.notEqual(malo.headers.get('access-control-allow-origin'), 'https://sitio-malo.com');
    const cookie = await entrar();
    const post = await pedir('POST', '/keys/view', { cookie, body: { uuid: 'k1' }, headers: { origin: 'https://sitio-malo.com' } });
    assert.equal(post.status, 403);
});

test('con codigo por correo: la contraseña sola no abre sesion; el codigo si', async () => {
    const paso1 = await pedir('POST', '/login', { body: { email: 'dos@x', password: 'Buena#Clave-82x' } });
    assert.equal(paso1.status, 200);
    assert.equal(paso1.body.segundoPaso, true);
    assert.equal(paso1.setCookie, null, 'todavia no hay cookie de sesion');
    const malo = await pedir('POST', '/login/codigo', { body: { reto: paso1.body.reto, codigo: '000000' } });
    assert.equal(malo.status, 401);
    assert.equal(malo.setCookie, null);
    const paso2 = await pedir('POST', '/login/codigo', { body: { reto: paso1.body.reto, codigo: '123456' } });
    assert.equal(paso2.status, 200);
    assert.match(paso2.setCookie, /^gv_sesion=/);
    assert.equal(paso2.body.user.email, 'dos@x');
    assert.ok(!JSON.stringify(paso2.body).includes('gseVault|'));
    assert.equal((await pedir('GET', '/keys/list', { cookie: cookieDe(paso2.setCookie) })).status, 200);
    assert.equal(llamadas.at(-1).token, 'gseVault|token-dos');
});

test('auditoria: solo administradores; los filtros llegan al vault y nada mas', async () => {
    const admin = await entrar('admin@x');
    const r = await pedir('GET', '/auditoria?actor=maria&accion=llave.&otro=x', { cookie: admin });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.eventos[0].filtros, { actor: 'maria', accion: 'llave.' });
    assert.equal((await pedir('POST', '/auditoria/verificar', { cookie: admin })).body.ok, true);
    const cliente = await entrar('ana@x');
    assert.equal((await pedir('GET', '/auditoria', { cookie: cliente })).status, 403);
    assert.equal((await pedir('GET', '/auditoria')).status, 401);
});

test('historial de una llave: pasa el uuid al vault y respeta su respuesta', async () => {
    const cookie = await entrar('ana@x');
    const ok = await pedir('GET', '/keys/historial?uuid=k1', { cookie });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body.eventos, [{ accion: 'llave.crear' }]);
    assert.equal((await pedir('GET', '/keys/historial?uuid=ajena', { cookie })).status, 404);
    assert.equal((await pedir('GET', '/keys/historial', { cookie })).status, 400);
    assert.equal((await pedir('GET', '/keys/historial?uuid=k1')).status, 401);
});

test('administrar usuarios: solo administradores; pasa los datos y los errores del vault', async () => {
    const admin = await entrar('admin@x');
    const r = await pedir('POST', '/clients/estado', { cookie: admin, body: { uuid: 'c1', activo: false, otro: 'x' } });
    assert.equal(r.status, 200);
    assert.equal(r.body.message, 'Usuario desactivado: ya no puede ingresar');
    const propio = await pedir('POST', '/clients/rol', { cookie: admin, body: { uuid: 'u1', visual: true } });
    assert.equal(propio.status, 409);
    assert.equal(propio.body.message, 'No puedes cambiar tu propio estado ni tu tipo de administrador');
    const cliente = await entrar('ana@x');
    assert.equal((await pedir('POST', '/clients/estado', { cookie: cliente, body: { uuid: 'c1', activo: false } })).status, 403);
});

test('superusuario: entra como administrador con la marca superusuario', async () => {
    const r = await pedir('POST', '/login', { body: { email: 'super@x', password: 'Buena#Clave-82x' } });
    assert.equal(r.status, 200);
    assert.equal(r.body.user.rol, 'admin');
    assert.equal(r.body.user.superusuario, true);
    assert.equal(r.body.user.admin, true);
    // Puede ver la auditoria como cualquier administrador
    assert.equal((await pedir('GET', '/auditoria', { cookie: cookieDe(r.setCookie) })).status, 200);
});

test('configuracion: solo el superusuario; los cambios llegan al vault con el codigo', async () => {
    const admin = await entrar('admin@x');
    const cliente = await entrar('ana@x');
    const sup = await entrar('super@x');
    assert.equal((await pedir('GET', '/configuracion', { cookie: admin })).status, 403);
    assert.equal((await pedir('GET', '/configuracion', { cookie: cliente })).status, 403);
    assert.equal((await pedir('POST', '/configuracion/codigo', { cookie: admin })).status, 403);
    assert.equal((await pedir('GET', '/configuracion')).status, 401);

    const r = await pedir('GET', '/configuracion', { cookie: sup });
    assert.equal(r.status, 200);
    assert.equal(r.body.actual.config.serv.time_token, 8);
    assert.equal((await pedir('POST', '/configuracion/codigo', { cookie: sup })).status, 200);

    const ok = await pedir('POST', '/configuracion', { cookie: sup, body: { cambios: { 'serv.time_token': 9 }, codigo: '123456' } });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body.recibido, { 'serv.time_token': 9, codigoConfirmacion: '123456' });

    // Lo que no sirve ni llega al vault
    llamadas.length = 0;
    for (const body of [
        { cambios: {}, codigo: '123456' },
        { cambios: { 'serv.time_token': 9 } },
        { cambios: { 'serv.time_token': 9 }, codigo: '12' },
        { cambios: { 'serv.x': { a: 1 } }, codigo: '123456' },
        { cambios: { 'codigoConfirmacion': '1' }, codigo: '123456' },
        { cambios: { '__proto__.x': 1 }, codigo: '123456' },
        { cambios: { 'a..b': 1 }, codigo: '123456' }
    ]) assert.equal((await pedir('POST', '/configuracion', { cookie: sup, body })).status, 400, JSON.stringify(body));
    assert.equal(llamadas.length, 0);
});

test('credenciales: llegan al vault con el token de la sesion; el admin visual solo lista', async () => {
    const cliente = await entrar('ana@x');
    const r = await pedir('POST', '/credenciales', { cookie: cliente, body: { idCliente: 'c9', nombre: 'Backend', ips: ['10.0.0.1'], hashSecreto: 'x' } });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.recibido, { idCliente: 'c9', nombre: 'Backend', ips: ['10.0.0.1'] });
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(llamadas.at(-1).token, 'gseVault|token-ana@x');
    assert.deepEqual((await pedir('GET', '/credenciales?idCliente=c9', { cookie: cliente })).body.recibido, { idCliente: 'c9' });
    assert.deepEqual((await pedir('POST', '/credenciales/revocar', { cookie: cliente, body: { idCredencial: 'gsvc_1' } })).body.recibido, { idCredencial: 'gsvc_1' });
    assert.equal((await pedir('GET', '/credenciales')).status, 401);

    const visual = await entrar('admin-visual@x');
    sesiones.leer(visual.split('=')[1]).usuario.visual = true;
    assert.equal((await pedir('GET', '/credenciales?idCliente=c9', { cookie: visual })).status, 200);
    assert.equal((await pedir('POST', '/credenciales', { cookie: visual, body: { nombre: 'x' } })).status, 403);
    assert.equal((await pedir('POST', '/credenciales/revocar', { cookie: visual, body: { idCredencial: 'gsvc_1' } })).status, 403);
});

test('llave de huella: ver y rotar llegan al vault; cortar solo si es true; el admin visual solo ve', async () => {
    const cliente = await entrar('ana@x');
    assert.deepEqual((await pedir('GET', '/credenciales/llave-huella?idCliente=c9', { cookie: cliente })).body.recibido, { idCliente: 'c9' });
    const r = await pedir('POST', '/credenciales/rotar-llave-huella', { cookie: cliente, body: { idCliente: 'c9', cortar: true, extra: 'x' } });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.recibido, { idCliente: 'c9', cortar: true });
    assert.deepEqual((await pedir('POST', '/credenciales/rotar-llave-huella', { cookie: cliente, body: { idCliente: 'c9', cortar: 'si' } })).body.recibido, { idCliente: 'c9', cortar: false });
    assert.equal((await pedir('GET', '/credenciales/llave-huella?idCliente=c9')).status, 401);

    const visual = await entrar('admin-visual@x');
    sesiones.leer(visual.split('=')[1]).usuario.visual = true;
    assert.equal((await pedir('GET', '/credenciales/llave-huella?idCliente=c9', { cookie: visual })).status, 200);
    assert.equal((await pedir('POST', '/credenciales/rotar-llave-huella', { cookie: visual, body: { idCliente: 'c9' } })).status, 403);
});

test('destruir llaves: solo administradores; pasa solo los campos elegidos y los errores del vault; el admin visual solo ve', async () => {
    const admin = await entrar('admin@x');
    assert.equal((await pedir('GET', '/keys/destrucciones', { cookie: admin })).body.diasAntesDeDestruir, 30);
    const p = await pedir('POST', '/keys/destruccion/solicitar', { cookie: admin, body: { uuid: 'k1', motivo: 'm', extra: 'x' } });
    assert.deepEqual(p.body.recibido, { uuid: 'k1', motivo: 'm' });
    assert.equal((await pedir('POST', '/keys/destruccion/codigo', { cookie: admin, body: {} })).status, 200);
    const r = await pedir('POST', '/keys/destruccion/resolver', { cookie: admin, body: { uuid: 'k1', aprobar: true, respuesta: 'ok', codigoConfirmacion: '123456', otro: 1 } });
    assert.deepEqual(r.body.recibido, { uuid: 'k1', aprobar: true, respuesta: 'ok', codigoConfirmacion: '123456' });
    const mal = await pedir('POST', '/keys/destruccion/resolver', { cookie: admin, body: { uuid: 'kx', aprobar: true } });
    assert.equal(mal.status, 409);
    assert.equal(mal.body.message, 'La destrucción la debe aprobar un administrador distinto del que la pidió');

    const cliente = await entrar('ana@x');
    for (const [m, ruta] of [['GET', '/keys/destrucciones'], ['POST', '/keys/destruccion/solicitar'], ['POST', '/keys/destruccion/resolver']])
        assert.equal((await pedir(m, ruta, { cookie: cliente, body: m === 'POST' ? { uuid: 'k1' } : undefined })).status, 403, ruta);

    const visual = await entrar('admin-visual@x');
    sesiones.leer(visual.split('=')[1]).usuario.visual = true;
    assert.equal((await pedir('GET', '/keys/destrucciones', { cookie: visual })).status, 200);
    for (const ruta of ['/keys/destruccion/solicitar', '/keys/destruccion/codigo', '/keys/destruccion/resolver'])
        assert.equal((await pedir('POST', ruta, { cookie: visual, body: { uuid: 'k1' } })).status, 403, ruta);
});

test('entrar con passkey: abre la sesion con cookie; si el vault la rechaza, 401 sin cookie', async () => {
    const o = await pedir('POST', '/login/passkey/opciones', { body: { email: 'pk@x' } });
    assert.equal(o.status, 200);
    assert.deepEqual(Object.keys(o.body).sort(), ['opciones', 'reto']);
    const malo = await pedir('POST', '/login/passkey', { body: { reto: o.body.reto, respuesta: { id: 'otra' } } });
    assert.equal(malo.status, 401);
    assert.equal(malo.setCookie, null);
    const r = await pedir('POST', '/login/passkey', { body: { reto: o.body.reto, respuesta: { id: 'cred1' } } });
    assert.equal(r.status, 200);
    assert.match(r.setCookie, /HttpOnly/i);
    assert.ok(!JSON.stringify(r.body).includes('token-pk'));
    assert.equal(r.body.user.passkeys, 1);
    const cookie = cookieDe(r.setCookie);
    assert.equal((await pedir('GET', '/passkeys', { cookie })).body.passkeys.length, 1);
    assert.equal(llamadas.at(-1).token, 'gseVault|token-pk');
});

test('passkeys y confirmacion: requieren sesion y pasan solo los campos elegidos', async () => {
    assert.equal((await pedir('GET', '/passkeys')).status, 401);
    const cookie = await entrar('cli@x');
    const reg = await pedir('POST', '/passkeys/registrar', { cookie, body: { respuesta: { id: 'x' }, nombre: 'N', codigoConfirmacion: '123456', extra: 1 } });
    assert.deepEqual(reg.body.recibido, { respuesta: { id: 'x' }, nombre: 'N', codigoConfirmacion: '123456' });
    const c = await pedir('POST', '/confirmacion/passkey', { cookie, body: { respuesta: { id: 'x' } } });
    assert.match(c.body.codigoConfirmacion, /^pkc_/);
    // El comprobante sirve en la configuracion y llega a las credenciales
    const sup = await entrar('super@x');
    const conf = await pedir('POST', '/configuracion', { cookie: sup, body: { cambios: { 'serv.time_token': 8 }, codigo: c.body.codigoConfirmacion } });
    assert.equal(conf.body.recibido.codigoConfirmacion, c.body.codigoConfirmacion);
    const adm = await entrar('admin@x');
    const cred = await pedir('POST', '/credenciales', { cookie: adm, body: { idCliente: 'c1', nombre: 'B', codigoConfirmacion: '654321' } });
    assert.equal(cred.body.recibido.codigoConfirmacion, '654321');
    const rot = await pedir('POST', '/credenciales/rotar-llave-huella', { cookie: adm, body: { idCliente: 'c1', cortar: true, codigoConfirmacion: '654321' } });
    assert.equal(rot.body.recibido.codigoConfirmacion, '654321');
});

test('estado: solo administradores ven el panel', async () => {
    assert.equal((await pedir('GET', '/auditoria/estado')).status, 401);
    assert.equal((await pedir('GET', '/auditoria/estado', { cookie: await entrar('cli@x') })).status, 403);
    const r = await pedir('GET', '/auditoria/estado', { cookie: await entrar('admin@x') });
    assert.equal(r.status, 200);
    assert.equal(r.body.servidor.nombre, 'srv');
    assert.equal(llamadas.at(-1).ruta, '/logic/estado');
});
