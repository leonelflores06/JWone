import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { bd, CLAVE, pedir, unico, usuario } from './ayuda.ts';
import { OAuth2Client } from 'google-auth-library';
import { armar, procesarCola } from '../src/correo.ts';

const cola = (para: string) => bd.filas('SELECT plantilla, datos, estado FROM correos_cola WHERE para = ? ORDER BY id', [para]);
const tokenDe = async (para: string) => JSON.parse((await cola(para)).at(-1)!.datos).enlace.split('#')[1];

test('registro, confirmación y entrada', async () => {
  const correo = `${unico()}@ejemplo.test`;
  const alta = { nombre: 'Rosa', apellido: 'Díaz', correo, clave: CLAVE };
  const r = await pedir('POST', '/registro', alta);
  assert.equal(r.estado, 202);
  assert.equal((await pedir('POST', '/entrar', { correo, clave: CLAVE })).json.codigo, 'sin_verificar');
  const token = await tokenDe(correo);
  assert.equal((await pedir('POST', '/confirmar', { token, clave: 'otra cualquiera' })).estado, 400, 'con el enlace solo no alcanza');
  const c = await pedir('POST', '/confirmar', { token, clave: CLAVE });
  assert.equal(c.estado, 200);
  assert.equal((await pedir('POST', '/confirmar', { token, clave: CLAVE })).estado, 400, 'el enlace sirve una sola vez');
  const yo = await pedir.call({ token: c.json.token }, 'GET', '/yo');
  assert.equal(yo.json.usuario.correo, correo);
  assert.deepEqual(yo.json.congregaciones, [], 'arranca sin congregación');

  const otra = await pedir('POST', '/registro', { ...alta, clave: 'clave del intruso' });
  assert.deepEqual([otra.estado, otra.json], [r.estado, r.json], 'no revela que la cuenta existe');
  assert.equal((await cola(correo)).at(-1)!.plantilla, 'cuenta_existente');
  assert.equal((await pedir('POST', '/entrar', { correo, clave: 'clave del intruso' })).estado, 401);
});

test('la clave se guarda cifrada y no aparece en la auditoría', async () => {
  const u = await usuario();
  const f = await bd.una('SELECT password_hash FROM usuarios WHERE id = ?', [u.id]);
  assert.match(f!.password_hash, /^scrypt\$/);
  const a = await bd.una("SELECT despues FROM auditoria WHERE tabla = 'usuarios' AND registro_id = ?", [u.id]);
  assert.ok(a && !String(a.despues).includes('scrypt'));
});

test('restablecer la clave cierra las sesiones abiertas', async () => {
  const u = await usuario();
  assert.equal((await pedir('POST', '/olvide', { correo: 'nadie@ejemplo.test' })).estado, 202);
  await pedir('POST', '/olvide', { correo: u.correo });
  assert.equal((await pedir('POST', '/nueva-clave', { token: await tokenDe(u.correo), clave: 'otra clave nueva' })).estado, 200);
  assert.equal((await u.pedir('GET', '/yo')).json.usuario, null);
  assert.equal((await pedir('POST', '/entrar', { correo: u.correo, clave: CLAVE })).estado, 401);
  assert.equal((await pedir('POST', '/entrar', { correo: u.correo, clave: 'otra clave nueva' })).estado, 200);
});

test('la web usa cookie segura y rechaza pedidos de otros sitios', async () => {
  const u = await usuario();
  const r = await pedir('POST', '/entrar', { correo: u.correo, clave: CLAVE }, { 'x-cliente': 'web' });
  const cookie = r.h.get('set-cookie')!;
  assert.match(cookie, /HttpOnly/); assert.match(cookie, /SameSite=Lax/);
  assert.equal(r.json.token, undefined);
  const soloCookie = { cookie: cookie.split(';')[0]! };
  assert.equal((await pedir('PATCH', '/yo', { nombre: 'X' }, { ...soloCookie, 'x-jw': '' })).estado, 403);
  assert.equal((await pedir('PATCH', '/yo', { modo_simple: true }, soloCookie)).estado, 200);
  assert.equal((await pedir('GET', '/yo', undefined, soloCookie)).json.usuario.modo_simple, 1);
});

test('frena los intentos repetidos sobre un mismo correo', async () => {
  const correo = `${unico()}@ejemplo.test`;
  const estados = [];
  for (let i = 0; i < 12; i++) estados.push((await pedir('POST', '/entrar', { correo, clave: 'x' })).estado);
  assert.equal(estados.at(-1), 429);
});

test('Google: crea la cuenta, y descarta la clave de quien registró un correo ajeno', async () => {
  const datos = { sub: unico(), email: `${unico()}@ejemplo.test`, email_verified: true, given_name: 'Leo', family_name: 'Paz' };
  mock.method(OAuth2Client.prototype, 'verifyIdToken', async ({ idToken }: any) => {
    if (idToken !== 'bueno') throw new Error('firma inválida');
    return { getPayload: () => datos };
  });
  assert.equal((await pedir('POST', '/google', { credencial: 'malo' })).estado, 401);
  await pedir('POST', '/registro', { nombre: 'Intruso', apellido: 'X', correo: datos.email, clave: CLAVE });
  const tokenIntruso = await tokenDe(datos.email);
  const g = await pedir('POST', '/google', { credencial: 'bueno' });
  assert.equal(g.estado, 200);
  assert.equal((await pedir('POST', '/entrar', { correo: datos.email, clave: CLAVE })).estado, 401);
  assert.equal((await pedir('POST', '/confirmar', { token: tokenIntruso, clave: CLAVE })).estado, 400);
  const otra = await pedir('POST', '/google', { credencial: 'bueno' });
  const id = async (t: string) => (await pedir.call({ token: t }, 'GET', '/yo')).json.usuario.id;
  assert.equal(await id(g.json.token), await id(otra.json.token));
  mock.restoreAll();
});

test('la cola envía y borra los datos con enlaces; el contenido se escapa', async () => {
  const u = await usuario();
  await pedir('POST', '/olvide', { correo: u.correo });
  while (await procesarCola()) { /* vacía la cola */ }
  const m = (await cola(u.correo)).at(-1)!;
  assert.deepEqual([m.estado, m.datos], ['enviado', null]);
  const a = armar({ asunto: 'Hola {{nombre}}', cuerpo: 'Hola {{nombre}}', boton: 'Ir' }, { nombre: '<b>x</b>\r\nBcc: a', enlace: 'https://malo.test' });
  assert.ok(!a.html.includes('<b>') && !/[\r\n]/.test(a.asunto) && !a.enlace.includes('malo'));
});

test('quien registra un correo ajeno no se queda con la cuenta', async () => {
  const correo = `${unico()}@ejemplo.test`;
  const alta = (clave: string) => pedir('POST', '/registro', { nombre: 'Rosa', apellido: 'Díaz', correo, clave });
  await alta('la clave de la víctima');
  await alta('la clave del intruso');
  assert.equal((await pedir('POST', '/confirmar', { token: await tokenDe(correo), clave: 'la clave de la víctima' })).estado, 400);
  assert.equal((await pedir('POST', '/entrar', { correo, clave: 'la clave del intruso' })).json.codigo, 'sin_verificar');
  await pedir('POST', '/olvide', { correo });
  assert.equal((await pedir('POST', '/nueva-clave', { token: await tokenDe(correo), clave: 'la clave de la víctima' })).estado, 200);
  assert.equal((await pedir('POST', '/entrar', { correo, clave: 'la clave de la víctima' })).estado, 200);
  assert.equal((await pedir('POST', '/entrar', { correo, clave: 'la clave del intruso' })).estado, 401);
});

test('agotar los intentos de entrada no impide recuperar la clave', async () => {
  const u = await usuario();
  for (let i = 0; i < 12; i++) await pedir('POST', '/entrar', { correo: u.correo, clave: 'x' });
  assert.equal((await pedir('POST', '/olvide', { correo: u.correo })).estado, 202);
});

test('cambiar la clave anula los enlaces de recuperación pendientes', async () => {
  const u = await usuario();
  await pedir('POST', '/olvide', { correo: u.correo });
  const token = await tokenDe(u.correo);
  assert.equal((await u.pedir('PUT', '/yo/clave', { actual: CLAVE, clave: 'otra clave nueva' })).estado, 200);
  assert.equal((await pedir('POST', '/nueva-clave', { token, clave: 'la del intruso' })).estado, 400);
});

test('Google fuera de Gmail no entra a una cuenta que ya existe, y los nombres no llevan enlaces', async () => {
  const u = await usuario();
  mock.method(OAuth2Client.prototype, 'verifyIdToken', async () => ({ getPayload: () => ({ sub: unico(), email: u.correo, email_verified: true }) }));
  assert.equal((await pedir('POST', '/google', { credencial: 'x' })).estado, 409);
  mock.restoreAll();
  for (const nombre of ['Entrá a https://malo.test', 'premio malo.com']) {
    assert.equal((await pedir('POST', '/registro', { nombre, apellido: 'X', correo: `${unico()}@ejemplo.test`, clave: CLAVE })).estado, 400);
  }
});

test('una cuenta de Google vive sin clave, y puede agregarse una si quiere', async () => {
  const correo = `${unico()}@gmail.com`;
  mock.method(OAuth2Client.prototype, 'verifyIdToken', async () => ({ getPayload: () => ({ sub: unico(), email: correo, email_verified: true, given_name: 'Ana' }) }));
  const { token } = (await pedir('POST', '/google', { credencial: 'x' })).json;
  mock.restoreAll();
  const u = { token };
  assert.equal((await pedir.call(u, 'GET', '/yo')).json.usuario.tieneClave, 0);
  for (const clave of ['', 'null', CLAVE]) assert.ok([400, 401].includes((await pedir('POST', '/entrar', { correo, clave })).estado));
  // Registrarse encima con una clave no se queda con la cuenta.
  await pedir('POST', '/registro', { nombre: 'Intruso', apellido: 'X', correo, clave: CLAVE });
  assert.equal((await pedir('POST', '/entrar', { correo, clave: CLAVE })).estado, 401);
  assert.equal((await pedir.call(u, 'PUT', '/yo/clave', { clave: 'mi primera clave' })).estado, 200);
  assert.equal((await pedir('POST', '/entrar', { correo, clave: 'mi primera clave' })).estado, 200);
  // Una vez que tiene clave, para cambiarla hay que saberla.
  assert.equal((await pedir.call(u, 'PUT', '/yo/clave', { clave: 'otra más larga' })).estado, 400);
});
