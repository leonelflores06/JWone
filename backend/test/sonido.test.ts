import assert from 'node:assert/strict';
import { test } from 'node:test';
import { archivo, congregacion, semana, sumar } from './ayuda.ts';
import { abrir, crear } from '../src/excel.ts';
import { type Fecha, repartir, type Tarea } from '../src/reparto.ts';

type G = Awaited<ReturnType<typeof congregacion>>;
const t = (v: string) => ({ value: v, type: String });
const dma = (f: string) => f.split('-').reverse().join('/');

/** Los datos de un mes real: ocho reuniones, dieciséis hermanos y muchos ocupados. */
const TAREAS: Tarea[] = [[1, 1, [1, 2, 4, 5]], [2, 1, [1, 2, 3, 4, 5, 6, 9]], [3, 1, [1, 2, 5, 9, 7, 3]], [4, 2, Array.from({ length: 16 }, (_, i) => i + 1)]].map(([id, cupo, autorizados]: any) => ({ id, cupo, autorizados, tipo: 'ambas' }));
const OCUPADOS = [[3, 15, 1], [5, 3, 14, 1, 16, 13, 4], [5, 15, 3], [16, 7, 12, 6, 14, 15, 5, 2], [14, 15, 5], [7, 12, 3, 9, 16, 1], [15, 7, 4], [15, 9, 16, 8, 14, 3]];
const mes = (): Fecha[] => OCUPADOS.map((o, i) => ({ id: i + 1, tipo: 'entre_semana', delMes: true, cerrada: false, ocupados: new Set(o), fijos: new Map() }));

test('reparto: cumple las reglas con cualquier sorteo y trabajan todos', () => {
  for (let semilla = 1; semilla <= 15; semilla++) {
    const l = repartir(mes(), TAREAS, semilla), veces = new Map<number, number>();
    assert.equal(l.length, 40);
    for (const x of l) {
      assert.ok(x.persona && TAREAS[x.tarea - 1]!.autorizados.includes(x.persona), 'autorizado');
      assert.ok(!OCUPADOS[x.reunion - 1]!.includes(x.persona), 'no tiene otra parte ese día');
      assert.equal(l.filter((y) => y.reunion === x.reunion && y.persona === x.persona).length, 1, 'una sola tarea por reunión');
      assert.ok(!l.some((y) => y.reunion === x.reunion + 1 && y.tarea === x.tarea && y.persona === x.persona), 'no repite la tarea en la siguiente');
      veces.set(x.persona, (veces.get(x.persona) ?? 0) + 1);
    }
    assert.deepEqual([veces.size, Math.min(...veces.values()) >= 1, Math.max(...veces.values()) <= 4], [16, true, true], JSON.stringify([...veces]));
  }
});

test('reparto: respeta lo fijo, no rompe reglas para llenar un lugar y mira la reunión anterior al mes', () => {
  const f = (id: number, extra: Partial<Fecha> = {}): Fecha => ({ id, tipo: 'x', delMes: true, cerrada: false, ocupados: new Set(), fijos: new Map(), ...extra });
  const uno: Tarea[] = [{ id: 1, cupo: 1, tipo: 'ambas', autorizados: [7] }];
  const l = repartir([f(1, { delMes: false, fijos: new Map([[1, new Map([[1, 7]])]]) }), f(2), f(3), f(4, { cerrada: true })], uno);
  assert.deepEqual(l.map((x) => [x.reunion, x.persona]), [[2, null], [3, 7]], 'la 2 queda vacía: hizo lo mismo en la anterior');
});

async function preparar(g: G) {
  const ids: Record<string, number> = {};
  for (const nombre of ['Eva Luz', 'Ana Mar', 'Rita Sol', 'Sara Gil', 'Noe Cruz', 'Luz Paz', 'Teo Rey', 'Leo Vía']) ids[nombre] = (await g.admin.pedir('POST', `${g.c}/personas`, { nombre })).json.id;
  const { tareas } = (await g.admin.pedir('GET', `${g.c}/sonido`)).json;
  assert.deepEqual(tareas.map((x: any) => [x.nombre, x.cupo]), [['PC', 1], ['Consola', 1], ['Plataforma', 1], ['Microfonistas', 2]]);
  for (const x of tareas) for (const p of Object.values(ids)) assert.equal((await g.admin.pedir('PUT', `${g.c}/sonido/autorizados/${x.id}/${p}`, { autorizado: true })).estado, 200);
  const semanas = (await g.admin.pedir('GET', `${g.c}/semanas`)).json;
  // El primer mes que está entero en el calendario.
  const mes = [...new Set(semanas.map((s: any) => s.fecha_inicio.slice(0, 7)))][1] as string;
  const fechas = semanas.flatMap((s: any) => s.reuniones.split(',').map((x: string) => x.split('|')[0])).filter((x: string) => x.startsWith(mes)) as string[];
  return { ids, tareas, mes, fechas };
}
const ver = async (g: G, mes: string) => (await g.admin.pedir('GET', `${g.c}/sonido/cronograma?mes=${mes}`)).json;
const nombres = (c: any) => c.reuniones.map((r: any) => r.tareas.map((x: any) => x.map((p: any) => p.nombre)));

test('sonido: se arma solo cuando están cargadas las dos reuniones y se acomoda si alguien recibe una parte', async () => {
  const g = await congregacion(), { ids, tareas, mes, fechas } = await preparar(g);
  assert.deepEqual((await g.admin.pedir('PUT', `${g.c}/sonido/automatico`, { activo: true })).json.armados, [], 'sin partes cargadas no arma');
  const cargar = async (dias: string[], parte: string) => {
    const r = await g.admin.pedir('POST', `${g.c}/importaciones/asignaciones?parte=${parte}`, archivo(await crear([{ sheet: 'x', data: [['Fecha', 'Presidente'], ...dias.map((d) => [dma(d), 'Eva Luz'])].map((f) => f.map(t)) }]), 'e.xlsx'));
    const { huella } = (await g.admin.pedir('GET', `${g.c}/importaciones/${r.json.id}`)).json;
    return (await g.admin.pedir('POST', `${g.c}/importaciones/${r.json.id}/aplicar`, { huella })).json.sonido;
  };
  const martes = fechas.filter((f) => new Date(f).getUTCDay() === 2), sabados = fechas.filter((f) => new Date(f).getUTCDay() === 6);
  assert.deepEqual(await cargar(martes, 'entre_semana'), []);
  const e = (await ver(g, mes)).estado;
  assert.deepEqual([e.listos, e.completo, e.faltan.map((f: any) => f.fecha)], [['entre_semana'], false, sabados], 'con un solo día no actúa');
  assert.deepEqual(await cargar(sabados, 'fin_de_semana'), [mes]);

  let c = await ver(g, mes);
  assert.ok(c.reuniones.every((r: any) => r.tareas.map((x: any) => x.length).join() === '1,1,1,2' && r.tareas.flat().every((x: any) => x.automatica && !x.aviso && x.nombre !== 'Eva Luz')), JSON.stringify(c.reuniones));
  assert.equal(c.participacion.length, 8);

  // Alguien de sonido pasa a tener una parte: solo cambia ese lugar.
  const antes = nombres(c), dia = fechas[1]!, r = (await semana(g.admin, g.c, dia)).reuniones.find((x: any) => x.fecha === dia);
  const pc = c.reuniones[1].tareas[0][0];
  await g.admin.pedir('PUT', `${g.c}/reuniones/${r.id}/puestos/${r.puestos.find((p: any) => p.nombre === 'Oración inicial').id}`, { personas: [pc.id] });
  c = await ver(g, mes);
  assert.notEqual(c.reuniones[1].tareas[0][0].id, pc.id);
  assert.equal(nombres(c).flat(2).filter((x: string, i: number) => x !== antes.flat(2)[i]).length, 1, 'el resto queda igual');

  // Lo puesto a mano se respeta al armar de nuevo; con "todo" también se cambia.
  const consola = tareas[1].id, manual = ids['Eva Luz']!;
  await g.admin.pedir('PUT', `${g.c}/reuniones/${r.id}/puestos/${consola}`, { personas: [manual] });
  assert.equal((await g.admin.pedir('POST', `${g.c}/sonido/cronograma`, { mes })).estado, 200);
  let x = (await ver(g, mes)).reuniones[1].tareas[1][0];
  assert.deepEqual([x.id, x.automatica, x.aviso], [manual, false, 'Ese día tiene Presidente']);
  await g.admin.pedir('POST', `${g.c}/sonido/cronograma`, { mes, todo: true });
  x = (await ver(g, mes)).reuniones[1].tareas[1][0];
  assert.deepEqual([x.id === manual, x.automatica, x.aviso], [false, true, null]);
  c = await ver(g, mes);
  assert.deepEqual([c.estado.completo, c.estado.faltan.length, c.vacios.length], [true, 0, 0]);
  // Sin nadie más autorizado para PC no se rompe ninguna regla: queda vacío y dice por qué.
  for (const p of Object.values(ids).slice(1)) await g.admin.pedir('PUT', `${g.c}/sonido/autorizados/${tareas[0].id}/${p}`, { autorizado: false });
  await g.admin.pedir('POST', `${g.c}/sonido/cronograma`, { mes });
  assert.deepEqual((await ver(g, mes)).vacios.map((v: any) => [v.tarea, v.motivo]), fechas.map(() => ['PC', 'Todos los autorizados ya tienen algo ese día']));
});

test('mes cargado: a mano se confirma con el interruptor, y un Excel con fechas vacías no lo confirma', async () => {
  const g = await congregacion(), { ids, mes, fechas } = await preparar(g), siervo = await sumar(g, 'siervo');
  const estado = async () => (await g.admin.pedir('GET', `${g.c}/meses/${mes}`)).json, armado = async () => (await ver(g, mes)).reuniones.flatMap((r: any) => r.tareas.flat()).length;
  await g.admin.pedir('PUT', `${g.c}/sonido/automatico`, { activo: true });
  for (const f of fechas) {
    const r = (await semana(g.admin, g.c, f)).reuniones.find((x: any) => x.fecha === f);
    await g.admin.pedir('PUT', `${g.c}/reuniones/${r.id}/puestos/${r.puestos.find((p: any) => p.nombre === 'Presidente').id}`, { personas: [ids['Eva Luz']] });
  }
  assert.deepEqual([(await estado()).faltan, (await estado()).completo, await armado()], [[], false, 0], 'cargado a mano, la app espera la confirmación');
  assert.deepEqual([(await siervo.pedir('PUT', `${g.c}/meses/${mes}`, { completo: true })).estado, (await siervo.pedir('GET', `${g.c}/meses/${mes}`)).estado], [403, 403]);
  assert.equal((await g.admin.pedir('PUT', `${g.c}/meses/${mes}`, { completo: true })).json.mensaje, 'También se armó el sonido del mes.');
  assert.deepEqual([(await estado()).completo, await armado()], [true, fechas.length * 5]);
  await g.admin.pedir('PUT', `${g.c}/meses/${mes}`, { completo: false });
  assert.deepEqual([(await estado()).completo, await armado()], [false, fechas.length * 5], 'apagarlo no borra nada');
  assert.equal((await g.admin.pedir('PUT', `${g.c}/meses/2020-01`, { completo: true })).estado, 409);

  const h = await congregacion(), uno = fechas.find((f) => new Date(f).getUTCDay() === 2)!;
  const i = await h.admin.pedir('POST', `${h.c}/importaciones/asignaciones?parte=entre_semana`, archivo(await crear([{ sheet: 'x', data: [['Fecha', 'Presidente'], [dma(uno), 'Eva Luz']].map((f) => f.map(t)) }]), 'e.xlsx'));
  const { huella } = (await h.admin.pedir('GET', `${h.c}/importaciones/${i.json.id}`)).json;
  await h.admin.pedir('POST', `${h.c}/importaciones/${i.json.id}/aplicar`, { huella });
  assert.deepEqual((await h.admin.pedir('GET', `${h.c}/meses/${mes}`)).json.listos, []);
});

test('sonido: al unir un nombre con su cuenta conserva las autorizaciones', async () => {
  const g = await congregacion(), { ids, tareas } = await preparar(g), u = await sumar(g);
  assert.equal((await g.admin.pedir('POST', `${g.c}/personas/vincular`, { sin_cuenta: ids['Teo Rey'], con_cuenta: u.personaId })).estado, 200);
  const { autorizados } = (await g.admin.pedir('GET', `${g.c}/sonido`)).json.tareas.find((x: any) => x.id === tareas[0].id);
  assert.deepEqual([autorizados.includes(u.personaId), autorizados.includes(ids['Teo Rey'])], [true, false]);
});

test('sonido: el Excel del cronograma se vuelve a subir igual', async () => {
  const g = await congregacion(), { mes } = await preparar(g);
  await g.admin.pedir('POST', `${g.c}/sonido/cronograma`, { mes });
  const b = await g.admin.pedir('GET', `${g.c}/sonido/cronograma.xlsx?mes=${mes}`), hojas = await abrir(b.b);
  assert.deepEqual([hojas.map((h) => h.sheet), hojas[0]!.data[0]], [['Sonido', 'Participación'], ['Fecha', 'PC', 'Consola', 'Plataforma', 'Microfonistas', 'Microfonistas']]);
  const i = await g.admin.pedir('POST', `${g.c}/importaciones/asignaciones?parte=sonido`, archivo(b.b, 's.xlsx'));
  const p = (await g.admin.pedir('GET', `${g.c}/importaciones/${i.json.id}`)).json;
  assert.ok(p.cambios.length && p.cambios.every((c: any) => c.estado === 'igual'), JSON.stringify(p.cambios.filter((c: any) => c.estado !== 'igual')));
});

test('sonido: quién puede ver, armar y autorizar', async () => {
  const g = await congregacion(), otra = await congregacion(), { ids, tareas, mes } = await preparar(g);
  const anciano = await sumar(g, 'anciano'), siervo = await sumar(g, 'siervo'), hermano = await sumar(g);
  const autorizar = async (u: typeof hermano | G['admin'], c = g.c, p = ids['Eva Luz'], x = tareas[0].id) => (await u.pedir('PUT', `${c}/sonido/autorizados/${x}/${p}`, { autorizado: false })).estado;
  assert.deepEqual([await autorizar(anciano), await autorizar(siervo), await autorizar(hermano)], [200, 403, 403]);
  assert.equal((await g.admin.pedir('GET', `${g.c}/sonido`)).json.tareas[0].autorizados.includes(ids['Eva Luz']), false);
  assert.deepEqual([(await siervo.pedir('GET', `${g.c}/sonido`)).estado, (await siervo.pedir('POST', `${g.c}/sonido/cronograma`, { mes })).estado, (await siervo.pedir('PUT', `${g.c}/sonido/automatico`, { activo: true })).estado], [200, 200, 403]);
  for (const ruta of ['sonido', `sonido/cronograma?mes=${mes}`, `sonido/cronograma.xlsx?mes=${mes}`]) assert.equal((await hermano.pedir('GET', `${g.c}/${ruta}`)).estado, 403);
  const ajena = (await otra.admin.pedir('GET', `${otra.c}/sonido`)).json.tareas[0].id;
  assert.deepEqual([await autorizar(otra.admin, otra.c), await autorizar(otra.admin, otra.c, ids['Eva Luz'], ajena), await autorizar(g.admin, g.c, ids['Eva Luz'], ajena)], [404, 404, 404], 'nada de otra congregación');
  assert.equal((await otra.admin.pedir('POST', `${otra.c}/sonido/cronograma`, { mes })).estado, 409, 'sin autorizados no hay qué armar');
  assert.equal((await g.admin.pedir('GET', `${g.c}/sonido/cronograma?mes=2027-13`)).estado, 400);
});
