import { type Request, Router } from 'express';
import type { PoolConnection } from 'mysql2/promise';
import { z } from 'zod';
import { type Contexto, ejecutar, escribir, type Fila, filas, una } from '../bd.ts';
import { crear, encabezado, normalizar } from '../excel.ts';
import { conDia, mesValido } from '../fechas.ts';
import { ErrorApp, id, permiso, validar } from '../http.ts';
import { estadoMes } from '../meses.ts';
import { type Fecha, repartir, type Tarea } from '../reparto.ts';
import { deLaCongregacion } from './congregacion.ts';

export const sonido = Router();
sonido.use('/sonido', permiso('asignaciones.sonido'));
const AREA = 1, MAX_COMBINACIONES = 60_000;
const leerMes = (req: Request) => validar(mesValido, req.query.mes);

/** Todo lo que hace falta para armar o mostrar un mes. Trae también las reuniones de al lado, para no repetir tarea al cambiar de mes. */
async function leer(cong: number, mes: string, c?: PoolConnection) {
  const [dia, reuniones, puestos, autorizados] = await Promise.all([
    una('SELECT fn_hoy(?) AS hoy', [cong], c),
    filas(`SELECT id, tipo, fecha, hora FROM reuniones WHERE congregacion_id = ? AND estado = 'programada'
      AND fecha BETWEEN ? - INTERVAL 14 DAY AND LAST_DAY(?) + INTERVAL 14 DAY ORDER BY fecha, hora`, [cong, `${mes}-01`, `${mes}-01`], c),
    filas('SELECT id, nombre, cupo, tipo_reunion AS tipo FROM puestos WHERE congregacion_id = ? AND area_id = ? AND activo = 1 ORDER BY orden, id', [cong, AREA], c),
    filas('SELECT a.puesto_id, a.persona_id FROM puestos_autorizados a JOIN personas p ON p.id = a.persona_id WHERE a.congregacion_id = ? AND p.activa = 1', [cong], c),
  ]);
  const hoy = dia!.hoy as string;
  const asignados = await filas(`SELECT a.reunion_id, a.puesto_id, a.lugar, a.persona_id, p.nombre, pu.area_id, pu.nombre AS puesto, au.persona_id IS NOT NULL AS automatica
    FROM asignaciones a JOIN puestos pu ON pu.id = a.puesto_id JOIN personas p ON p.id = a.persona_id
    LEFT JOIN asignaciones_automaticas au ON au.asignacion_id = a.id AND au.persona_id = a.persona_id
    WHERE a.reunion_id IN (?) ORDER BY a.lugar`, [[...reuniones.map((r) => r.id), 0]], c);
  const de = Map.groupBy(asignados, (a) => a.reunion_id as number);
  const permitidos = Map.groupBy(autorizados, (a) => a.puesto_id as number);
  const tareas = puestos.map((p): Tarea & { nombre: string } => ({ id: p.id, nombre: p.nombre, cupo: p.cupo, tipo: p.tipo, autorizados: (permitidos.get(p.id) ?? []).map((a) => a.persona_id) }));
  return {
    tareas,
    reuniones: reuniones.map((r) => {
      const suyas = de.get(r.id) ?? [];
      return {
        ...(r as { id: number; tipo: string; fecha: string; hora: string }), delMes: r.fecha.startsWith(mes), pasada: r.fecha < hoy,
        sonido: suyas.filter((a) => a.area_id === AREA),
        /** Quien tiene una parte o es acomodador está ocupado; la limpieza se hace en otro momento. */
        partes: suyas.filter((a) => a.area_id === 2 || a.area_id === 3),
      };
    }),
  };
}

/**
 * Completa el mes. Lo puesto a mano y lo que ya pasó no se toca; de lo que armó la app se cambia solo lo que dejó de servir.
 * Con `nuevo` se vuelve a sortear lo de la app, y con `todo` también lo puesto a mano.
 */
async function armar(c: PoolConnection, cong: number, mes: string, { nuevo = false, todo = false, soloCompleto = false } = {}) {
  await una('SELECT id FROM congregaciones WHERE id = ? FOR UPDATE', [cong], c); // de a uno: dos armados a la vez se pisarían
  if (soloCompleto) { const e = await estadoMes(cong, mes, c); if (!e.completo || !e.quedan) return null; }
  // Se bloquean antes de leerlas: un cambio hecho a mano en este momento espera, o se ve.
  await filas(`SELECT a.id FROM asignaciones a WHERE a.reunion_id IN (SELECT r.id FROM reuniones r WHERE r.congregacion_id = ? AND r.fecha BETWEEN ? AND LAST_DAY(?)) FOR UPDATE`, [cong, `${mes}-01`, `${mes}-01`], c);
  const m = await leer(cong, mes, c), conAutorizados = m.tareas.filter((t) => t.autorizados.length);
  if (!conAutorizados.length) return null;
  const tareas = new Map(conAutorizados.map((t) => [t.id, t]));
  const viejas: Fila[] = [];
  const fechas = m.reuniones.map((r, i): Fecha => {
    const ocupados = new Set(r.partes.map((a) => a.persona_id as number)), fijos: Fecha['fijos'] = new Map();
    const cerrada = r.pasada || !r.delMes;
    for (const a of r.sonido) {
      const t = tareas.get(a.puesto_id), deLaApp = !!a.automatica;
      const sirve = !!t?.autorizados.includes(a.persona_id) && !ocupados.has(a.persona_id) && !r.sonido.some((x) => x !== a && x.persona_id === a.persona_id)
        && !(m.reuniones[i - 1]?.sonido.some((x) => x.puesto_id === a.puesto_id && x.persona_id === a.persona_id));
      // Una tarea sin autorizados no se reparte: queda como está.
      if (cerrada || !t || (deLaApp ? sirve && !nuevo : !todo)) {
        if (!fijos.has(a.puesto_id)) fijos.set(a.puesto_id, new Map());
        fijos.get(a.puesto_id)!.set(a.lugar, a.persona_id);
      } else viejas.push(a);
    }
    return { id: r.id, tipo: r.tipo, delMes: r.delMes, cerrada, ocupados, fijos };
  });
  const lugaresPorTarea = fechas.filter((f) => !f.cerrada).length * conAutorizados.reduce((n, t) => n + t.cupo * t.autorizados.length, 0);
  if (lugaresPorTarea > MAX_COMBINACIONES) throw new ErrorApp(400, 'Hay demasiadas tareas o autorizados para armar el mes. Revisá los puestos de sonido.');
  const lugares = repartir(fechas, conAutorizados, nuevo ? Math.floor(Math.random() * 1e6) : 1);
  const puestas = lugares.filter((l) => l.persona !== null), clave = (r: number, t: number, l: number) => `${r}:${t}:${l}`;
  const quedan = new Set(puestas.map((l) => clave(l.reunion, l.tarea, l.lugar)));
  const sobran = viejas.filter((a) => !quedan.has(clave(a.reunion_id, a.puesto_id, a.lugar))).map((a) => [a.reunion_id, a.puesto_id, a.lugar]);
  if (sobran.length) await ejecutar(c, 'DELETE FROM asignaciones WHERE congregacion_id = ? AND (reunion_id, puesto_id, lugar) IN (?)', [cong, sobran]);
  if (puestas.length) {
    await ejecutar(c, 'INSERT INTO asignaciones (congregacion_id, reunion_id, puesto_id, lugar, persona_id) VALUES ? ON DUPLICATE KEY UPDATE persona_id = VALUES(persona_id)',
      [puestas.map((l) => [cong, l.reunion, l.tarea, l.lugar, l.persona])]);
    await ejecutar(c, `INSERT INTO asignaciones_automaticas (asignacion_id, persona_id) SELECT id, persona_id FROM asignaciones
      WHERE congregacion_id = ? AND (reunion_id, puesto_id, lugar) IN (?) ON DUPLICATE KEY UPDATE persona_id = VALUES(persona_id)`, [cong, puestas.map((l) => [l.reunion, l.tarea, l.lugar])]);
  }
  return { puestas: puestas.length, vacios: lugares.length - puestas.length };
}

/**
 * Con el interruptor prendido, pone al día los meses tocados que estén confirmados como completos en los dos días de reunión. Devuelve los que armó.
 * Corre después de guardar: si algo falla acá, lo que la persona guardó queda guardado.
 */
export async function sonidoAutomatico(ctx: Contexto, cong: number, fechas: string[]): Promise<string[]> {
  try {
    if (!fechas.length || !(await una('SELECT automatico FROM sonido_ajustes WHERE congregacion_id = ? AND automatico = 1', [cong]))) return [];
    const hechos: string[] = [];
    for (const mes of [...new Set(fechas.map((f) => f.slice(0, 7)))].sort()) if (await escribir(ctx, (c) => armar(c, cong, mes, { soloCompleto: true }))) hechos.push(mes);
    return hechos;
  } catch (e) { console.error('No se pudo armar el sonido:', e); return []; }
}

// ---------- Autorizados ----------
sonido.get('/sonido', async (req, res) => {
  const cong = req.miembro!.congregacion;
  const [ajustes, tareas, personas, autorizados] = await Promise.all([
    una('SELECT automatico FROM sonido_ajustes WHERE congregacion_id = ?', [cong]),
    filas('SELECT id, nombre, cupo FROM puestos WHERE congregacion_id = ? AND area_id = ? AND activo = 1 ORDER BY orden, id', [cong, AREA]),
    filas('SELECT id, nombre FROM personas WHERE congregacion_id = ? AND activa = 1 ORDER BY nombre', [cong]),
    filas('SELECT puesto_id, persona_id FROM puestos_autorizados WHERE congregacion_id = ?', [cong]),
  ]);
  const de = Map.groupBy(autorizados, (a) => a.puesto_id as number);
  res.json({
    automatico: !!ajustes?.automatico, personas, tareas: tareas.map((t) => ({ ...t, autorizados: (de.get(t.id) ?? []).map((a) => a.persona_id) })),
  });
});

sonido.put('/sonido/autorizados/:puesto/:persona', permiso('sonido.gestionar'), async (req, res) => {
  const d = validar(z.object({ autorizado: z.boolean() }), req.body);
  const cong = req.miembro!.congregacion, puesto = id(req.params.puesto), persona = id(req.params.persona);
  await escribir(req.ctx, async (c) => {
    if (!await una('SELECT id FROM puestos WHERE id = ? AND congregacion_id = ? AND area_id = ?', [puesto, cong, AREA], c)) throw new ErrorApp(404, 'Esa tarea no existe');
    await deLaCongregacion(c, 'personas', [persona], cong);
    if (d.autorizado) await ejecutar(c, 'INSERT IGNORE INTO puestos_autorizados (congregacion_id, puesto_id, persona_id) VALUES (?, ?, ?)', [cong, puesto, persona]);
    else await ejecutar(c, 'DELETE FROM puestos_autorizados WHERE puesto_id = ? AND persona_id = ?', [puesto, persona]);
  });
  res.json({});
});

sonido.put('/sonido/automatico', permiso('sonido.gestionar'), async (req, res) => {
  const d = validar(z.object({ activo: z.boolean() }), req.body);
  const cong = req.miembro!.congregacion;
  await escribir(req.ctx, (c) => ejecutar(c, 'INSERT INTO sonido_ajustes (congregacion_id, automatico) VALUES (?, ?) ON DUPLICATE KEY UPDATE automatico = VALUES(automatico)', [cong, d.activo]));
  const meses = d.activo ? await filas('SELECT DISTINCT mes FROM meses_cargados WHERE congregacion_id = ? AND mes >= LEFT(fn_hoy(?), 7)', [cong, cong]) : [];
  res.json({ armados: await sonidoAutomatico(req.ctx, cong, meses.map((m) => m.mes)) });
});

// ---------- Cronograma ----------
/** "Ángel", o "Pedro A." cuando hay más de uno con ese nombre en el mes: así se lee en el cuadro que se comparte. */
function cortos(nombres: string[]) {
  const primero = (n: string) => n.split(' ')[0]!;
  const unicos = [...new Set(nombres)];
  return new Map(unicos.map((n) => {
    const iguales = unicos.filter((x) => normalizar(primero(x)) === normalizar(primero(n))), inicial = n.split(' ').at(-1)![0]!;
    if (iguales.length === 1 || n === primero(n)) return [n, primero(n)];
    return [n, iguales.filter((x) => x.split(' ').at(-1)![0] === inicial).length > 1 ? n : `${primero(n)} ${inicial}.`];
  }));
}

async function cronograma(cong: number, mes: string) {
  const [m, estado] = await Promise.all([leer(cong, mes), estadoMes(cong, mes)]);
  const corto = cortos(m.reuniones.filter((r) => r.delMes).flatMap((r) => r.sonido.map((a) => a.nombre)));
  const permitido = new Map(m.tareas.map((t) => [t.id, new Set(t.autorizados)]));
  const total = new Map<number, { id: number; nombre: string; veces: number }>();
  for (const id of new Set(m.tareas.flatMap((t) => t.autorizados))) total.set(id, { id, nombre: '', veces: 0 });
  const reuniones = m.reuniones.flatMap((r, i) => (!r.delMes ? [] : [{
    id: r.id, fecha: r.fecha, tipo: r.tipo, pasada: r.pasada,
    tareas: m.tareas.map((t) => (t.tipo !== 'ambas' && t.tipo !== r.tipo ? null : r.sonido.filter((a) => a.puesto_id === t.id).map((a) => {
      const x = total.get(a.persona_id) ?? { id: a.persona_id, nombre: a.nombre, veces: 0 };
      total.set(a.persona_id, { ...x, veces: x.veces + 1 });
      const parte = r.partes.find((x) => x.persona_id === a.persona_id);
      const aviso = r.pasada ? null : parte ? `Ese día tiene ${parte.puesto}` : r.sonido.some((x) => x !== a && x.persona_id === a.persona_id) ? 'Está en dos tareas ese día'
        : !permitido.get(t.id)!.has(a.persona_id) ? 'No está autorizado para esta tarea' : m.reuniones[i - 1]?.sonido.some((x) => x.puesto_id === t.id && x.persona_id === a.persona_id) ? 'Hizo lo mismo en la reunión anterior' : null;
      return { id: a.persona_id as number, nombre: a.nombre as string, corto: corto.get(a.nombre)!, lugar: a.lugar as number, automatica: !!a.automatica, aviso };
    }))),
  }]));
  /** Por qué no hay nadie: así se sabe si conviene autorizar a otro o mover una parte. */
  const vacios = m.reuniones.flatMap((r, i) => (!r.delMes || r.pasada || !r.sonido.length ? [] : m.tareas.filter((t) => (t.tipo === 'ambas' || t.tipo === r.tipo) && t.autorizados.length && r.sonido.filter((a) => a.puesto_id === t.id).length < t.cupo).map((t) => {
    const libres = t.autorizados.filter((p) => !r.partes.some((a) => a.persona_id === p) && !r.sonido.some((a) => a.persona_id === p));
    const repite = (p: number) => [i - 1, i + 1].some((j) => m.reuniones[j]?.sonido.some((a) => a.puesto_id === t.id && a.persona_id === p));
    return { fecha: r.fecha, tarea: t.nombre, motivo: !libres.length ? 'Todos los autorizados ya tienen algo ese día' : libres.every(repite) ? 'Los que están libres hacen lo mismo en la reunión anterior o en la siguiente' : 'Hay autorizados libres: elegí uno' };
  })));
  const nombres = new Map((await filas('SELECT id, nombre FROM personas WHERE congregacion_id = ? AND id IN (?)', [cong, [...total.keys(), 0]])).map((p) => [p.id, p.nombre]));
  return {
    tareas: m.tareas.map((t) => ({ id: t.id, nombre: t.nombre, cupo: t.cupo, autorizados: t.autorizados.length })), reuniones, vacios, estado,
    participacion: [...total.values()].map((x) => ({ ...x, nombre: nombres.get(x.id) as string })).sort((a, b) => b.veces - a.veces || a.nombre.localeCompare(b.nombre, 'es')),
  };
}
sonido.get('/sonido/cronograma', async (req, res) => { res.json(await cronograma(req.miembro!.congregacion, leerMes(req))); });

sonido.post('/sonido/cronograma', async (req, res) => {
  const d = validar(z.object({ mes: mesValido, todo: z.boolean().default(false) }), req.body);
  const r = await escribir(req.ctx, (c) => armar(c, req.miembro!.congregacion, d.mes, { nuevo: true, todo: d.todo }));
  if (!r) throw new ErrorApp(409, 'Primero marcá quiénes están autorizados para cada tarea');
  res.json(r);
});

/** El cuadro del mes con la participación de cada uno. Tiene el formato de la plantilla: se puede corregir y volver a subir. */
sonido.get('/sonido/cronograma.xlsx', async (req, res) => {
  const mes = leerMes(req), c = await cronograma(req.miembro!.congregacion, mes);
  if (!c.reuniones.length) throw new ErrorApp(404, 'Ese mes todavía no está en el calendario');
  const cols = c.tareas.flatMap((t, i) => Array.from({ length: Math.max(t.cupo, ...c.reuniones.map((r) => r.tareas[i]?.length ?? 0)) }, (_, k) => ({ i, k, nombre: t.nombre })));
  const borde = { borderStyle: 'thin', borderColor: '#d9cfb4', alignVertical: 'center', height: 22 } as const;
  const b = await crear([
    { sheet: 'Sonido', columns: [{ width: 24 }, ...cols.map(() => ({ width: 24 }))], data: [
      ['Fecha', ...cols.map((x) => x.nombre)].map(encabezado),
      ...c.reuniones.map((r) => [{ value: conDia(r.fecha), type: String, fontWeight: 'bold', ...borde }, ...cols.map((x) => ({ value: r.tareas[x.i]?.[x.k]?.nombre, type: String, ...borde }))]),
    ] },
    { sheet: 'Participación', columns: [{ width: 34 }, { width: 12 }], data: [['Nombre', 'Veces'].map(encabezado), ...c.participacion.map((p) => [{ value: p.nombre, type: String }, { value: p.veces, type: Number }])] },
  ]);
  res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="sonido-${mes}.xlsx"` }).send(b);
});
