import { Router } from 'express';
import type { Request } from 'express';
import { z } from 'zod';
import { ejecutar, escribir, type Fila, filas, una } from '../bd.ts';
import { prepararMaterial, quitarMaterial } from '../archivos.ts';
import { lunesDe, mesValido } from '../fechas.ts';
import { AREA_PERMISO, ErrorApp, exigir, fecha, hora, id, idOpcional, noExiste, opcional, permiso, subirMaterial, texto, validar } from '../http.ts';
import { desmarcarMes, estadoMes, marcarMes } from '../meses.ts';
import { deLaCongregacion } from './congregacion.ts';
import { sonidoAutomatico } from './sonido.ts';

export const programa = Router();

// ---------- Semanas ----------
programa.get('/semanas', async (req, res) => {
  const cong = req.miembro!.congregacion;
  res.json(await filas(
    `SELECT s.id, s.fecha_inicio, s.tipo, s.nota, g.nombre AS limpieza,
            (SELECT GROUP_CONCAT(CONCAT(r.fecha, '|', r.estado) ORDER BY r.fecha) FROM reuniones r WHERE r.semana_id = s.id) AS reuniones
       FROM semanas s LEFT JOIN limpieza_turnos t ON t.semana_id = s.id LEFT JOIN grupos_limpieza g ON g.id = t.grupo_id
      WHERE s.congregacion_id = ? AND s.fecha_inicio >= fn_lunes(fn_hoy(?)) ORDER BY s.fecha_inicio LIMIT 26`, [cong, cong]));
});

programa.get('/semanas/:fecha', async (req, res) => {
  const cong = req.miembro!.congregacion;
  const lunes = lunesDe(validar(fecha, req.params.fecha));
  const semana = await una(
    `SELECT s.id, s.fecha_inicio, s.tipo, s.nota, t.grupo_id AS limpieza_grupo_id, t.manual AS limpieza_manual, g.nombre AS limpieza_grupo
       FROM semanas s LEFT JOIN limpieza_turnos t ON t.semana_id = s.id LEFT JOIN grupos_limpieza g ON g.id = t.grupo_id
      WHERE s.congregacion_id = ? AND s.fecha_inicio = ?`, [cong, lunes]);
  if (!semana) return void res.json({ fecha_inicio: lunes, id: null, reuniones: [] });

  const reuniones = await filas('SELECT id, tipo, fecha, hora, estado, motivo, tema, canciones FROM reuniones WHERE semana_id = ? ORDER BY fecha, hora', [semana.id]);
  const ids = reuniones.map((r) => r.id).concat(0);
  const [puestos, partes, asignados, materiales] = await Promise.all([
    filas('SELECT id, area_id, seccion, nombre, tipo_reunion, cupo, activo FROM puestos WHERE congregacion_id = ? ORDER BY area_id, orden, id', [cong]),
    filas('SELECT reunion_id, puesto_id, titulo, hora, minutos FROM reunion_partes WHERE reunion_id IN (?)', [ids]),
    filas('SELECT a.reunion_id, a.puesto_id, a.lugar, p.id, p.nombre FROM asignaciones a JOIN personas p ON p.id = a.persona_id WHERE a.reunion_id IN (?) ORDER BY a.lugar', [ids]),
    filas('SELECT reunion_id, COUNT(*) AS n FROM reunion_materiales WHERE activo = 1 AND reunion_id IN (?) GROUP BY reunion_id', [ids]),
  ]);
  for (const r of reuniones) {
    r.puestos = puestos.map((p): Fila => {
      const parte = partes.find((x) => x.reunion_id === r.id && x.puesto_id === p.id);
      return {
        id: p.id, area_id: p.area_id, seccion: p.seccion, nombre: p.nombre, cupo: p.cupo,
        titulo: parte?.titulo ?? null, hora: parte?.hora ?? null, minutos: parte?.minutos ?? null,
        personas: asignados.filter((a) => a.reunion_id === r.id && a.puesto_id === p.id).map((a) => ({ id: a.id, nombre: a.nombre, lugar: a.lugar })),
        vigente: p.activo && (p.tipo_reunion === 'ambas' || p.tipo_reunion === r.tipo),
      };
    }).filter((p) => p.vigente || p.personas.length);
    r.veMateriales = req.miembro!.permisos.has('materiales.gestionar') || r.puestos.some((p: Fila) => recibeMaterial(p.area_id, p.nombre) && p.personas.some((x: Fila) => x.id === req.miembro!.personaId));
    r.materiales = r.veMateriales ? materiales.find((m) => m.reunion_id === r.id)?.n ?? 0 : 0;
  }
  res.json({ ...semana, reuniones });
});

programa.put('/semanas/:id', permiso('reuniones.gestionar'), async (req, res) => {
  const d = validar(z.object({ tipo: z.enum(['normal', 'visita', 'asamblea', 'sin_reunion']), nota: opcional(255) }), req.body);
  const cong = req.miembro!.congregacion, semana = id(req.params.id);
  await escribir(req.ctx, (c) => c.query('CALL sp_definir_semana(?, ?, ?, ?)', [cong, semana, d.tipo, d.nota]));
  await sonidoAutomatico(req.ctx, cong, (await filas('SELECT fecha FROM reuniones WHERE semana_id = ? AND congregacion_id = ?', [semana, cong])).map((r) => r.fecha));
  res.json({});
});

// Quien carga a mano avisa que el mes está completo; con el Excel se marca solo.
programa.get('/meses/:mes', permiso('asignaciones.reunion'), async (req, res) => { res.json(await estadoMes(req.miembro!.congregacion, validar(mesValido, req.params.mes))); });
programa.put('/meses/:mes', permiso('asignaciones.reunion'), async (req, res) => {
  const d = validar(z.object({ completo: z.boolean() }), req.body), mes = validar(mesValido, req.params.mes), cong = req.miembro!.congregacion;
  if (d.completo && !(await estadoMes(cong, mes)).quedan) throw new ErrorApp(409, 'Ese mes no tiene reuniones por delante');
  await escribir(req.ctx, (c) => (d.completo ? marcarMes(c, cong, mes) : desmarcarMes(c, cong, mes)));
  const armado = d.completo && (await sonidoAutomatico(req.ctx, cong, [mes])).length > 0;
  res.json({ mensaje: armado ? 'También se armó el sonido del mes.' : '' });
});

programa.put('/semanas/:id/limpieza', permiso('limpieza.gestionar'), async (req, res) => {
  const d = validar(z.object({ grupo_id: idOpcional }), req.body);
  const cong = req.miembro!.congregacion;
  await escribir(req.ctx, async (c) => {
    const s = await una('SELECT id, fecha_inicio FROM semanas WHERE id = ? AND congregacion_id = ?', [id(req.params.id), cong], c);
    if (!s) throw noExiste('La semana');
    await deLaCongregacion(c, 'grupos_limpieza', [d.grupo_id], cong);
    // Sin grupo elegido vuelve a la rotación automática.
    if (d.grupo_id) await ejecutar(c, 'INSERT INTO limpieza_turnos (semana_id, grupo_id, manual) VALUES (?, ?, 1) ON DUPLICATE KEY UPDATE grupo_id = VALUES(grupo_id), manual = 1', [s.id, d.grupo_id]);
    else await ejecutar(c, 'UPDATE limpieza_turnos SET manual = 0 WHERE semana_id = ?', [s.id]);
    await c.query('CALL sp_rotar_limpieza(?, GREATEST(?, fn_lunes(fn_hoy(?))))', [cong, s.fecha_inicio, cong]);
  });
  res.json({});
});

// ---------- Reuniones ----------
async function reunion(req: Request, c?: any): Promise<Fila> {
  const r = await una('SELECT r.id, r.tipo, r.fecha, s.fecha_inicio FROM reuniones r JOIN semanas s ON s.id = r.semana_id WHERE r.id = ? AND r.congregacion_id = ?',
    [id(req.params.id), req.miembro!.congregacion], c);
  if (!r) throw noExiste('La reunión');
  return r;
}

programa.put('/reuniones/:id', async (req, res) => {
  const r = await reunion(req);
  if (req.body && 'fecha' in req.body) {
    exigir(req, 'reuniones.gestionar');
    const d = validar(z.object({ fecha, hora, estado: z.enum(['programada', 'cancelada']), motivo: opcional(255) }), req.body);
    if (lunesDe(d.fecha) !== r.fecha_inicio) throw new ErrorApp(400, 'La nueva fecha tiene que caer en la misma semana');
    await escribir(req.ctx, (c) => ejecutar(c, 'UPDATE reuniones SET fecha = ?, hora = ?, estado = ?, motivo = ?, ajustada = 1 WHERE id = ?',
      [d.fecha, d.hora, d.estado, d.estado === 'cancelada' ? d.motivo : null, r.id]));
    await sonidoAutomatico(req.ctx, req.miembro!.congregacion, [r.fecha, d.fecha]);
  } else {
    exigir(req, 'asignaciones.reunion');
    const d = validar(z.object({ tema: opcional(200), canciones: opcional(60) }), req.body);
    await escribir(req.ctx, (c) => ejecutar(c, 'UPDATE reuniones SET tema = ?, canciones = ? WHERE id = ?', [d.tema, d.canciones, r.id]));
  }
  res.json({});
});

programa.put('/reuniones/:id/puestos/:puesto', async (req, res) => {
  const d = validar(z.object({
    personas: z.array(z.number().int().positive()).max(10), titulo: opcional(200),
    hora: hora.nullish().transform((v) => v || null), minutos: z.number().int().min(1).max(240).nullish().transform((v) => v ?? null),
  }), req.body);
  if (new Set(d.personas).size !== d.personas.length) throw new ErrorApp(400, 'Elegiste dos veces al mismo hermano');
  const cong = req.miembro!.congregacion;
  const cambio = await escribir(req.ctx, async (c) => {
    const r = await reunion(req, c);
    const p = await una('SELECT id, area_id FROM puestos WHERE id = ? AND congregacion_id = ?', [id(req.params.puesto), cong], c);
    if (!p) throw noExiste('El puesto');
    exigir(req, AREA_PERMISO[p.area_id]!);
    await deLaCongregacion(c, 'personas', d.personas, cong);
    await ejecutar(c, 'DELETE FROM asignaciones WHERE reunion_id = ? AND puesto_id = ? AND lugar > ?', [r.id, p.id, d.personas.length]);
    for (const [i, persona] of d.personas.entries()) {
      await ejecutar(c, `INSERT INTO asignaciones (congregacion_id, reunion_id, puesto_id, lugar, persona_id) VALUES (?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE persona_id = VALUES(persona_id)`, [cong, r.id, p.id, i + 1, persona]);
    }
    await ejecutar(c, `INSERT INTO reunion_partes (reunion_id, puesto_id, titulo, hora, minutos) SELECT ?, ?, ?, ?, ? FROM DUAL
       WHERE ? OR EXISTS (SELECT 1 FROM reunion_partes x WHERE x.reunion_id = ? AND x.puesto_id = ?)
      ON DUPLICATE KEY UPDATE titulo = VALUES(titulo), hora = VALUES(hora), minutos = VALUES(minutos)`,
      [r.id, p.id, d.titulo, d.hora, d.minutos, d.titulo || d.hora || d.minutos ? 1 : 0, r.id, p.id]);
    return { fecha: r.fecha as string, area: p.area_id as number };
  });
  // Quien recibió una parte puede haber quedado también en sonido. Lo que se toca a mano en sonido se respeta.
  if (cambio.area !== 1) await sonidoAutomatico(req.ctx, cong, [cambio.fecha]);
  res.json({});
});

// Desde el lunes: lo que ya pasó esta semana se muestra aparte, no desaparece.
programa.get('/mis-asignaciones', async (req, res) => {
  const { congregacion: cong, personaId } = req.miembro!;
  const [reuniones, salidas] = await Promise.all([
    filas(`SELECT a.id, r.id AS reunion_id, r.fecha, r.hora, r.estado, pu.nombre AS puesto, pu.area_id, rp.titulo, a.lugar,
            (SELECT COUNT(*) FROM reunion_materiales m WHERE m.reunion_id = r.id AND m.activo = 1) AS materiales
       FROM asignaciones a JOIN reuniones r ON r.id = a.reunion_id JOIN puestos pu ON pu.id = a.puesto_id
       LEFT JOIN reunion_partes rp ON rp.reunion_id = r.id AND rp.puesto_id = pu.id
      WHERE a.persona_id = ? AND r.fecha >= fn_lunes(fn_hoy(?)) ORDER BY r.fecha, r.hora, pu.orden`, [personaId, cong]),
    filas(`SELECT id, fecha, hora, punto_encuentro FROM salidas_predicacion WHERE conductor_id = ? AND activa = 1 AND fecha >= fn_lunes(fn_hoy(?)) ORDER BY fecha, hora`, [personaId, cong]),
  ]);
  res.json({ reuniones: reuniones.map((r) => ({ ...r, materiales: recibeMaterial(r.area_id, r.puesto) ? r.materiales : null })), salidas });
});

// ---------- Material para sonido ----------
/** Solo quien maneja el sonido y la computadora; microfonistas y plataforma, no. Los puestos se pueden renombrar o sumar. */
const recibeMaterial = (area: number, puesto: string) => area === 1 && /sonido|audio|v[ií]deo|consola|computadora|multimedia|\bpc\b/i.test(puesto);

/** Lo ven quienes lo cargan y el hermano asignado al sonido de esa reunión. */
export async function puedeVerMaterial(req: Request, reunionId: number) {
  const m = req.miembro!;
  if (m.permisos.has('materiales.gestionar')) return true;
  return (await filas(`SELECT p.area_id, p.nombre FROM asignaciones a JOIN puestos p ON p.id = a.puesto_id
    WHERE a.reunion_id = ? AND a.persona_id = ? AND a.congregacion_id = ?`, [reunionId, m.personaId, m.congregacion])).some((p) => recibeMaterial(p.area_id, p.nombre));
}

programa.get('/reuniones/:id/materiales', async (req, res) => {
  const r = await reunion(req);
  if (!await puedeVerMaterial(req, r.id)) throw new ErrorApp(403, 'El material es para el hermano de sonido de esta reunión');
  res.json(await filas(`SELECT m.id, m.titulo, m.nota, m.archivo_id, a.nombre AS archivo, a.tamano, m.creado_en, CONCAT(u.nombre, ' ', u.apellido) AS autor
    FROM reunion_materiales m LEFT JOIN archivos a ON a.id = m.archivo_id JOIN usuarios u ON u.id = m.creado_por
    WHERE m.reunion_id = ? AND m.activo = 1 ORDER BY m.id`, [r.id]));
});
programa.post('/reuniones/:id/materiales', permiso('materiales.gestionar'), subirMaterial, async (req, res) => {
  const r = await reunion(req);
  const d = validar(z.object({ titulo: opcional(160), nota: opcional(5000) }), req.body);
  if (!req.file && !d.nota) throw new ErrorApp(400, 'Escribí una anotación o elegí un archivo');
  const m = req.file ? await prepararMaterial(req, r.id, req.file) : null;
  await escribir(req.ctx, async (c) => {
    const archivo = m ? await m.anotar(c) : null;
    await ejecutar(c, 'INSERT INTO reunion_materiales (reunion_id, titulo, nota, archivo_id, creado_por) VALUES (?, ?, ?, ?, ?)', [r.id, d.titulo ?? m?.nombre.slice(0, 160) ?? 'Anotación', d.nota, archivo, req.usuario!.id]);
  }).catch(async (e) => { await m?.descartar(); throw e; });
  res.status(201).json({});
});
programa.delete('/materiales/:id', permiso('materiales.gestionar'), async (req, res) => {
  const borrar = await escribir(req.ctx, async (c) => {
    const m = await una('SELECT m.id, m.archivo_id, m.reunion_id FROM reunion_materiales m JOIN reuniones r ON r.id = m.reunion_id WHERE m.id = ? AND r.congregacion_id = ? AND m.activo = 1 FOR UPDATE', [id(req.params.id), req.miembro!.congregacion], c);
    if (!m) throw noExiste('El material');
    await ejecutar(c, 'UPDATE reunion_materiales SET activo = 0 WHERE id = ?', [m.id]);
    return m.archivo_id ? quitarMaterial(req, m.reunion_id, m.archivo_id, c) : null;
  });
  await borrar?.();
  res.json({});
});
