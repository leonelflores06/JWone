import { Router } from 'express';
import { z } from 'zod';
import { ejecutar, escribir, filas, una } from '../bd.ts';
import { guardarArchivo } from '../archivos.ts';
import { crear, encabezado } from '../excel.ts';
import { booleano, ErrorApp, fecha, hora, id, idOpcional, noExiste, opcional, permiso, subir, texto, validar } from '../http.ts';
import { deLaCongregacion } from './congregacion.ts';
import { lunesDe, sumarDias } from './programa.ts';

export const predicacion = Router();

// ---------- Informes ----------
const mes = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'El mes no es válido').transform((m) => `${m}-01`);
const informe = z.object({
  mes, tipo: z.enum(['publicador', 'precursor_auxiliar', 'precursor_regular']), participo: booleano,
  horas: z.number().int().min(0).max(744).nullish(), cursos_biblicos: z.number().int().min(0).max(99).default(0), comentarios: opcional(500),
});

async function guardarInforme(req: any, persona: number, esPropio: boolean) {
  const d = validar(informe, req.body);
  const cong = req.miembro.congregacion;
  const { hoy } = (await una('SELECT fn_hoy(?) AS hoy', [cong]))!;
  if (d.mes > hoy) throw new ErrorApp(400, 'Todavía no empezó ese mes');
  if (d.mes < sumarDias(hoy, -400)) throw new ErrorApp(400, 'Ese mes es demasiado viejo');
  const precursor = d.tipo !== 'publicador';
  if (precursor && d.participo && d.horas == null) throw new ErrorApp(400, 'Completá las horas');
  await escribir(req.ctx, async (c) => {
    const p = await una('SELECT id FROM personas WHERE id = ? AND congregacion_id = ? AND activa = 1', [persona, cong], c);
    if (!p) throw noExiste('El hermano');
    const ya = await una('SELECT id, transcripto_en FROM informes WHERE persona_id = ? AND mes = ? FOR UPDATE', [persona, d.mes], c);
    if (ya?.transcripto_en && esPropio) throw new ErrorApp(409, 'Este informe ya se pasó. Pedile a un anciano que lo corrija.');
    const valores = [d.tipo, d.participo, precursor && d.participo ? d.horas : null, d.participo ? d.cursos_biblicos : 0, d.comentarios, req.usuario.id];
    // Si un anciano corrige uno ya pasado, vuelve a quedar pendiente de pasar.
    if (ya) await ejecutar(c, 'UPDATE informes SET tipo = ?, participo = ?, horas = ?, cursos_biblicos = ?, comentarios = ?, cargado_por = ?, transcripto_en = NULL, transcripto_por = NULL WHERE id = ?', [...valores, ya.id]);
    else await ejecutar(c, 'INSERT INTO informes (tipo, participo, horas, cursos_biblicos, comentarios, cargado_por, congregacion_id, persona_id, mes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [...valores, cong, persona, d.mes]);
  });
}

predicacion.get('/informes/mios', async (req, res) => {
  const p = await una('SELECT tipo_publicador FROM personas WHERE id = ?', [req.miembro!.personaId]);
  res.json({
    tipo: p?.tipo_publicador ?? 'publicador',
    informes: await filas("SELECT DATE_FORMAT(mes, '%Y-%m') AS mes, tipo, participo, horas, cursos_biblicos, comentarios, transcripto_en IS NOT NULL AS transcripto, actualizado_en FROM informes WHERE persona_id = ? ORDER BY mes DESC LIMIT 24", [req.miembro!.personaId]),
  });
});
predicacion.put('/informes/mios', async (req, res) => {
  if (!req.miembro!.personaId) throw noExiste('Tu ficha de hermano');
  await guardarInforme(req, req.miembro!.personaId, true);
  res.json({});
});
predicacion.put('/informes/personas/:id', permiso('informes.gestionar'), async (req, res) => {
  await guardarInforme(req, id(req.params.id), false);
  res.json({});
});

const informesDelMes = (cong: number, m: string) => filas(
  `SELECT p.id AS persona_id, p.nombre, g.nombre AS grupo, COALESCE(i.tipo, p.tipo_publicador) AS tipo, i.id, i.participo, i.horas, i.cursos_biblicos, i.comentarios, i.actualizado_en, i.transcripto_en
     FROM personas p LEFT JOIN informes i ON i.persona_id = p.id AND i.mes = ? LEFT JOIN grupos_predicacion g ON g.id = p.grupo_predicacion_id
    WHERE p.congregacion_id = ? AND (p.activa = 1 OR i.id IS NOT NULL) ORDER BY p.nombre`, [m, cong]);

predicacion.get('/informes', permiso('informes.gestionar'), async (req, res) => {
  res.json(await informesDelMes(req.miembro!.congregacion, validar(mes, req.query.mes)));
});
predicacion.post('/informes/transcriptos', permiso('informes.gestionar'), async (req, res) => {
  const d = validar(z.object({ ids: z.array(z.number().int().positive()).min(1).max(1000), pasado: z.boolean() }), req.body);
  await escribir(req.ctx, (c) => ejecutar(c, `UPDATE informes SET transcripto_en = ${d.pasado ? 'UTC_TIMESTAMP()' : 'NULL'}, transcripto_por = ? WHERE congregacion_id = ? AND id IN (?)`,
    [d.pasado ? req.usuario!.id : null, req.miembro!.congregacion, d.ids]));
  res.json({});
});
predicacion.get('/informes/excel', permiso('informes.gestionar'), async (req, res) => {
  const m = validar(mes, req.query.mes);
  const lista = await informesDelMes(req.miembro!.congregacion, m);
  const hoja = (sheet: string, tipos: string[]) => ({
    sheet, columns: [30, 14, 18, 12, 10, 16, 40].map((width) => ({ width })), data: [
      ['Nombre', 'Grupo', 'Entregó', 'Participó', 'Horas', 'Cursos bíblicos', 'Comentarios'].map(encabezado),
      ...lista.filter((i) => tipos.includes(i.tipo)).map((i) => [i.nombre, i.grupo ?? '', i.id ? 'Sí' : 'Falta', i.id ? (i.participo ? 'Sí' : 'No') : '', i.horas, i.id ? i.cursos_biblicos : null, i.comentarios ?? '']
        .map((value) => (value === null ? null : { value, type: typeof value === 'number' ? Number : String }))),
    ],
  });
  const b = await crear([hoja('Publicadores', ['publicador']), hoja('Precursores auxiliares', ['precursor_auxiliar']), hoja('Precursores regulares', ['precursor_regular'])]);
  res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="informes-${m.slice(0, 7)}.xlsx"` }).send(b);
});

// ---------- Territorios ----------
predicacion.get('/territorios', async (req, res) => {
  res.json(await filas(
    `SELECT t.id, t.numero, t.nombre, z.nombre AS zona, (SELECT COUNT(*) FROM territorio_cambios x WHERE x.territorio_id = t.id AND x.estado = 'pendiente') AS pendientes
       FROM territorios t LEFT JOIN zonas z ON z.id = t.zona_id WHERE t.congregacion_id = ? AND t.activo = 1 ORDER BY t.numero`, [req.miembro!.congregacion]));
});

async function zona(c: any, cong: number, nombre: string | null) {
  if (!nombre) return null;
  await ejecutar(c, 'INSERT INTO zonas (congregacion_id, nombre) VALUES (?, ?) ON DUPLICATE KEY UPDATE nombre = nombre', [cong, nombre]);
  return (await una('SELECT id FROM zonas WHERE congregacion_id = ? AND nombre = ?', [cong, nombre], c))!.id as number;
}

predicacion.post('/territorios', permiso('territorios.gestionar'), async (req, res) => {
  const d = validar(z.object({ desde: z.number().int().min(1).max(9999), hasta: z.number().int().min(1).max(9999), zona: opcional(80) }), req.body);
  if (d.hasta < d.desde || d.hasta - d.desde >= 500) throw new ErrorApp(400, 'Revisá los números: hasta 500 territorios por vez');
  const cong = req.miembro!.congregacion;
  await escribir(req.ctx, async (c) => {
    const z = await zona(c, cong, d.zona);
    const numeros = Array.from({ length: d.hasta - d.desde + 1 }, (_, i) => [cong, z, d.desde + i]);
    // Los que ya existen se conservan; solo cambia la zona si se indicó una.
    await ejecutar(c, 'INSERT INTO territorios (congregacion_id, zona_id, numero) VALUES ? ON DUPLICATE KEY UPDATE zona_id = COALESCE(VALUES(zona_id), zona_id), activo = 1', [numeros]);
  });
  res.status(201).json({});
});
predicacion.put('/territorios/:id', permiso('territorios.gestionar'), async (req, res) => {
  const d = validar(z.object({ nombre: opcional(120), zona: opcional(80), activo: booleano.default(1) }), req.body);
  const cong = req.miembro!.congregacion;
  await escribir(req.ctx, async (c) => {
    const r = await ejecutar(c, 'UPDATE territorios SET nombre = ?, zona_id = ?, activo = ? WHERE id = ? AND congregacion_id = ?', [d.nombre, await zona(c, cong, d.zona), d.activo, id(req.params.id), cong]);
    if (!r.affectedRows) throw noExiste('El territorio');
  });
  res.json({});
});

predicacion.get('/territorio-cambios', async (req, res) => {
  const d = validar(z.object({ estado: z.enum(['pendiente', 'completado', 'descartado']).default('pendiente') }), req.query);
  const todos = req.miembro!.permisos.has('territorios.gestionar');
  // Las direcciones son datos de terceros: cada hermano ve solo lo que informó.
  res.json(await filas(
    `SELECT x.id, t.numero, x.tipo, x.direccion, x.detalle, x.estado, x.creado_en, x.resuelto_en, CONCAT(u.nombre, ' ', u.apellido) AS autor, CONCAT(q.nombre, ' ', q.apellido) AS resuelto_por
       FROM territorio_cambios x JOIN territorios t ON t.id = x.territorio_id JOIN usuarios u ON u.id = x.creado_por LEFT JOIN usuarios q ON q.id = x.resuelto_por
      WHERE x.congregacion_id = ? AND x.estado = ? AND (? OR x.creado_por = ?) ORDER BY x.id DESC LIMIT 300`,
    [req.miembro!.congregacion, d.estado, todos ? 1 : 0, req.usuario!.id]));
});
predicacion.post('/territorio-cambios', async (req, res) => {
  const d = validar(z.object({ territorio_id: z.number().int().positive(), tipo: z.enum(['agregar', 'corregir', 'quitar', 'otro']), direccion: texto(200), detalle: opcional(500) }), req.body);
  const cong = req.miembro!.congregacion;
  await escribir(req.ctx, async (c) => {
    await deLaCongregacion(c, 'territorios', [d.territorio_id], cong);
    await ejecutar(c, 'INSERT INTO territorio_cambios (congregacion_id, territorio_id, tipo, direccion, detalle, creado_por) VALUES (?, ?, ?, ?, ?, ?)',
      [cong, d.territorio_id, d.tipo, d.direccion, d.detalle, req.usuario!.id]);
  });
  res.status(201).json({});
});
predicacion.put('/territorio-cambios/:id', permiso('territorios.gestionar'), async (req, res) => {
  const d = validar(z.object({ estado: z.enum(['pendiente', 'completado', 'descartado']) }), req.body);
  const r = await escribir(req.ctx, (c) => ejecutar(c, `UPDATE territorio_cambios SET estado = ?, resuelto_por = ?, resuelto_en = ${d.estado === 'pendiente' ? 'NULL' : 'UTC_TIMESTAMP()'} WHERE id = ? AND congregacion_id = ?`,
    [d.estado, d.estado === 'pendiente' ? null : req.usuario!.id, id(req.params.id), req.miembro!.congregacion]));
  if (!r.affectedRows) throw noExiste('El pedido');
  res.json({});
});

// ---------- Salidas de predicación ----------
const salida = z.object({
  fecha, hora, modalidad: z.enum(['casa_en_casa', 'carritos', 'zoom', 'cartas', 'otra']), punto_encuentro: texto(200),
  conductor_id: idOpcional, grupo_id: idOpcional, territorio_id: idOpcional, manzanas: opcional(60), nota: opcional(255),
});
predicacion.get('/salidas', async (req, res) => {
  const lunes = lunesDe(validar(fecha, req.query.semana));
  res.json(await filas(
    `SELECT s.id, s.fecha, s.hora, s.modalidad, s.punto_encuentro, s.conductor_id, p.nombre AS conductor, s.grupo_id, g.nombre AS grupo, s.territorio_id, t.numero AS territorio, s.manzanas, s.nota
       FROM salidas_predicacion s LEFT JOIN personas p ON p.id = s.conductor_id LEFT JOIN grupos_predicacion g ON g.id = s.grupo_id LEFT JOIN territorios t ON t.id = s.territorio_id
      WHERE s.congregacion_id = ? AND s.activa = 1 AND s.fecha BETWEEN ? AND ? ORDER BY s.fecha, s.hora, s.id`, [req.miembro!.congregacion, lunes, sumarDias(lunes, 6)]));
});
predicacion.put('/salidas{/:id}', permiso('salidas.gestionar'), async (req, res) => {
  const d = validar(salida, req.body);
  const cong = req.miembro!.congregacion;
  await escribir(req.ctx, async (c) => {
    await deLaCongregacion(c, 'personas', [d.conductor_id], cong);
    await deLaCongregacion(c, 'grupos_predicacion', [d.grupo_id], cong);
    await deLaCongregacion(c, 'territorios', [d.territorio_id], cong);
    const v = [d.fecha, d.hora, d.modalidad, d.punto_encuentro, d.conductor_id, d.grupo_id, d.territorio_id, d.manzanas, d.nota];
    if (req.params.id) {
      const r = await ejecutar(c, `UPDATE salidas_predicacion SET fecha = ?, hora = ?, modalidad = ?, punto_encuentro = ?, conductor_id = ?, grupo_id = ?, territorio_id = ?, manzanas = ?, nota = ?
        WHERE id = ? AND congregacion_id = ? AND activa = 1`, [...v, id(req.params.id), cong]);
      if (!r.affectedRows) throw noExiste('La salida');
    } else {
      await ejecutar(c, `INSERT INTO salidas_predicacion (fecha, hora, modalidad, punto_encuentro, conductor_id, grupo_id, territorio_id, manzanas, nota, congregacion_id, creado_por)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...v, cong, req.usuario!.id]);
    }
  });
  res.json({});
});
predicacion.delete('/salidas/:id', permiso('salidas.gestionar'), async (req, res) => {
  await escribir(req.ctx, (c) => ejecutar(c, 'UPDATE salidas_predicacion SET activa = 0 WHERE id = ? AND congregacion_id = ?', [id(req.params.id), req.miembro!.congregacion]));
  res.json({});
});
predicacion.post('/salidas/copiar', permiso('salidas.gestionar'), async (req, res) => {
  const d = validar(z.object({ semana: fecha }), req.body);
  const lunes = lunesDe(d.semana), cong = req.miembro!.congregacion;
  const r = await escribir(req.ctx, async (c) => {
    if (await una('SELECT id FROM salidas_predicacion WHERE congregacion_id = ? AND activa = 1 AND fecha BETWEEN ? AND ? LIMIT 1', [cong, lunes, sumarDias(lunes, 6)], c)) {
      throw new ErrorApp(409, 'Esta semana ya tiene salidas cargadas');
    }
    // El territorio no se copia: cambia todas las semanas.
    return ejecutar(c, `INSERT INTO salidas_predicacion (congregacion_id, fecha, hora, modalidad, punto_encuentro, conductor_id, grupo_id, nota, creado_por)
      SELECT congregacion_id, fecha + INTERVAL 7 DAY, hora, modalidad, punto_encuentro, conductor_id, grupo_id, nota, ? FROM salidas_predicacion
       WHERE congregacion_id = ? AND activa = 1 AND fecha BETWEEN ? AND ?`, [req.usuario!.id, cong, sumarDias(lunes, -7), sumarDias(lunes, -1)]);
  });
  if (!r.affectedRows) throw new ErrorApp(404, 'La semana anterior no tiene salidas para copiar');
  res.json({ copiadas: r.affectedRows });
});

// ---------- Cartas y anuncios ----------
predicacion.get('/anuncios', async (req, res) => {
  res.json(await filas(`SELECT a.id, a.tipo, a.titulo, a.cuerpo, a.archivo_id, f.mime, f.nombre AS archivo, a.visible_hasta, a.creado_en FROM anuncios a LEFT JOIN archivos f ON f.id = a.archivo_id
    WHERE a.congregacion_id = ? AND a.activo = 1 AND (a.visible_hasta IS NULL OR a.visible_hasta >= fn_hoy(?)) ORDER BY a.id DESC LIMIT 100`, [req.miembro!.congregacion, req.miembro!.congregacion]));
});
predicacion.post('/anuncios', permiso('anuncios.gestionar'), subir, async (req, res) => {
  const d = validar(z.object({ tipo: z.enum(['anuncio', 'carta']), titulo: texto(160), cuerpo: opcional(10_000), visible_hasta: z.union([z.literal('').transform(() => null), fecha]).nullish().transform((v) => v ?? null) }), req.body);
  if (!req.file && !d.cuerpo) throw new ErrorApp(400, 'Escribí el anuncio o elegí un archivo');
  await escribir(req.ctx, async (c) => {
    const a = req.file ? await guardarArchivo(c, req.miembro!.congregacion, req.usuario!.id, 'anuncio', req.file) : null;
    await ejecutar(c, 'INSERT INTO anuncios (congregacion_id, tipo, titulo, cuerpo, archivo_id, visible_hasta, creado_por) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [req.miembro!.congregacion, d.tipo, d.titulo, d.cuerpo, a, d.visible_hasta, req.usuario!.id]);
  });
  res.status(201).json({});
});
predicacion.delete('/anuncios/:id', permiso('anuncios.gestionar'), async (req, res) => {
  await escribir(req.ctx, (c) => ejecutar(c, 'UPDATE anuncios SET activo = 0 WHERE id = ? AND congregacion_id = ?', [id(req.params.id), req.miembro!.congregacion]));
  res.json({});
});
