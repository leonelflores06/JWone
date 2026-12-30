import assert from 'node:assert/strict';
import { test } from 'node:test';
import { archivo, bd, congregacion, PNG, semana, semanas, sumar, usuario } from './ayuda.ts';

const diaSemana = (f: string) => new Date(`${f}T00:00:00Z`).getUTCDay();

test('una congregación nueva nace con martes y sábados, puestos y grupos', async () => {
  const g = await congregacion();
  const s = await semanas(g);
  assert.equal(s.length, 12);
  for (const x of s) assert.deepEqual(x.reuniones.split(',').map((r: string) => diaSemana(r.split('|')[0]!)), [2, 6]);
  assert.deepEqual(s.slice(0, 4).map((x) => x.limpieza), ['Grupo 1', 'Grupo 2', 'Grupo 3', 'Grupo 1']);
  const cfg = (await g.admin.pedir('GET', `${g.c}/configuracion`)).json;
  const sonido = cfg.puestos.filter((p: any) => p.area_id === 1).reduce((n: number, p: any) => n + p.cupo, 0);
  assert.equal(sonido, 5);
  assert.equal(cfg.grupos_limpieza.length, 3);
});

test('se pueden elegir otros días al crearla y cambiarlos después', async () => {
  const g = await congregacion({ entre_semana: { dia_semana: 2, hora: '19:15' }, fin_de_semana: { dia_semana: 7, hora: '10:00' } });
  let s = await semanas(g);
  assert.equal(diaSemana(s[3].reuniones.split(',')[1].split('|')[0]), 0);
  await g.admin.pedir('PUT', `${g.c}/dias/entre_semana`, { dia_semana: 4, hora: '20:00' });
  s = await semanas(g);
  assert.equal(diaSemana(s[3].reuniones.split(',')[0].split('|')[0]), 4);
});

test('asamblea: cancela las reuniones, saltea la limpieza y se puede deshacer', async () => {
  const g = await congregacion();
  const s = await semanas(g);
  await g.admin.pedir('PUT', `${g.c}/semanas/${s[1].id}`, { tipo: 'asamblea', nota: 'Asamblea regional' });
  let d = await semanas(g);
  assert.match(d[1].reuniones, /cancelada.*cancelada/);
  assert.deepEqual(d.slice(0, 4).map((x) => x.limpieza), ['Grupo 1', null, 'Grupo 2', 'Grupo 3']);
  await bd.pool.query('CALL sp_generar_todas()');
  assert.match((await semanas(g))[1].reuniones, /cancelada.*cancelada/, 'el evento no la reactiva');
  await g.admin.pedir('PUT', `${g.c}/semanas/${s[1].id}`, { tipo: 'normal' });
  d = await semanas(g);
  assert.match(d[1].reuniones, /programada.*programada/);
  assert.deepEqual(d.slice(0, 3).map((x) => x.limpieza), ['Grupo 1', 'Grupo 2', 'Grupo 3']);
});

test('invitaciones: un uso, por correo, revocadas y rol inicial', async () => {
  const g = await congregacion();
  const [a, b] = [await usuario(), await usuario()];
  const { codigo } = (await g.admin.pedir('POST', `${g.c}/invitaciones`, {})).json;
  assert.equal((await a.pedir('GET', `/invitaciones/${codigo}`)).estado, 200);
  const juntos = await Promise.all([a, b].map((u) => u.pedir('POST', '/unirse', { codigo: codigo.toLowerCase() })));
  assert.deepEqual(juntos.map((r) => r.estado).sort(), [200, 409], 'dos a la vez con un solo uso: entra uno');
  const adentro = juntos[0]!.estado === 200 ? a : b, afuera = adentro === a ? b : a;
  assert.equal((await adentro.pedir('GET', '/yo')).json.congregaciones[0].rol, 'hermano');

  const soloA = (await g.admin.pedir('POST', `${g.c}/invitaciones`, { correo: 'otra@ejemplo.test' })).json.codigo;
  assert.equal((await afuera.pedir('POST', '/unirse', { codigo: soloA })).estado, 409);
  const rev = (await g.admin.pedir('POST', `${g.c}/invitaciones`, { usos: 50 })).json.codigo;
  const lista = (await g.admin.pedir('GET', `${g.c}/invitaciones`)).json;
  await g.admin.pedir('DELETE', `${g.c}/invitaciones/${lista.find((i: any) => i.codigo === rev).id}`);
  assert.equal((await afuera.pedir('POST', '/unirse', { codigo: rev })).estado, 409);
});

test('cada rol puede solo lo suyo', async () => {
  const g = await congregacion();
  const [anciano, siervo, hermano] = [await sumar(g, 'anciano'), await sumar(g, 'siervo'), await sumar(g)];
  const s = await semana(g.admin, g.c, (await semanas(g))[1].fecha_inicio);
  const r = s.reuniones[0];
  const puesto = (area: number) => r.puestos.find((p: any) => p.area_id === area).id;
  const asignar = (u: any, area: number) => u.pedir('PUT', `${g.c}/reuniones/${r.id}/puestos/${puesto(area)}`, { personas: [hermano.personaId] }).then((x: any) => x.estado);
  assert.deepEqual([await asignar(hermano, 1), await asignar(siervo, 1), await asignar(siervo, 2), await asignar(anciano, 2)], [403, 200, 403, 200]);
  assert.equal((await hermano.pedir('PUT', `${g.c}/semanas/${s.id}`, { tipo: 'asamblea' })).estado, 403);
  assert.equal((await hermano.pedir('GET', `${g.c}/informes?mes=2026-01`)).estado, 403);
  assert.equal((await hermano.pedir('GET', `${g.c}/auditoria`)).estado, 403);
  for (const ruta of ['roles', 'auditoria']) assert.equal((await anciano.pedir('GET', `${g.c}/${ruta}`)).estado, 403);
  assert.equal((await anciano.pedir('PUT', `${g.c}/miembros/${anciano.miembroId}/rol`, { rol: 'admin' })).estado, 403);
  assert.equal((await anciano.pedir('POST', `${g.c}/puestos`, { area_id: 1, nombre: 'X', tipo_reunion: 'ambas', cupo: 1, orden: 1 })).estado, 403);
  const vista = (await hermano.pedir('GET', `${g.c}/personas`)).json;
  assert.ok(vista.every((p: any) => !('correo' in p) && !('telefono' in p)), 'un hermano no ve datos de contacto');

  await g.admin.pedir('PUT', `${g.c}/miembros/${hermano.miembroId}/rol`, { rol: 'auxiliar', permisos: ['asignaciones.reunion'] });
  assert.equal(await asignar(hermano, 2), 200, 'permiso excepcional');
  assert.equal((await g.admin.pedir('PUT', `${g.c}/miembros/${hermano.miembroId}/rol`, { rol: 'auxiliar', permisos: ['roles.asignar'] })).estado, 400);
});

test('administrador: no puede quedar vacante y un anciano no lo da de baja', async () => {
  const g = await congregacion();
  const anciano = await sumar(g, 'anciano');
  const adminId = (await g.admin.pedir('GET', '/yo')).json.congregaciones[0].miembroId;
  assert.equal((await g.admin.pedir('PUT', `${g.c}/miembros/${adminId}/rol`, { rol: 'hermano' })).estado, 409);
  assert.equal((await g.admin.pedir('DELETE', `${g.c}/miembros/${adminId}`)).estado, 409);
  await g.admin.pedir('PUT', `${g.c}/miembros/${anciano.miembroId}/rol`, { rol: 'admin' });
  const otro = await sumar(g, 'anciano');
  assert.equal((await otro.pedir('DELETE', `${g.c}/miembros/${adminId}`)).estado, 403);
});

test('una congregación no ve ni toca datos de otra', async () => {
  const [a, b] = [await congregacion(), await congregacion()];
  const sB = await semana(b.admin, b.c, (await semanas(b))[0].fecha_inicio);
  const sA = await semana(a.admin, a.c, (await semanas(a))[0].fecha_inicio);
  const personaB = (await b.admin.pedir('GET', `${b.c}/personas`)).json[0].id;
  const rA = sA.reuniones[0], rB = sB.reuniones[0];
  const mapa = (await b.admin.pedir('PUT', `${b.c}/mapa`, archivo(PNG, 'mapa.png'))).json.id;
  const casos: [string, string, any?][] = [
    ['GET', `${b.c}/semanas`], ['GET', `${b.c}/personas`], ['GET', `${a.c}/archivos/${mapa}`],
    ['PUT', `${a.c}/semanas/${sB.id}/limpieza`, { grupo_id: null }],
    ['PUT', `${a.c}/reuniones/${rB.id}`, { tema: 'x' }],
    ['PUT', `${a.c}/reuniones/${rA.id}/puestos/${rB.puestos[0].id}`, { personas: [] }],
    ['PUT', `${a.c}/reuniones/${rA.id}/puestos/${rA.puestos[0].id}`, { personas: [personaB] }],
    ['PUT', `${a.c}/personas/${personaB}`, { nombre: 'X' }],
    ['PUT', `${a.c}/informes/personas/${personaB}`, { mes: sA.fecha_inicio.slice(0, 7), tipo: 'publicador', participo: true }],
    ['GET', `${a.c}/reuniones/${rB.id}/materiales`],
  ];
  for (const [m, r, c] of casos) assert.equal((await a.admin.pedir(m, r, c)).estado, 404, `${m} ${r}`);
  assert.equal((await a.admin.pedir('PUT', `${a.c}/semanas/${sB.id}`, { tipo: 'asamblea' })).estado, 409);
});

test('todo cambio queda en la auditoría y nadie la puede alterar', async () => {
  const g = await congregacion();
  const s = await semanas(g);
  await g.admin.pedir('PUT', `${g.c}/semanas/${s[0].id}`, { tipo: 'visita', nota: 'Superintendente' });
  const a = (await g.admin.pedir('GET', `${g.c}/auditoria?tabla=semanas`)).json[0];
  assert.deepEqual([a.accion, a.antes.tipo, a.despues.tipo, a.usuario, a.origen], ['cambio', 'normal', 'visita', 'Admin Principal', 'app']);
  await assert.rejects(bd.pool.query('UPDATE auditoria SET accion = ? WHERE id = ?', ['baja', a.id]), /no se modifica/);
  await assert.rejects(bd.pool.query('DELETE FROM auditoria WHERE id = ?', [a.id]), /no se modifica/);
});

test('mapa: sube, se descarga idéntico y rechaza lo que no es imagen', async () => {
  const g = await congregacion();
  const { id } = (await g.admin.pedir('PUT', `${g.c}/mapa`, archivo(PNG, '../../mapa.png'))).json;
  const d = await g.admin.pedir('GET', `${g.c}/archivos/${id}`);
  assert.ok(d.b.equals(PNG));
  assert.equal(d.h.get('content-type'), 'image/png');
  assert.equal((await g.admin.pedir('PUT', `${g.c}/mapa`, archivo(Buffer.from('<svg onload=alert(1)></svg>'), 'mapa.png'))).estado, 400);
});

test('vincular: lo asignado a un nombre suelto pasa al hermano con cuenta', async () => {
  const g = await congregacion();
  const h = await sumar(g, 'hermano', [], 'Darío', 'Quiroga');
  const suelto = (await g.admin.pedir('POST', `${g.c}/personas`, { nombre: 'Quiroga Dario', tipo_publicador: 'precursor_regular' })).json.id;
  const s = await semana(g.admin, g.c, (await semanas(g))[1].fecha_inicio);
  await g.admin.pedir('PUT', `${g.c}/reuniones/${s.reuniones[0].id}/puestos/${s.reuniones[0].puestos[0].id}`, { personas: [suelto] });
  assert.equal((await h.pedir('GET', `${g.c}/mis-asignaciones`)).json.reuniones.length, 0);
  assert.equal((await g.admin.pedir('POST', `${g.c}/personas/vincular`, { sin_cuenta: suelto, con_cuenta: h.personaId })).estado, 200);
  assert.equal((await h.pedir('GET', `${g.c}/mis-asignaciones`)).json.reuniones.length, 1);
  const p = (await g.admin.pedir('GET', `${g.c}/personas`)).json;
  assert.ok(!p.some((x: any) => x.id === suelto) && p.find((x: any) => x.id === h.personaId).tipo_publicador === 'precursor_regular');
});

test('después de una baja no se vuelve con un código general ni con uno propio', async () => {
  const g = await congregacion();
  const ex = await sumar(g, 'anciano');
  const general = (await g.admin.pedir('POST', `${g.c}/invitaciones`, { usos: 50 })).json.codigo;
  const propio = (await ex.pedir('POST', `${g.c}/invitaciones`, { correo: ex.correo })).json.codigo;
  assert.equal((await g.admin.pedir('DELETE', `${g.c}/miembros/${ex.miembroId}`)).estado, 200);
  for (const codigo of [general, propio]) assert.equal((await ex.pedir('POST', '/unirse', { codigo })).estado, 409);
  const vuelta = (await g.admin.pedir('POST', `${g.c}/invitaciones`, { correo: ex.correo })).json.codigo;
  assert.equal((await ex.pedir('POST', '/unirse', { codigo: vuelta })).estado, 200);
  assert.equal((await ex.pedir('GET', '/yo')).json.congregaciones[0].rol, 'hermano');
});

test('un archivo retirado deja de poder bajarse', async () => {
  const g = await congregacion();
  const h = await sumar(g);
  const subir = async () => (await g.admin.pedir('PUT', `${g.c}/mapa`, archivo(PNG, 'mapa.png'))).json.id;
  const viejo = await subir(), nuevo = await subir();
  assert.deepEqual([(await h.pedir('GET', `${g.c}/archivos/${viejo}`)).estado, (await h.pedir('GET', `${g.c}/archivos/${nuevo}`)).estado], [404, 200]);
  await g.admin.pedir('POST', `${g.c}/anuncios`, archivo(PNG, 'carta.png', { tipo: 'carta', titulo: 'Carta' }));
  const a = (await h.pedir('GET', `${g.c}/anuncios`)).json[0];
  assert.equal((await h.pedir('GET', `${g.c}/archivos/${a.archivo_id}`)).estado, 200);
  await g.admin.pedir('DELETE', `${g.c}/anuncios/${a.id}`);
  assert.equal((await h.pedir('GET', `${g.c}/archivos/${a.archivo_id}`)).estado, 404);
});

test('cada congregación tiene un límite de espacio', async () => {
  const g = await congregacion();
  await bd.escribir({}, (c) => bd.ejecutar(c, "INSERT INTO archivos (congregacion_id, uso, nombre, mime, tamano, sha256, subido_por) VALUES (?, 'anuncio', 'x', 'image/png', 2147483648, REPEAT('0', 64), ?)", [g.id, g.admin.id]));
  assert.equal((await g.admin.pedir('PUT', `${g.c}/mapa`, archivo(PNG, 'mapa.png'))).estado, 409);
});
