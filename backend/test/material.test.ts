import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { request as pedirHttp } from 'node:http';
import { test } from 'node:test';

process.env.AWS_S3_BUCKET_NAME = 'prueba';
process.env.AWS_ENDPOINT_URL = 'https://deposito.test';
process.env.AWS_DEFAULT_REGION = 'auto';
process.env.AWS_ACCESS_KEY_ID = 'id-prueba';
process.env.AWS_SECRET_ACCESS_KEY = 'clave-prueba';

// La nube de mentira: guarda en memoria lo que se sube.
const nube = new Map<string, Buffer>();
let caida = false;
const red = globalThis.fetch;
globalThis.fetch = async (u: any, o: any) => {
  const url = new URL(String(u));
  if (url.host !== 'prueba.deposito.test') return red(u, o);
  if (caida) return new Response('<Error/>', { status: 503 });
  assert.match(url.searchParams.get('X-Amz-Signature') ?? '', /^[0-9a-f]{64}$/);
  if (o.method === 'PUT') nube.set(url.pathname, Buffer.from(await (o.body as Blob).arrayBuffer())); else nube.delete(url.pathname);
  return new Response(null, { status: 200 });
};

const { archivo, bd, congregacion, semana, semanas, sumar } = await import('./ayuda.ts');
const { firmar } = await import('../src/deposito.ts');

async function preparar() {
  const g = await congregacion();
  const s = await semana(g.admin, g.c, (await semanas(g))[1].fecha_inicio), [r1, r2] = s.reuniones;
  const asignar = (r: any, puesto: string, personas: number[]) => g.admin.pedir('PUT', `${g.c}/reuniones/${r.id}/puestos/${r.puestos.find((p: any) => p.nombre === puesto).id}`, { personas });
  return { g, r1, r2, asignar, lista: `${g.c}/reuniones/${r1.id}/materiales` };
}
/** La descarga es una redirección: se mira sin seguirla. */
async function bajar(u: any, ruta: string) {
  const antes = globalThis.fetch;
  globalThis.fetch = (x: any, o: any) => antes(x, { ...o, redirect: 'manual' });
  try { return await u.pedir('GET', ruta); } finally { globalThis.fetch = antes; }
}

test('la firma coincide con el ejemplo publicado por AWS', () => {
  const d = { nombre: 'examplebucket', servidor: 'https://s3.amazonaws.com', region: 'us-east-1', id: 'AKIAIOSFODNN7EXAMPLE', clave: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' };
  const u = new URL(firmar(d, 'GET', 'test.txt', 86400, {}, new Date('2013-05-24T00:00:00Z')));
  assert.equal(u.host, 'examplebucket.s3.amazonaws.com');
  assert.equal(u.searchParams.get('X-Amz-Signature'), 'aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404');
});

test('material: lo sube un anciano, de cualquier tipo, y lo baja solo el hermano de sonido de esa reunión', async () => {
  const { g, r1, r2, asignar, lista } = await preparar();
  const [anciano, siervo, sonidista, micro, otro] = [await sumar(g, 'anciano'), await sumar(g, 'siervo'), await sumar(g), await sumar(g), await sumar(g)];
  await asignar(r1, 'Consola', [sonidista.personaId]);
  await asignar(r1, 'Microfonistas', [micro.personaId]);

  const datos = randomBytes(700_000);
  for (const u of [siervo, sonidista, otro]) assert.equal((await u.pedir('POST', lista, archivo(datos, 'x.bin'))).estado, 403);
  assert.equal((await anciano.pedir('POST', lista, archivo(datos, 'canción «ñ».jwpub'))).estado, 201);
  assert.equal((await g.admin.pedir('POST', lista, archivo(Buffer.from('<script>1</script>'), 'pagina.html', { titulo: 'Notas' }))).estado, 201);

  const l = (await sonidista.pedir('GET', lista)).json;
  assert.deepEqual(l.map((m: any) => [m.titulo, m.archivo]), [['canción «ñ».jwpub', 'canción «ñ».jwpub'], ['Notas', 'pagina.html']]);
  const ruta = `${g.c}/archivos/${l[0].archivo_id}`;
  for (const u of [sonidista, anciano, g.admin]) {
    const b = await bajar(u, ruta), a = new URL(b.h.get('location')!);
    assert.equal(b.estado, 302);
    assert.equal(b.h.get('cache-control'), 'no-store');
    assert.equal(a.searchParams.get('X-Amz-Expires'), '60');
    assert.match(a.searchParams.get('response-content-disposition')!, /^attachment;/);
    assert.equal(a.searchParams.get('response-content-type'), 'application/octet-stream');
    assert.ok(nube.get(a.pathname)?.equals(datos), 'lo guardado es idéntico a lo subido');
  }
  for (const u of [siervo, micro, otro]) {
    assert.equal((await u.pedir('GET', lista)).estado, 403);
    assert.equal((await bajar(u, ruta)).estado, 404);
  }
  assert.equal((await sonidista.pedir('GET', `${g.c}/reuniones/${r2.id}/materiales`)).estado, 403, 'otra reunión no');
  const mias = async (u: any) => (await u.pedir('GET', `${g.c}/mis-asignaciones`)).json.reuniones[0].materiales;
  assert.equal(await mias(sonidista), 2);
  assert.equal(await mias(micro), null);

  await asignar(r1, 'Consola', [otro.personaId]);
  assert.equal((await bajar(sonidista, ruta)).estado, 404, 'al cambiar la asignación pierde el acceso');
  assert.equal((await bajar(otro, ruta)).estado, 302);

  const ajena = await congregacion();
  assert.equal((await ajena.admin.pedir('GET', ruta)).estado, 404);
  assert.equal((await ajena.admin.pedir('DELETE', `${ajena.c}/materiales/${l[0].id}`)).estado, 404);
});

test('material: el administrador puede darle el permiso de cargar a un siervo como excepción', async () => {
  const { g, lista } = await preparar();
  const siervo = await sumar(g, 'siervo', ['materiales.gestionar']);
  assert.equal((await siervo.pedir('POST', lista, archivo(Buffer.from('hola'), 'a.txt'))).estado, 201);
  assert.ok((await siervo.pedir('GET', '/yo')).json.congregaciones[0].permisos.includes('materiales.gestionar'));
  assert.ok(!(await (await sumar(g, 'siervo')).pedir('GET', '/yo')).json.congregaciones[0].permisos.includes('materiales.gestionar'));
});

test('material: al quitarlo se borra de la nube sin tocar el de otra reunión, aunque sea el mismo archivo', async () => {
  const { g, r2, lista } = await preparar();
  const datos = randomBytes(5000), otra = `${g.c}/reuniones/${r2.id}/materiales`, antes = nube.size;
  await g.admin.pedir('POST', lista, archivo(datos, 'a.mp4'));
  await g.admin.pedir('POST', otra, archivo(datos, 'a.mp4'));
  assert.equal(nube.size, antes + 2);
  const [a, b] = [(await g.admin.pedir('GET', lista)).json[0], (await g.admin.pedir('GET', otra)).json[0]];
  assert.equal((await g.admin.pedir('DELETE', `${g.c}/materiales/${a.id}`)).estado, 200);
  assert.equal((await bajar(g.admin, `${g.c}/archivos/${a.archivo_id}`)).estado, 404);
  assert.ok(nube.has(new URL((await bajar(g.admin, `${g.c}/archivos/${b.archivo_id}`)).h.get('location')!).pathname));
  assert.equal(nube.size, antes + 1);
  assert.equal((await g.admin.pedir('DELETE', `${g.c}/materiales/${a.id}`)).estado, 404);
});

test('material: dos subidas a la vez no se pasan del límite, y la que sobra no queda en la nube', async () => {
  const { g, lista } = await preparar(), antes = nube.size;
  const { config } = await import('../src/config.ts'), limite = config.cuotaArchivos;
  config.cuotaArchivos = 1500;
  try {
    const r = await Promise.all([1, 2, 3].map(() => g.admin.pedir('POST', lista, archivo(randomBytes(1000), 'a.bin'))));
    assert.deepEqual(r.map((x) => x.estado).sort(), [201, 409, 409]);
  } finally { config.cuotaArchivos = limite; }
  assert.equal(nube.size, antes + 1);
});

test('material: si cortan la conexión, el lugar para subir se libera', async () => {
  const { g, lista } = await preparar();
  const url = `${(await import('./ayuda.ts')).direccion()}${lista}`;
  await Promise.all(Array.from({ length: 8 }, (_, i) => new Promise<void>((ok) => {
    const p = pedirHttp(url, { method: 'POST', headers: { 'x-jw': '1', authorization: `Bearer ${g.admin.token}`, 'content-type': 'multipart/form-data; boundary=x', 'content-length': '900000' } });
    p.on('error', () => ok()); p.on('close', () => ok());
    p.write('--x\r\ncontent-disposition: form-data; name="archivo"; filename="a"\r\n\r\nhola');
    setTimeout(() => p.destroy(), i * 6);
  })));
  await new Promise((r) => setTimeout(r, 300));
  assert.equal((await g.admin.pedir('POST', lista, archivo(Buffer.from('hola'), 'a.txt'))).estado, 201);
});

test('material: si la nube falla no queda nada anotado; anotación sola y archivo vacío', async () => {
  const { g, lista } = await preparar();
  caida = true;
  assert.equal((await g.admin.pedir('POST', lista, archivo(randomBytes(100), 'a.zip'))).estado, 502);
  caida = false;
  assert.deepEqual((await g.admin.pedir('GET', lista)).json, []);
  assert.equal((await g.admin.pedir('POST', lista, archivo(Buffer.alloc(0), 'a.zip'))).estado, 400);
  assert.equal((await g.admin.pedir('POST', lista, {})).estado, 400);
  assert.equal((await g.admin.pedir('POST', lista, { nota: 'Llegar 20 minutos antes' })).estado, 201);
  assert.equal((await g.admin.pedir('GET', lista)).json[0].titulo, 'Anotación');
});

test('trazabilidad: cada subida, descarga, borrado y fallo queda anotado, y no se puede tocar', async () => {
  const { g, r1, asignar, lista } = await preparar();
  const [sonidista, anciano] = [await sumar(g), await sumar(g, 'anciano')];
  await asignar(r1, 'Consola', [sonidista.personaId]);
  caida = true;
  await anciano.pedir('POST', lista, archivo(randomBytes(50), 'uno.zip'));
  caida = false;
  await anciano.pedir('POST', lista, archivo(randomBytes(80), 'dos.zip'));
  const m = (await sonidista.pedir('GET', lista)).json[0];
  await bajar(sonidista, `${g.c}/archivos/${m.archivo_id}`);
  await g.admin.pedir('DELETE', `${g.c}/materiales/${m.id}`);
  const t = (await g.admin.pedir('GET', `${g.c}/archivos-movimientos`)).json;
  assert.deepEqual(t.map((x: any) => [x.movimiento, x.nombre, x.tamano]).reverse(), [
    ['subida_iniciada', 'uno.zip', 50], ['subida_fallida', 'uno.zip', 50], ['subida_iniciada', 'dos.zip', 80], ['subida', 'dos.zip', 80], ['descarga', 'dos.zip', 80], ['borrado', 'dos.zip', 80]]);
  assert.equal(t[1].usuario, 'Hugo Hermano');
  assert.equal(t[0].usuario, 'Admin Principal');
  for (const u of [sonidista, anciano]) assert.equal((await u.pedir('GET', `${g.c}/archivos-movimientos`)).estado, 403);
  await assert.rejects(bd.pool.query('UPDATE archivos_movimientos SET nombre = ? WHERE id = ?', ['x', t[0].id]), /no se modifica/);
  await assert.rejects(bd.pool.query('DELETE FROM archivos_movimientos WHERE id = ?', [t[0].id]), /no se borra/);
});

test('material: lo que ya estaba guardado en la base se sigue bajando', async () => {
  const { g, r1, lista } = await preparar();
  const datos = randomBytes(300_000);
  await bd.escribir({ usuario: g.admin.id, congregacion: g.id }, async (c) => {
    const a = await bd.ejecutar(c, "INSERT INTO archivos (congregacion_id, uso, nombre, mime, tamano, sha256, subido_por) VALUES (?, 'material', 'viejo.png', 'image/png', ?, ?, ?)", [g.id, datos.length, 'a'.repeat(64), g.admin.id]);
    for (let i = 0; i * 262144 < datos.length; i++) await c.execute('INSERT INTO archivos_partes (archivo_id, numero, datos) VALUES (?, ?, ?)', [a.insertId, i, datos.subarray(i * 262144, (i + 1) * 262144)]);
    await bd.ejecutar(c, 'INSERT INTO reunion_materiales (reunion_id, titulo, archivo_id, creado_por) VALUES (?, ?, ?, ?)', [r1.id, 'Viejo', a.insertId, g.admin.id]);
  });
  const b = await bajar(g.admin, `${g.c}/archivos/${(await g.admin.pedir('GET', lista)).json[0].archivo_id}`);
  assert.equal(b.estado, 200);
  assert.ok(b.b.equals(datos));
  assert.match(b.h.get('content-disposition')!, /^attachment/);
});
