import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import './ayuda.ts';
import { claveApp } from '../src/clave-app.ts';
import { enviarPorBrevo } from '../src/correo.ts';

test('Brevo: manda el mensaje con su clave y avisa si lo rechazan', async () => {
  let pedido: any;
  let estado = 201;
  const f = mock.method(globalThis, 'fetch', async (url: string, o: any) => { pedido = { url, ...o }; return new Response('{"message":"no"}', { status: estado }); });
  const a = { asunto: 'Hola', texto: 'Texto', html: '<p>Texto</p>' };
  await enviarPorBrevo('clave-de-prueba', 'alguien@ejemplo.test', a);
  assert.equal(pedido.url, 'https://api.brevo.com/v3/smtp/email');
  assert.equal(pedido.headers['api-key'], 'clave-de-prueba');
  const cuerpo = JSON.parse(pedido.body);
  assert.deepEqual(cuerpo.to, [{ email: 'alguien@ejemplo.test' }]);
  assert.match(cuerpo.sender.email, /^[^<>\s]+@[^<>\s]+$/);
  estado = 401;
  await assert.rejects(enviarPorBrevo('mala', 'alguien@ejemplo.test', a), /401/);
  f.mock.restore();
});

test('la clave de la app se deriva solo si no hay una propia, y no revela la de administración', () => {
  const { DB_CLAVE, DB_ADMIN_CLAVE } = process.env;
  try {
    process.env.DB_ADMIN_CLAVE = 'administracion';
    process.env.DB_CLAVE = 'propia';
    assert.equal(claveApp(), 'propia');
    delete process.env.DB_CLAVE;
    assert.match(claveApp()!, /^[0-9a-f]{64}$/);
    assert.equal(claveApp(), claveApp());
    delete process.env.DB_ADMIN_CLAVE;
    assert.equal(claveApp(), undefined);
  } finally { Object.assign(process.env, { DB_CLAVE, DB_ADMIN_CLAVE }); }
});
