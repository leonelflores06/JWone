import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { OAuth2Client } from 'google-auth-library';
import { bd, congregacion, pedir, sumar, unico, usuario } from './ayuda.ts';
const { config } = await import('../src/config.ts');

async function general() { const u = await usuario('Gala', 'General'); config.adminsGenerales.add(u.correo); return u; }

test('el administrador general entra y manda en cualquier congregación sin ser miembro', async () => {
  const g = await congregacion(), h = await sumar(g), u = await general();
  const yo = (await u.pedir('GET', '/yo')).json;
  assert.equal(yo.usuario.adminGeneral, true);
  const suya = yo.congregaciones.find((c: any) => c.id === g.id);
  assert.equal(suya.permisos.length, 16);
  assert.equal(suya.personaId, null);
  for (const r of ['configuracion', 'personas', 'roles', 'auditoria', 'metricas', 'semanas', 'mis-asignaciones', 'informes/mios', 'invitaciones', 'anuncios']) assert.equal((await u.pedir('GET', `${g.c}/${r}`)).estado, 200, r);
  assert.equal((await u.pedir('PUT', `${g.c}/miembros/${h.miembroId}/rol`, { rol: 'admin' })).estado, 200);
  assert.equal((await u.pedir('POST', `${g.c}/invitaciones`, {})).estado, 201);
  assert.equal((await u.pedir('DELETE', `${g.c}/miembros/${h.miembroId}`)).estado, 200);
  // Puede sacar incluso al único administrador.
  const admin = (await g.admin.pedir('GET', '/yo')).json.congregaciones[0].miembroId;
  assert.equal((await u.pedir('DELETE', `${g.c}/miembros/${admin}`)).estado, 200);
  assert.equal((await g.admin.pedir('GET', `${g.c}/personas`)).estado, 404);
  const quien = await bd.una("SELECT usuario_id FROM auditoria WHERE congregacion_id = ? AND tabla = 'membresias' AND registro_id = ? ORDER BY id DESC LIMIT 1", [g.id, admin]);
  assert.equal(quien!.usuario_id, u.id);
});

test('nadie más llega a la administración general ni a otra congregación', async () => {
  const g = await congregacion(), otra = await congregacion(), comun = await usuario();
  for (const u of [g.admin, comun]) {
    assert.equal((await u.pedir('GET', '/admin/congregaciones')).estado, 404);
    assert.equal((await u.pedir('PUT', `/admin/congregaciones/${otra.id}/activa`, { activa: false })).estado, 404);
    assert.equal((await u.pedir('GET', `${otra.c}/personas`)).estado, 404);
    await u.pedir('PATCH', '/yo', { adminGeneral: true, admin_general: 1, correo: 'x@ejemplo.test' });
    const yo = (await u.pedir('GET', '/yo')).json;
    assert.equal(yo.usuario.adminGeneral, false);
    assert.ok(yo.congregaciones.every((c: any) => c.id === g.id));
  }
  assert.equal((await bd.una('SELECT activa FROM congregaciones WHERE id = ?', [otra.id]))!.activa, 1);
});

test('el correo tiene que estar confirmado y coincidir exacto', async () => {
  const u = await general();
  await bd.pool.query('UPDATE usuarios SET correo_verificado_en = NULL WHERE id = ?', [u.id]);
  assert.equal((await u.pedir('GET', '/admin/congregaciones')).estado, 404);
  const base = unico(), parecido = await usuario();
  config.adminsGenerales.add(`jose${base}@ejemplo.test`);
  await bd.pool.query('UPDATE usuarios SET correo = ? WHERE id = ?', [`josé${base}@ejemplo.test`, parecido.id]);
  assert.equal((await parecido.pedir('GET', '/admin/congregaciones')).estado, 404);
});

test('desactivar deja afuera a los hermanos, no al general, y se puede volver atrás', async () => {
  const g = await congregacion(), u = await general();
  const lista = async () => (await u.pedir('GET', '/admin/congregaciones')).json.find((c: any) => c.id === g.id);
  assert.equal((await lista()).administradores, 'Admin Principal');
  assert.equal((await u.pedir('PUT', `/admin/congregaciones/${g.id}/activa`, { activa: false })).estado, 200);
  assert.equal((await lista()).activa, 0);
  assert.equal((await g.admin.pedir('GET', `${g.c}/personas`)).estado, 404);
  assert.deepEqual((await g.admin.pedir('GET', '/yo')).json.congregaciones, []);
  assert.equal((await u.pedir('GET', `${g.c}/personas`)).estado, 200);
  await u.pedir('PUT', `/admin/congregaciones/${g.id}/activa`, { activa: true });
  assert.equal((await g.admin.pedir('GET', `${g.c}/personas`)).estado, 200);
  assert.equal((await u.pedir('PUT', '/admin/congregaciones/999999999/activa', { activa: false })).estado, 404);
  assert.equal((await u.pedir('GET', '/c/999999999/personas')).estado, 404);
});

test('el general puede crear una congregación sin sumarse; los demás siempre quedan como administradores', async () => {
  const u = await general(), comun = await usuario();
  const crear = async (x: any) => (await x.pedir('POST', '/congregaciones', { nombre: `Prueba ${unico()}`, unirme: false })).json.id;
  assert.deepEqual((await u.pedir('GET', `/c/${await crear(u)}/personas`)).json, []);
  const id = await crear(comun);
  assert.equal((await comun.pedir('GET', '/yo')).json.congregaciones[0].id, id);
  assert.equal((await comun.pedir('GET', `/c/${id}/personas`)).json.length, 1);
});

test('con Google, solo una identidad garantizada entra como administrador general', async () => {
  const google = (datos: any) => mock.method(OAuth2Client.prototype, 'verifyIdToken', async () => ({ getPayload: () => ({ email_verified: true, ...datos }) }));
  const entrar = async () => (await pedir('POST', '/google', { credencial: 'x' })).estado;
  // Correo de la lista, todavía sin cuenta: un Google dudoso no la puede crear.
  const email = `${unico()}@ejemplo.test`, sub = unico();
  google({ sub, email });
  config.adminsGenerales.add(email);
  assert.equal(await entrar(), 409);
  // Tampoco sirve si se había enlazado antes de entrar en la lista.
  config.adminsGenerales.delete(email);
  assert.equal(await entrar(), 200);
  config.adminsGenerales.add(email);
  assert.equal(await entrar(), 409);
  google({ sub, email: `${unico()}@gmail.com` });
  assert.equal(await entrar(), 409);
  const gmail = `${unico()}@gmail.com`;
  config.adminsGenerales.add(gmail);
  google({ sub: unico(), email: gmail });
  assert.equal(await entrar(), 200);
  mock.restoreAll();
});
