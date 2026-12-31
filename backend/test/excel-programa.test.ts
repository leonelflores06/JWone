import assert from 'node:assert/strict';
import { test } from 'node:test';
import { archivo, congregacion, semana, sumar } from './ayuda.ts';
import { abrir, crear, leerFecha, nombresDe } from '../src/excel.ts';

const t = (v: string) => ({ value: v, type: String });
const dma = (f: string) => f.split('-').reverse().join('/');
type G = Awaited<ReturnType<typeof congregacion>>;

async function subir(g: G, excel: Buffer, parte = '') {
  const r = await g.admin.pedir('POST', `${g.c}/importaciones/asignaciones${parte && `?parte=${parte}`}`, archivo(excel, 'e.xlsx'));
  assert.equal(r.estado, 201, JSON.stringify(r.json));
  return (await g.admin.pedir('GET', `${g.c}/importaciones/${r.json.id}`)).json;
}
const aplicar = async (g: G, p: any) => assert.equal((await g.admin.pedir('POST', `${g.c}/importaciones/${p.id}/aplicar`, { huella: p.huella })).estado, 200);
const proximas = async (g: G) => {
  const s = (await g.admin.pedir('GET', `${g.c}/semanas`)).json[2].reuniones.split(',').map((x: string) => x.split('|')[0]);
  return { martes: s[0] as string, sabado: s[1] as string };
};
const bloque = (fecha: string, filas: string[][]) => crear([{ sheet: 'Entre semana', data: [[`Martes ${dma(fecha)}`, 'Título', 'Minutos', 'Asignado', 'Ayudante o lector'], ...filas].map((f) => f.map(t)) }]);
/** Los cambios que muestra la vista previa: [puesto, estado, 'antes>ahora' de cada hermano]. */
const cambios = (p: any) => p.cambios.filter((c: any) => c.estado !== 'igual').map((c: any) => [c.puesto, c.estado, c.lineas.filter((l: any) => l.que === 'hermano').map((l: any) => `${l.antes ?? ''}>${l.ahora ?? ''}`).join(' ')]);
const puesto = (r: any, nombre: string) => r.puestos.find((p: any) => p.nombre === nombre);

test('fechas con el mes escrito y nombres separados por guión', () => {
  assert.equal(leerFecha('Sábado 2\nde Enero', '2026-12-31'), '2027-01-02');
  assert.equal(leerFecha('9 de setiembre de 2026', '2026-12-31'), '2026-09-09');
  assert.equal(leerFecha('Martes 05/01/2027', '2026-12-31'), '2027-01-05');
  assert.deepEqual(nombresDe('Mario R.-Hugo C.'), ['Mario R.', 'Hugo C.']);
  assert.deepEqual(nombresDe('Basilio C-Tomás R'), ['Basilio C', 'Tomás R']);
  assert.deepEqual(nombresDe('Ana-María Paz'), ['Ana-María Paz']);
});

test('programa: cuatro partes de maestros con su título, lectura, canciones y minutos', async () => {
  const g = await congregacion(), { martes } = await proximas(g);
  const p = await subir(g, await bloque(martes, [
    ['Lectura semanal', 'Ezequiel 17, 18'], ['Canciones', '30, 3 y 94'], ['Presidente', '', '', 'Mario Campos'],
    ['Seamos mejores maestros', 'Primera', '2', 'Mario Campos'], ['Seamos mejores maestros', 'Segunda', '3', 'Julia Paz', 'Rita Sol'],
    ['Seamos mejores maestros'], ['Seamos mejores maestros', 'Tercera', '3 min', 'Eva Luz', 'Ana Mar'], ['Seamos mejores maestros', 'Cuarta', '4', 'Sara Gil', 'Noemí Cruz'],
    ['Estudio bíblico de la congregación', 'Lección 5', '30', '', 'Bruno Paz'],
  ]));
  assert.equal(p.filas.filter((f: any) => f.estado === 'error').length, 0, JSON.stringify(p.filas));
  await aplicar(g, p);
  const r = (await semana(g.admin, g.c, martes)).reuniones[0];
  assert.deepEqual([r.tema, r.canciones], ['Ezequiel 17, 18', '30, 3 y 94']);
  const m = [1, 2, 3, 4, 5].map((n) => puesto(r, `Seamos mejores maestros ${n}`));
  assert.deepEqual(m.map((x) => x.titulo), ['Primera', 'Segunda', 'Tercera', 'Cuarta', null]);
  assert.deepEqual(m.map((x) => x.minutos), [2, 3, 3, 4, null]);
  assert.deepEqual(m[3].personas.map((x: any) => x.nombre), ['Sara Gil', 'Noemí Cruz']);
  assert.deepEqual(puesto(r, 'Estudio bíblico de la congregación').personas.map((x: any) => [x.nombre, x.lugar]), [['Bruno Paz', 2]]);

  // La semana corregida trae menos partes: las que sobran se avisan y se van.
  const otra = await subir(g, await bloque(martes, [['Seamos mejores maestros', 'Única', '5', 'Eva Luz']]));
  assert.deepEqual(cambios(otra), [['Seamos mejores maestros 1', 'cambia', 'Mario Campos>Eva Luz'], ['Seamos mejores maestros 2', 'vacio', 'Julia Paz> Rita Sol>'],
    ['Seamos mejores maestros 3', 'vacio', 'Eva Luz> Ana Mar>'], ['Seamos mejores maestros 4', 'vacio', 'Sara Gil> Noemí Cruz>']]);
  await aplicar(g, otra);
  const q = (await semana(g.admin, g.c, martes)).reuniones[0];
  assert.deepEqual([1, 2, 3, 4].map((n) => puesto(q, `Seamos mejores maestros ${n}`)).map((x) => [x.titulo, x.personas.length]), [['Única', 1], [null, 0], [null, 0], [null, 0]]);
  assert.deepEqual(puesto(q, 'Presidente').personas.map((x: any) => x.nombre), ['Mario Campos'], 'lo que el Excel no menciona queda igual');

  const seis = await subir(g, await bloque(martes, Array.from({ length: 6 }, (_, i) => ['Seamos mejores maestros', `P${i}`, '1', 'Eva Luz'])));
  assert.match(seis.filas.find((f: any) => f.estado === 'error').mensaje, /más partes que lugares/);
});

test('reconoce al hermano que tiene cuenta, aunque esté abreviado o cargado dos veces', async () => {
  const g = await congregacion(), { martes } = await proximas(g);
  const victor = await sumar(g, 'hermano', [], 'Víctor', 'Luna'), leo = await sumar(g, 'hermano', [], 'Lionel', 'Luna');
  for (const nombre of ['Lionel Luna', 'Pedro Arias', 'Pedro Acosta']) await g.admin.pedir('POST', `${g.c}/personas`, { nombre });
  const p = await subir(g, await bloque(martes, [
    ['Presidente', '', '', 'Victor L.'], ['Oración inicial', '', '', 'LIONEL LUNA'], ['Lectura de la Biblia', 'x', '4', 'Pedro A.'], ['Busquemos perlas escondidas', '', '', 'Viktor Luna'], ['Oración final', '', '', 'Zulema A.'],
  ]));
  const de = (n: string) => p.filas.find((f: any) => f.texto_persona === n);
  assert.deepEqual([de('Victor L.').persona_id, de('Victor L.').estado, de('Victor L.').con_cuenta], [victor.personaId, 'revisar', 1]);
  assert.deepEqual([de('LIONEL LUNA').persona_id, de('LIONEL LUNA').estado], [leo.personaId, 'lista'], 'entre los dos vale el que tiene cuenta');
  assert.equal(de('Viktor Luna').persona_id, victor.personaId);
  assert.deepEqual([de('Pedro A.').persona_id, de('Pedro A.').estado], [null, 'persona_nueva']);
  assert.match(de('Pedro A.').mensaje, /^Puede ser Pedro A\w+ o Pedro A\w+$/);
  assert.equal(de('Zulema A.').estado, 'persona_nueva');

  const pedro = (await g.admin.pedir('GET', `${g.c}/personas`)).json.find((x: any) => x.nombre === 'Pedro Acosta').id;
  assert.equal((await g.admin.pedir('PUT', `${g.c}/importaciones/${p.id}/personas`, { texto_persona: 'Pedro A.', persona_id: pedro })).estado, 200);
  await aplicar(g, (await g.admin.pedir('GET', `${g.c}/importaciones/${p.id}`)).json);
  const mias = (await victor.pedir('GET', `${g.c}/mis-asignaciones`)).json.reuniones.map((x: any) => x.puesto);
  assert.deepEqual(mias, ['Presidente', 'Busquemos perlas escondidas'], 'lo ve en su cuenta');

  const otra = await subir(g, await bloque(martes, [['Presidente', '', '', 'Pedro A.'], ['Oración inicial', '', '', 'victor l']]));
  assert.deepEqual(otra.filas.map((f: any) => [f.persona_id, f.estado]), [[pedro, 'lista'], [victor.personaId, 'lista']], 'recuerda lo que se eligió');
});

test('fin de semana: el cuadro propio se sube como está', async () => {
  const g = await congregacion(), { sabado } = await proximas(g);
  const meses = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  const dia = `Sábado ${Number(sabado.slice(8))}\nde ${meses[Number(sabado.slice(5, 7)) - 1]}`;
  const cuadro = (final: string, extra: string[] = [], valor: string[] = []) => crear([{ sheet: 'Finde', data: [
    ['PRESIDENCIA, ORACIONES Y LECTURA DE LA ATALAYA'], ['DIA', 'PRESIDENCIA', 'ORACION\nINICIAL', 'CONDUCCION DE LA ATALAYA', 'LECTURA DE LA ATALAYA', 'ORACION FINAL', ...extra],
    [dia, 'Ángel Robles', 'Víctor Luna', 'Basilio Mora', 'Leandro Vera', final, ...valor]].map((f) => f.map(t)) }]);
  await aplicar(g, await subir(g, await cuadro('Discursante')));
  const leer = async () => (await semana(g.admin, g.c, sabado)).reuniones[1];
  let r = await leer();
  const quien = (n: string) => puesto(r, n).personas.map((x: any) => x.nombre);
  assert.deepEqual(['Presidente', 'Oración inicial', 'Estudio de La Atalaya', 'Lector de La Atalaya', 'Oración final'].map((n) => quien(n)[0]), ['Ángel Robles', 'Víctor Luna', 'Basilio Mora', 'Leandro Vera', undefined]);
  assert.equal(puesto(r, 'Oración final').titulo, 'A cargo del discursante');
  assert.equal((await g.admin.pedir('GET', `${g.c}/personas`)).json.some((x: any) => /discursante/i.test(x.nombre)), false);

  assert.deepEqual(cambios(await subir(g, await cuadro('Discursante'))), []);
  const conOrador = await subir(g, await cuadro('Discursante', ['Discurso público', 'Tema del discurso'], ['Juan Ríos', 'La esperanza']));
  assert.deepEqual(cambios(conOrador).at(-1), ['Oración final', 'cambia', 'A cargo del discursante>Juan Ríos']);
  await aplicar(g, conOrador);
  assert.deepEqual(cambios(await subir(g, await cuadro('Discursante'))), [['Oración final', 'cambia', 'Juan Ríos>A cargo del discursante']]);
  r = await leer();
  assert.deepEqual([quien('Discurso público'), quien('Oración final'), r.tema], [['Juan Ríos'], ['Juan Ríos'], 'La esperanza']);
});

test('la plantilla baja vacía, separada por pestaña y según los permisos', async () => {
  const g = await congregacion(), { martes } = await proximas(g);
  await aplicar(g, await subir(g, await bloque(martes, [['Lectura semanal', 'Ezequiel 1'], ['Seamos mejores maestros', 'Una', '3', 'Eva Luz', 'Ana Mar']])));
  const mes = martes.slice(0, 7), bajar = (u: G['admin'], parte: string, m = mes) => u.pedir('GET', `${g.c}/plantilla-asignaciones?mes=${m}&parte=${parte}`);
  const hojas = async (parte: string) => abrir((await bajar(g.admin, parte)).b);
  const semanal = await hojas('entre_semana');
  assert.deepEqual(semanal.map((h) => h.sheet), ['Entre semana', 'Hermanos']);
  assert.deepEqual((await hojas('fin_de_semana')).map((h) => h.sheet), ['Fin de semana', 'Hermanos']);
  assert.deepEqual((await hojas('sonido')).map((h) => h.sheet), ['Sonido', 'Hermanos']);
  assert.deepEqual((await hojas('otros')).map((h) => h.sheet), ['Acomodadores y limpieza', 'Hermanos']);
  assert.ok(semanal[0]!.data.some((f) => String(f[0]).includes(dma(martes))), 'trae las fechas');
  assert.equal(JSON.stringify(semanal[0]!.data).includes('Eva Luz') || JSON.stringify(semanal[0]!.data).includes('Ezequiel 1'), false, 'no trae lo cargado');
  assert.ok(semanal[1]!.data.some((f) => f[0] === 'Eva Luz'), 'los nombres están en la lista para elegir');

  const siervo = await sumar(g, 'siervo', ['asignaciones.importar']);
  assert.deepEqual([(await bajar(siervo, 'entre_semana')).estado, (await bajar(siervo, 'otros')).estado, (await bajar(await sumar(g), 'otros')).estado], [403, 200, 403]);
  assert.deepEqual([(await bajar(g.admin, 'x')).estado, (await bajar(g.admin, 'otros', '2027-13')).estado, (await bajar(g.admin, 'otros', '2099-01')).estado], [400, 400, 404]);
});

test('vista previa: verde lo nuevo, amarillo lo que cambia, rojo lo que queda vacío; lo vacío del Excel no tiene a nadie', async () => {
  const g = await congregacion(), { martes } = await proximas(g);
  await aplicar(g, await subir(g, await bloque(martes, [['Lectura semanal', 'Ezequiel 1'], ['Canciones', '1, 2 y 3'], ['Presidente', '', '', 'Eva Luz'], ['Oración inicial', '', '', 'Ana Mar'],
    ['Tesoros de la Biblia', 'Uno', '10', 'Rita Sol'], ['Busquemos perlas escondidas', '', '10', 'Sara Gil'], ['Estudio bíblico de la congregación', 'Lección', '30', 'Eva Luz', 'Ana Mar']]), 'entre_semana'));
  const excel = await bloque(martes, [['Lectura semanal', 'Ezequiel 1'], ['Canciones'], ['Presidente', '', '', 'Eva Luz'], ['Oración inicial', '', '', ''], ['Oración final', '', '', 'Sara Gil'],
    ['Tesoros de la Biblia', 'Dos', '10', 'Ana Mar'], ['Busquemos perlas escondidas'], ['Estudio bíblico de la congregación', 'Lección', '30', '', 'Ana Mar'], ['Lectura de la Biblia']]);
  const p = await subir(g, excel, 'entre_semana');
  assert.deepEqual(cambios(p), [['Canciones', 'vacio', ''], ['Oración inicial', 'vacio', 'Ana Mar>'], ['Tesoros de la Biblia', 'cambia', 'Rita Sol>Ana Mar'],
    ['Busquemos perlas escondidas', 'vacio', 'Sara Gil>'], ['Estudio bíblico de la congregación', 'vacio', 'Eva Luz> Ana Mar>Ana Mar'], ['Oración final', 'nuevo', '>Sara Gil']]);
  assert.deepEqual(p.cambios.filter((c: any) => c.estado === 'igual').map((c: any) => c.puesto), ['Lectura semanal', 'Presidente']);
  await aplicar(g, p);
  const r = (await semana(g.admin, g.c, martes)).reuniones[0], quien = (n: string) => puesto(r, n).personas.map((x: any) => `${x.lugar} ${x.nombre}`);
  assert.deepEqual([r.tema, r.canciones, quien('Oración inicial'), quien('Oración final'), quien('Estudio bíblico de la congregación')], ['Ezequiel 1', null, [], ['1 Sara Gil'], ['2 Ana Mar']]);
  assert.deepEqual([puesto(r, 'Busquemos perlas escondidas').minutos, puesto(r, 'Tesoros de la Biblia').titulo], [null, 'Dos']);
  assert.deepEqual(cambios(await subir(g, excel, 'entre_semana')), [], 'volver a subir lo mismo no cambia nada');

  // La plantilla sin completar vacía todo, y se ve en rojo antes de confirmar.
  const vacia = await subir(g, (await g.admin.pedir('GET', `${g.c}/plantilla-asignaciones?mes=${martes.slice(0, 7)}&parte=entre_semana`)).b, 'entre_semana');
  assert.ok(vacia.cambios.length >= 5 && vacia.cambios.every((c: any) => c.estado === 'vacio'), JSON.stringify(vacia.cambios));
});

test('cada pestaña toca solo lo suyo y nadie quita lo que no puede asignar', async () => {
  const g = await congregacion(), { martes, sabado } = await proximas(g);
  const tabla = (cab: string[], ...f: string[][]) => crear([{ sheet: 'x', data: [cab, ...f].map((x) => x.map(t)) }]);
  await aplicar(g, await subir(g, await tabla(['Fecha', 'Presidente', 'Sonido'], [dma(martes), 'Eva Luz', 'Ana Mar'], [dma(sabado), 'Rita Sol', 'Sara Gil'])));
  const todo = await tabla(['Fecha', 'Presidente', 'Sonido'], [dma(martes), '', ''], [dma(sabado), '', '']);
  const salen = async (parte: string) => cambios(await subir(g, todo, parte)).map((c: any) => c[2]);
  assert.deepEqual([await salen('entre_semana'), await salen('fin_de_semana'), await salen('sonido'), await salen('otros').catch(() => 'nada')], [['Eva Luz>'], ['Rita Sol>'], ['Ana Mar>', 'Sara Gil>'], 'nada']);

  const p = await subir(g, await tabla(['Fecha', 'Presidente'], [dma(martes), 'Eva Luz'], [dma(sabado), 'Eva Luz']), 'entre_semana');
  assert.deepEqual([cambios(p), p.filas.filter((f: any) => f.estado === 'error').map((f: any) => f.mensaje)], [[], ['Esto se carga en la pestaña "Fin de semana"']]);

  const siervo = await sumar(g, 'siervo', ['asignaciones.importar']);
  const s = await siervo.pedir('POST', `${g.c}/importaciones/asignaciones`, archivo(todo, 'e.xlsx'));
  assert.deepEqual(cambios((await siervo.pedir('GET', `${g.c}/importaciones/${s.json.id}`)).json).map((c: any) => c[0]), ['Consola', 'Consola'], 'sin permiso para la reunión, el Presidente queda');
});

test('no se aplica si alguien cambió las asignaciones después de la vista previa', async () => {
  const g = await congregacion(), { martes } = await proximas(g);
  const ids: number[] = [];
  for (const nombre of ['Eva Luz', 'Ana Mar']) ids.push((await g.admin.pedir('POST', `${g.c}/personas`, { nombre })).json.id);
  const leer = async () => (await semana(g.admin, g.c, martes)).reuniones[0];
  const r = await leer(), n = 'Seamos mejores maestros 2', poner = async (persona: number) => assert.equal((await g.admin.pedir('PUT', `${g.c}/reuniones/${r.id}/puestos/${puesto(r, n).id}`, { personas: [persona] })).estado, 200);
  await poner(ids[0]!);
  const vieja = await subir(g, await bloque(martes, [['Seamos mejores maestros', 'Única', '3', 'Eva Luz']]));
  await poner(ids[1]!);
  const confirmar = (huella: string) => g.admin.pedir('POST', `${g.c}/importaciones/${vieja.id}/aplicar`, { huella });
  assert.equal((await confirmar(vieja.huella)).estado, 409);
  assert.deepEqual([puesto(await leer(), n).personas.map((x: any) => x.nombre), puesto(await leer(), 'Seamos mejores maestros 1').personas.length], [['Ana Mar'], 0], 'no se aplicó nada a medias');
  const nueva = (await g.admin.pedir('GET', `${g.c}/importaciones/${vieja.id}`)).json;
  assert.equal(cambios(nueva)[1][2], 'Ana Mar>', 'la vista se actualiza');
  assert.equal((await confirmar(nueva.huella)).estado, 200);
});

test('un Excel con demasiados nombres se rechaza sin procesarlo', async () => {
  const g = await congregacion(), { martes } = await proximas(g);
  const muchos = Array.from({ length: 300 }, () => 'Discursante').join('/');
  const e = await crear([{ sheet: 'x', data: [['Fecha', ...Array(20).fill('Presidente')], ...Array.from({ length: 40 }, () => [dma(martes), ...Array(20).fill(muchos.slice(0, 990))])].map((f) => f.map(t)) }]);
  const r = await g.admin.pedir('POST', `${g.c}/importaciones/asignaciones`, archivo(e, 'e.xlsx'));
  assert.deepEqual([r.estado, /demasiadas/.test(r.json.error)], [400, true]);
});

test('casos raros: dos grupos de limpieza en la semana, títulos repetidos, permisos quitados y un Excel enorme', async () => {
  const g = await congregacion(), { martes, sabado } = await proximas(g);
  const hoja = (...f: string[][]) => crear([{ sheet: 'x', data: f.map((x) => x.map(t)) }]);
  const limpieza = await subir(g, await hoja(['Fecha', 'Grupo'], [dma(martes), 'Grupo 1'], [dma(sabado), 'Grupo 2']));
  assert.deepEqual(limpieza.filas.map((f: any) => f.estado), ['lista', 'error'], 'no se elige un grupo a escondidas');

  const titulos = await subir(g, await hoja(['Fecha', 'Puesto', 'Nombre', 'Tema'], [dma(martes), 'Tesoros de la Biblia', 'Eva Luz', 'alfa'], [dma(martes), 'Tesoros de la Biblia', 'Ana Mar', 'Zeta']));
  const visto = titulos.cambios[0].lineas.find((l: any) => l.que === 'titulo').ahora;
  await aplicar(g, titulos);
  assert.deepEqual([visto, puesto((await semana(g.admin, g.c, martes)).reuniones[0], 'Tesoros de la Biblia').titulo], ['alfa', 'alfa'], 'se guarda el que se mostró');

  const siervo = await sumar(g, 'siervo', ['asignaciones.importar', 'asignaciones.reunion']);
  const s = await siervo.pedir('POST', `${g.c}/importaciones/asignaciones`, archivo(await hoja(['Fecha', 'Presidente'], [dma(martes), 'Eva Luz']), 'e.xlsx'));
  const { huella } = (await siervo.pedir('GET', `${g.c}/importaciones/${s.json.id}`)).json;
  assert.equal((await g.admin.pedir('PUT', `${g.c}/miembros/${siervo.miembroId}/rol`, { rol: 'siervo', permisos: ['asignaciones.importar'] })).estado, 200);
  assert.equal((await siervo.pedir('POST', `${g.c}/importaciones/${s.json.id}/aplicar`, { huella })).estado, 403);

  const ancho = await hoja(['Fecha', ...Array(99).fill('Presidente')], ...Array.from({ length: 3000 }, () => ['99/99', ...Array(99).fill(' ')]));
  const antes = Date.now();
  assert.equal((await g.admin.pedir('POST', `${g.c}/importaciones/asignaciones`, archivo(ancho, 'e.xlsx'))).estado, 400);
  assert.ok(Date.now() - antes < 8000, `tardó ${Date.now() - antes} ms`);
});
