import assert from 'node:assert/strict';
import { test } from 'node:test';
import { archivo, bd, congregacion, PNG, semana, semanas, sumar } from './ayuda.ts';
import { claveNombre, crear, leerFecha } from '../src/excel.ts';

const dm = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}`;
const mesAnterior = async (cong: number) => (await bd.una("SELECT DATE_FORMAT(fn_hoy(?) - INTERVAL 1 MONTH, '%Y-%m') AS m", [cong]))!.m;

test('fechas y nombres como los escribe la gente', () => {
  assert.equal(leerFecha('01/12', '2026-12-26'), '2026-12-01');
  assert.equal(leerFecha('05/01', '2026-12-26'), '2027-01-05');
  assert.equal(leerFecha('13-10', '2026-12-26'), '2026-10-13');
  assert.equal(leerFecha('18/10/2026', '2026-12-26'), '2026-10-18');
  assert.equal(leerFecha('31/02', '2026-12-26'), null);
  assert.equal(claveNombre('CASTILLO  Darío'), claveNombre('Dario Castillo'));
});

test('Excel en grilla: varios nombres por celda, título arriba, limpieza con grupo', async () => {
  const g = await congregacion({ fin_de_semana: { dia_semana: 7, hora: '10:00' } });
  await sumar(g, 'hermano', [], 'Bruno', 'Peralta');
  const s = await semanas(g);
  const [martes, domingo] = s[1].reuniones.split(',').map((x: string) => x.split('|')[0]);
  const t = (v: string) => ({ value: v, type: String });
  const excel = await crear([
    { sheet: 'Varias', data: [
      ['ASIGNACIONES VARIAS'].map(t),
      ['FECHA', 'DÍA', 'ACOMODADORES', 'MICROFONISTAS', 'SONIDO', 'PLATAFORMA'].map(t),
      [dm(martes), 'MARTES', 'Tomás Rivero\nPERALTA Bruno', 'Iván Sosa\nLuis Mena', 'Bruno Peralte\nTomas Rivero', 'Iván Sosa'].map(t),
      ['99/99', 'X', 'Alguien Más', '', '', ''].map(t),
    ] },
    { sheet: 'Finde', data: [
      ['PROGRAMA DE REUNION DE FIN DE SEMANA'].map(t), ['FECHA', 'PRESIDENTE', 'LECTOR'].map(t),
      [{ value: new Date(`${domingo}T00:00:00Z`), type: Date, format: 'dd/mm/yyyy' }, t('LUIS MENA'), t('Iván Sosa')],
    ] },
    { sheet: 'Limpieza', data: [['FECHA', 'GRUPO', 'RESPONSABLE'].map(t), [dm(martes), 'GRUPO 3', 'Luis Mena'].map(t)] },
  ]);
  const r = await g.admin.pedir('POST', `${g.c}/importaciones/asignaciones`, archivo(excel, 'diciembre.xlsx'));
  assert.equal(r.estado, 201, JSON.stringify(r.json));
  const previa = (await g.admin.pedir('GET', `${g.c}/importaciones/${r.json.id}`)).json;
  const de = (n: string) => previa.filas.find((f: any) => f.texto_persona === n);
  assert.equal(de('PERALTA Bruno').estado, 'lista');
  assert.deepEqual([de('Bruno Peralte').estado, de('Bruno Peralte').persona], ['revisar', 'Bruno Peralta']);
  assert.equal(de('Alguien Más').estado, 'error');
  assert.equal((await semana(g.admin, g.c, martes)).reuniones[0].puestos.every((p: any) => !p.personas.length), true, 'la vista previa no asigna nada');

  assert.equal((await g.admin.pedir('POST', `${g.c}/importaciones/${r.json.id}/aplicar`)).estado, 200);
  assert.equal((await g.admin.pedir('POST', `${g.c}/importaciones/${r.json.id}/aplicar`)).estado, 409);
  const sem = await semana(g.admin, g.c, martes);
  const quien = (i: number, puesto: string) => sem.reuniones[i].puestos.find((p: any) => p.nombre === puesto).personas.map((p: any) => p.nombre);
  assert.deepEqual(quien(0, 'Acomodadores'), ['Tomás Rivero', 'Bruno Peralta']);
  assert.deepEqual(quien(0, 'Sonido'), ['Bruno Peralta', 'Tomás Rivero']);
  assert.deepEqual(quien(0, 'Responsable de limpieza'), ['Luis Mena']);
  assert.deepEqual([quien(1, 'Presidente'), quien(1, 'Lector de La Atalaya')], [['Luis Mena'], ['Iván Sosa']]);
  assert.equal(sem.limpieza_grupo, 'Grupo 3');
  const nombres = (await g.admin.pedir('GET', `${g.c}/personas`)).json.map((p: any) => p.nombre);
  assert.equal(nombres.filter((n: string) => claveNombre(n) === 'rivero tomas').length, 1, 'el mismo hermano se crea una sola vez');
});

test('Excel de grupos de predicación y lista; la plantilla se puede volver a subir', async () => {
  const g = await congregacion();
  const t = (v: string) => ({ value: v, type: String });
  const excel = await crear([{ sheet: 'G', data: [['GRUPO 1', 'GRUPO 2'].map(t), ['Sosa Diego', 'Arias Eva'].map(t), ['Luna Sol', ''].map(t), [{ value: 2, type: Number }, { value: 1, type: Number }]] }]);
  const r = await g.admin.pedir('POST', `${g.c}/importaciones/personas`, archivo(excel, 'grupos.xlsx'));
  await g.admin.pedir('POST', `${g.c}/importaciones/${r.json.id}/aplicar`);
  const p = (await g.admin.pedir('GET', `${g.c}/personas`)).json;
  assert.equal(p.length, 4);
  assert.equal(new Set(p.filter((x: any) => x.grupo_predicacion_id).map((x: any) => x.grupo_predicacion_id)).size, 2);

  const s = await semanas(g);
  const martes = s[1].reuniones.split('|')[0];
  const lista = await crear([{ sheet: 'L', data: [['Fecha', 'Puesto', 'Nombre', 'Tema'].map(t), [martes.split('-').reverse().join('/'), 'Seamos mejores maestros 1', 'Luna Sol / Arias Eva', 'Empecemos conversaciones'].map(t)] }]);
  const l = await g.admin.pedir('POST', `${g.c}/importaciones/asignaciones`, archivo(lista, 'l.xlsx'));
  await g.admin.pedir('POST', `${g.c}/importaciones/${l.json.id}/aplicar`);
  const parte = (await semana(g.admin, g.c, martes)).reuniones[0].puestos.find((x: any) => x.nombre === 'Seamos mejores maestros 1');
  assert.deepEqual([parte.titulo, parte.personas.length], ['Empecemos conversaciones', 2]);

  const plantilla = await g.admin.pedir('GET', `${g.c}/plantilla-asignaciones`);
  assert.equal((await g.admin.pedir('POST', `${g.c}/importaciones/asignaciones`, archivo(plantilla.b, 'p.xlsx'))).estado, 400, 'vacía: avisa que no hay asignaciones');
  assert.equal((await g.admin.pedir('POST', `${g.c}/importaciones/asignaciones`, archivo(PNG, 'p.xlsx'))).estado, 400);
});

test('material de sonido: lo ven los asignados de esa reunión y nadie más', async () => {
  const g = await congregacion();
  const [sonidista, otro] = [await sumar(g), await sumar(g)];
  const s = await semana(g.admin, g.c, (await semanas(g))[1].fecha_inicio);
  const [r1, r2] = s.reuniones;
  await g.admin.pedir('PUT', `${g.c}/reuniones/${r1.id}/puestos/${r1.puestos.find((p: any) => p.nombre === 'Sonido').id}`, { personas: [sonidista.personaId] });
  assert.equal((await g.admin.pedir('POST', `${g.c}/reuniones/${r1.id}/materiales`, archivo(PNG, 'lámina.png', { titulo: 'Lámina 1' }))).estado, 201);
  const m = (await sonidista.pedir('GET', `${g.c}/reuniones/${r1.id}/materiales`)).json[0];
  assert.equal(m.archivo, 'lámina.png');
  assert.equal((await sonidista.pedir('GET', `${g.c}/archivos/${m.archivo_id}`)).estado, 200);
  assert.equal((await sonidista.pedir('GET', `${g.c}/reuniones/${r2.id}/materiales`)).estado, 403);
  assert.equal((await otro.pedir('GET', `${g.c}/archivos/${m.archivo_id}`)).estado, 404);
  assert.equal((await otro.pedir('GET', `${g.c}/reuniones/${r1.id}/materiales`)).estado, 403);
});

test('informes: publicador y precursor, agrupados, pasados y con corrección', async () => {
  const g = await congregacion();
  const [anciano, h, p] = [await sumar(g, 'anciano'), await sumar(g), await sumar(g)];
  const mes = await mesAnterior(g.id);
  assert.equal((await h.pedir('PUT', `${g.c}/informes/mios`, { mes, tipo: 'publicador', participo: true, cursos_biblicos: 2, horas: 9 })).estado, 200);
  assert.equal((await p.pedir('PUT', `${g.c}/informes/mios`, { mes, tipo: 'precursor_regular', participo: true })).estado, 400, 'precursor necesita horas');
  assert.equal((await p.pedir('PUT', `${g.c}/informes/mios`, { mes, tipo: 'precursor_regular', participo: true, horas: 51 })).estado, 200);
  assert.equal((await p.pedir('PUT', `${g.c}/informes/mios`, { mes: '2090-01', tipo: 'publicador', participo: true })).estado, 400);
  const lista = (await anciano.pedir('GET', `${g.c}/informes?mes=${mes}`)).json;
  const de = (u: any) => lista.find((x: any) => x.persona_id === u.personaId);
  assert.deepEqual([de(h).horas, de(h).cursos_biblicos, de(p).horas, de(anciano).id], [null, 2, 51, null]);
  await anciano.pedir('POST', `${g.c}/informes/transcriptos`, { ids: [de(h).id], pasado: true });
  assert.equal((await h.pedir('PUT', `${g.c}/informes/mios`, { mes, tipo: 'publicador', participo: false })).estado, 409);
  assert.equal((await anciano.pedir('PUT', `${g.c}/informes/personas/${h.personaId}`, { mes, tipo: 'publicador', participo: true, cursos_biblicos: 3 })).estado, 200);
  const x = await anciano.pedir('GET', `${g.c}/informes/excel?mes=${mes}`);
  assert.equal(x.b.toString('latin1', 0, 2), 'PK');
});

test('territorios: 140 de una vez, y cada hermano ve solo sus pedidos', async () => {
  const g = await congregacion();
  const [siervo, a, b] = [await sumar(g, 'siervo'), await sumar(g), await sumar(g)];
  await g.admin.pedir('POST', `${g.c}/territorios`, { desde: 1, hasta: 140, zona: 'Norte' });
  await g.admin.pedir('POST', `${g.c}/territorios`, { desde: 1, hasta: 140 });
  const t = (await a.pedir('GET', `${g.c}/territorios`)).json;
  assert.deepEqual([t.length, t[139].numero, t[0].zona], [140, 140, 'Norte']);
  await a.pedir('POST', `${g.c}/territorio-cambios`, { territorio_id: t[4].id, tipo: 'corregir', direccion: 'Mitre 123', detalle: 'Ahora es local' });
  const ver = async (u: any, e = 'pendiente') => (await u.pedir('GET', `${g.c}/territorio-cambios?estado=${e}`)).json;
  assert.deepEqual([(await ver(siervo)).length, (await ver(a)).length, (await ver(b)).length], [1, 1, 0]);
  const cambio = (await ver(siervo))[0];
  assert.equal((await a.pedir('PUT', `${g.c}/territorio-cambios/${cambio.id}`, { estado: 'completado' })).estado, 403);
  await siervo.pedir('PUT', `${g.c}/territorio-cambios/${cambio.id}`, { estado: 'completado' });
  assert.deepEqual([(await ver(siervo)).length, (await ver(siervo, 'completado')).length], [0, 1]);
});

test('salidas de predicación: cargar y copiar a la semana siguiente', async () => {
  const g = await congregacion();
  const s = await semanas(g);
  const h = await sumar(g);
  await g.admin.pedir('PUT', `${g.c}/salidas`, { fecha: s[0].fecha_inicio, hora: '09:00', modalidad: 'casa_en_casa', punto_encuentro: 'Mitre y Rivadavia', conductor_id: h.personaId });
  assert.equal((await g.admin.pedir('POST', `${g.c}/salidas/copiar`, { semana: s[1].fecha_inicio })).json.copiadas, 1);
  assert.equal((await g.admin.pedir('POST', `${g.c}/salidas/copiar`, { semana: s[1].fecha_inicio })).estado, 409);
  const l = (await h.pedir('GET', `${g.c}/salidas?semana=${s[1].fecha_inicio}`)).json;
  assert.deepEqual([l[0].fecha, l[0].conductor], [s[1].fecha_inicio, 'Hugo Hermano']);
});

test('recordatorios: día 3 a la mañana, una vez, solo a quien falta y quiere correos', async () => {
  const g = await congregacion();
  const [falta, sinCorreos, entrego] = [await sumar(g), await sumar(g), await sumar(g)];
  await sinCorreos.pedir('PATCH', '/yo', { recibir_correos: false });
  // Se corre el huso de esta congregación para que "hoy" sea un día 3 a las 10.
  const ahora = new Date();
  const dia3 = [-1, 0, 1].map((m) => Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth() + m, 3, 10)).sort((x, y) => Math.abs(x - +ahora) - Math.abs(y - +ahora))[0]!;
  await bd.pool.query('UPDATE congregaciones SET desfase_utc_min = ? WHERE id = ?', [Math.round((dia3 - +ahora) / 60_000), g.id]);
  await entrego.pedir('PUT', `${g.c}/informes/mios`, { mes: await mesAnterior(g.id), tipo: 'publicador', participo: true });
  await bd.pool.query('CALL sp_generar_semanas(?, 2)', [g.id]);
  const { hoy } = (await bd.una('SELECT fn_hoy(?) AS hoy', [g.id]))!;
  const sem = await semana(g.admin, g.c, hoy);
  const r = sem.reuniones[0];
  await bd.pool.query('UPDATE reuniones SET fecha = ? WHERE id = ?', [hoy, r.id]);
  await g.admin.pedir('PUT', `${g.c}/reuniones/${r.id}/puestos/${r.puestos[0].id}`, { personas: [entrego.personaId] });
  for (let i = 0; i < 2; i++) { await bd.pool.query('CALL sp_recordatorios_informes()'); await bd.pool.query('CALL sp_recordatorios_asignaciones()'); }
  const correos = async (u: any) => (await bd.filas('SELECT plantilla FROM correos_cola WHERE para = ?', [u.correo])).map((x) => x.plantilla).filter((x) => x.startsWith('recordatorio'));
  const avisos = async (u: any) => (await u.pedir('GET', '/yo/avisos')).json.length;
  assert.deepEqual([await correos(falta), await avisos(falta)], [['recordatorio_informe'], 1]);
  assert.deepEqual([await correos(sinCorreos), await avisos(sinCorreos)], [[], 1]);
  assert.deepEqual(await correos(entrego), ['recordatorio_asignacion']);
  await bd.pool.query('CALL sp_calcular_metricas()');
  await bd.pool.query('CALL sp_limpiar_vencidos()');
  assert.ok((await g.admin.pedir('GET', `${g.c}/metricas`)).json.some((m: any) => m.metrica === 'miembros_activos' && m.valor === 4));
});

test('una asignación de esta semana sigue en "Las mías" aunque la reunión ya haya pasado', async () => {
  const g = await congregacion();
  const h = await sumar(g);
  const s = await semana(g.admin, g.c, (await semanas(g))[0].fecha_inicio);
  const r = s.reuniones[0];
  assert.equal((await g.admin.pedir('PUT', `${g.c}/reuniones/${r.id}`, { fecha: s.fecha_inicio, hora: '19:30', estado: 'programada' })).estado, 200);
  assert.equal((await g.admin.pedir('PUT', `${g.c}/reuniones/${r.id}/puestos/${r.puestos[0].id}`, { personas: [h.personaId] })).estado, 200);
  const mias = (await h.pedir('GET', `${g.c}/mis-asignaciones`)).json.reuniones;
  assert.deepEqual(mias.map((x: any) => [x.reunion_id, x.fecha]), [[r.id, s.fecha_inicio]]);
});
