import { Router } from 'express';
import type { PoolConnection } from 'mysql2/promise';
import { z } from 'zod';
import { ejecutar, escribir, filas, una } from '../bd.ts';
import { enviarArchivo, enviarMaterial, guardarArchivo } from '../archivos.ts';
import { config } from '../config.ts';
import { encolar } from '../correo.ts';
import { booleano, conAdminGeneral, conSesion, ErrorApp, exigir, hora, id, idOpcional, limitar, noExiste, nombreSinEnlaces, opcional, permiso, PERMISOS_DE_ROL, subir, texto, validar } from '../http.ts';
import { nuevoCodigo } from '../seguridad.ts';
import { puedeVerMaterial } from './programa.ts';

/** Minutos de diferencia con UTC de una zona horaria, hoy. */
export function desfase(zona: string) {
  const t = new Date();
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zona, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })
    .formatToParts(t).map((x) => [x.type, Number(x.value)]));
  return Math.round((Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!) - Math.floor(t.getTime() / 60_000) * 60_000) / 60_000);
}

// ---------- Sin congregación todavía ----------
export const ingreso = Router();
ingreso.use(conSesion);

const dia = z.object({ dia_semana: z.number().int().min(1).max(7), hora });

ingreso.post('/congregaciones', limitar(config.limitePorIp / 10, 60), async (req, res) => {
  const d = validar(z.object({
    nombre: nombreSinEnlaces(120), ciudad: opcional(120), zona_horaria: z.string().max(60).default('America/Argentina/Buenos_Aires'),
    entre_semana: dia.optional(), fin_de_semana: dia.optional(), unirme: z.boolean().default(true),
  }), req.body);
  let minutos: number;
  try { minutos = desfase(d.zona_horaria); } catch { throw new ErrorApp(400, 'La zona horaria no es válida'); }
  const nueva = await escribir(req.ctx, async (c) => {
    await c.query('CALL sp_crear_congregacion(?, ?, ?, ?, ?, ?, @nueva)', [req.usuario!.id, d.nombre, d.ciudad, d.zona_horaria, minutos, d.unirme || !req.usuario!.adminGeneral]);
    const { nueva } = (await una('SELECT @nueva AS nueva', [], c))!;
    for (const t of ['entre_semana', 'fin_de_semana'] as const) if (d[t]) await c.query('CALL sp_cambiar_dia_reunion(?, ?, ?, ?)', [nueva, t, d[t].dia_semana, d[t].hora]);
    return nueva;
  });
  res.status(201).json({ id: nueva });
});

const codigo = z.string().transform((v) => v.toUpperCase().replace(/[^A-Z0-9]/g, '')).pipe(z.string().length(10, 'El código tiene 10 letras y números'));
const frenar = limitar();

ingreso.get('/invitaciones/:codigo', frenar, async (req, res) => {
  const i = await una(`SELECT c.nombre, c.ciudad FROM invitaciones i JOIN congregaciones c ON c.id = i.congregacion_id
    WHERE i.codigo = ? AND i.revocada_en IS NULL AND i.vence_en > UTC_TIMESTAMP() AND i.usos < i.max_usos AND (i.correo IS NULL OR i.correo = ?)`,
    [validar(codigo, req.params.codigo), req.usuario!.correo]);
  if (!i) throw new ErrorApp(404, 'El código no existe, venció o ya se usó');
  res.json(i);
});

ingreso.post('/unirse', frenar, async (req, res) => {
  const d = validar(z.object({ codigo }), req.body);
  const cong = await escribir(req.ctx, async (c) => {
    await c.query('CALL sp_unirse_con_codigo(?, ?, @unida)', [req.usuario!.id, d.codigo]);
    return (await una('SELECT @unida AS id', [], c))!.id;
  });
  res.json({ id: cong });
});

// ---------- Administrador general ----------
ingreso.get('/admin/congregaciones', conAdminGeneral, async (_req, res) => {
  res.json(await filas(
    `SELECT c.id, c.nombre, c.ciudad, c.activa, c.creado_en,
            (SELECT COUNT(*) FROM personas p WHERE p.congregacion_id = c.id AND p.activa = 1) AS hermanos,
            (SELECT COUNT(*) FROM membresias m WHERE m.congregacion_id = c.id AND m.estado = 'activa') AS cuentas,
            (SELECT GROUP_CONCAT(CONCAT(u.nombre, ' ', u.apellido) ORDER BY u.nombre SEPARATOR ', ') FROM membresias m JOIN usuarios u ON u.id = m.usuario_id
              WHERE m.congregacion_id = c.id AND m.estado = 'activa' AND m.rol_id = 1) AS administradores
       FROM congregaciones c ORDER BY c.activa DESC, c.nombre`));
});
ingreso.put('/admin/congregaciones/:id/activa', conAdminGeneral, async (req, res) => {
  const d = validar(z.object({ activa: booleano }), req.body);
  const cong = id(req.params.id);
  await escribir({ ...req.ctx, congregacion: cong }, async (c) => {
    if (!await una('SELECT id FROM congregaciones WHERE id = ? FOR UPDATE', [cong], c)) throw noExiste('La congregación');
    await ejecutar(c, 'UPDATE congregaciones SET activa = ? WHERE id = ?', [d.activa, cong]);
  });
  res.json({});
});

// ---------- Dentro de /c/:cong ----------
export const congregacion = Router();

congregacion.get('/configuracion', async (req, res) => {
  const cong = req.miembro!.congregacion;
  const [datos, dias, areas, puestos, limpieza, predicacion] = await Promise.all([
    una('SELECT id, nombre, ciudad, zona_horaria, mapa_archivo_id FROM congregaciones WHERE id = ?', [cong]),
    filas('SELECT tipo, dia_semana, hora FROM congregacion_dias_reunion WHERE congregacion_id = ? ORDER BY tipo', [cong]),
    filas('SELECT id, clave, nombre FROM areas ORDER BY orden'),
    filas('SELECT id, area_id, seccion, nombre, tipo_reunion, cupo, orden, activo FROM puestos WHERE congregacion_id = ? ORDER BY area_id, orden, id', [cong]),
    filas('SELECT id, nombre, orden, activo FROM grupos_limpieza WHERE congregacion_id = ? ORDER BY orden, id', [cong]),
    filas('SELECT id, nombre, orden, activo, encargado_id, auxiliar_id FROM grupos_predicacion WHERE congregacion_id = ? ORDER BY orden, id', [cong]),
  ]);
  res.json({ ...datos, dias, areas, puestos, grupos_limpieza: limpieza, grupos_predicacion: predicacion });
});

congregacion.patch('/configuracion', permiso('puestos.configurar'), async (req, res) => {
  const d = validar(z.object({ nombre: nombreSinEnlaces(120), ciudad: opcional(120), zona_horaria: texto(60) }), req.body);
  let minutos: number;
  try { minutos = desfase(d.zona_horaria); } catch { throw new ErrorApp(400, 'La zona horaria no es válida'); }
  await escribir(req.ctx, (c) => ejecutar(c, 'UPDATE congregaciones SET nombre = ?, ciudad = ?, zona_horaria = ?, desfase_utc_min = ? WHERE id = ?',
    [d.nombre, d.ciudad, d.zona_horaria, minutos, req.miembro!.congregacion]));
  res.json({});
});

congregacion.put('/dias/:tipo', permiso('reuniones.gestionar'), async (req, res) => {
  const tipo = validar(z.enum(['entre_semana', 'fin_de_semana']), req.params.tipo);
  const d = validar(dia, req.body);
  await escribir(req.ctx, (c) => c.query('CALL sp_cambiar_dia_reunion(?, ?, ?, ?)', [req.miembro!.congregacion, tipo, d.dia_semana, d.hora]));
  res.json({});
});

const puesto = z.object({
  area_id: z.number().int().min(1).max(4), seccion: z.enum(['general', 'tesoros', 'maestros', 'vida']).default('general'),
  nombre: texto(100), tipo_reunion: z.enum(['entre_semana', 'fin_de_semana', 'ambas']), cupo: z.number().int().min(1).max(10),
  orden: z.number().int().min(0).max(999), activo: booleano.default(1),
});
congregacion.post('/puestos', permiso('puestos.configurar'), async (req, res) => {
  const d = validar(puesto, req.body);
  const r = await escribir(req.ctx, (c) => ejecutar(c,
    'INSERT INTO puestos (congregacion_id, area_id, seccion, nombre, tipo_reunion, cupo, orden, activo) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [req.miembro!.congregacion, d.area_id, d.seccion, d.nombre, d.tipo_reunion, d.cupo, d.orden, d.activo]));
  res.status(201).json({ id: r.insertId });
});
congregacion.put('/puestos/:id', permiso('puestos.configurar'), async (req, res) => {
  const d = validar(puesto, req.body);
  const r = await escribir(req.ctx, (c) => ejecutar(c,
    'UPDATE puestos SET area_id = ?, seccion = ?, nombre = ?, tipo_reunion = ?, cupo = ?, orden = ?, activo = ? WHERE id = ? AND congregacion_id = ?',
    [d.area_id, d.seccion, d.nombre, d.tipo_reunion, d.cupo, d.orden, d.activo, id(req.params.id), req.miembro!.congregacion]));
  if (!r.affectedRows) throw noExiste('El puesto');
  res.json({});
});

export async function deLaCongregacion(c: PoolConnection, tabla: 'personas' | 'grupos_limpieza' | 'grupos_predicacion' | 'territorios' | 'puestos' | 'zonas', ids: (number | null)[], cong: number) {
  const unicos = [...new Set(ids.filter((x) => x !== null))];
  if (!unicos.length) return;
  const [r] = await filas('SELECT COUNT(*) AS n FROM ?? WHERE id IN (?) AND congregacion_id = ?', [tabla, unicos, cong], c);
  if (r!.n !== unicos.length) throw noExiste('Uno de los datos elegidos');
}

const grupo = z.object({ nombre: texto(80), orden: z.number().int().min(0).max(999), activo: booleano.default(1), encargado_id: idOpcional, auxiliar_id: idOpcional });
const TIPOS_GRUPO = { limpieza: { tabla: 'grupos_limpieza', permiso: 'limpieza.gestionar' }, predicacion: { tabla: 'grupos_predicacion', permiso: 'miembros.gestionar' } } as const;

congregacion.put('/grupos/:tipo{/:id}', async (req, res) => {
  const tipo = validar(z.enum(['limpieza', 'predicacion']), req.params.tipo);
  const t = TIPOS_GRUPO[tipo];
  exigir(req, t.permiso);
  const d = validar(grupo, req.body);
  const cong = req.miembro!.congregacion;
  await escribir(req.ctx, async (c) => {
    await deLaCongregacion(c, 'personas', [d.encargado_id, d.auxiliar_id], cong);
    const campos: Record<string, unknown> = { nombre: d.nombre, orden: d.orden, activo: d.activo };
    if (tipo === 'predicacion') Object.assign(campos, { encargado_id: d.encargado_id, auxiliar_id: d.auxiliar_id });
    if (req.params.id) {
      await deLaCongregacion(c, t.tabla, [id(req.params.id)], cong);
      for (const [k, v] of Object.entries(campos)) await ejecutar(c, 'UPDATE ?? SET ?? = ? WHERE id = ?', [t.tabla, k, v, id(req.params.id)]);
    } else {
      const claves = Object.keys(campos);
      await ejecutar(c, 'INSERT INTO ?? (congregacion_id, ??) VALUES (?, ?)', [t.tabla, claves, cong, Object.values(campos)]);
    }
    // Sumar o sacar un grupo reordena la rotación desde la semana que viene.
    if (tipo === 'limpieza') await c.query('CALL sp_rotar_limpieza(?, fn_lunes(fn_hoy(?)) + INTERVAL 7 DAY)', [cong, cong]);
  });
  res.json({});
});

// ---------- Hermanos ----------
congregacion.get('/personas', async (req, res) => {
  const gestiona = req.miembro!.permisos.has('miembros.gestionar');
  const cong = req.miembro!.congregacion;
  if (!gestiona) {
    return void res.json(await filas('SELECT id, nombre, grupo_predicacion_id, grupo_limpieza_id FROM personas WHERE congregacion_id = ? AND activa = 1 ORDER BY nombre', [cong]));
  }
  const lista = await filas(
    `SELECT p.id, p.nombre, p.grupo_predicacion_id, p.grupo_limpieza_id, p.tipo_publicador, p.membresia_id, m.rol_id, r.clave AS rol, r.nombre AS rolNombre, r.nivel,
            u.correo, u.telefono, u.ultimo_acceso_en, COALESCE(pr.modo_simple, 0) AS modo_simple
       FROM personas p LEFT JOIN membresias m ON m.id = p.membresia_id AND m.estado = 'activa' LEFT JOIN roles r ON r.id = m.rol_id
       LEFT JOIN usuarios u ON u.id = m.usuario_id LEFT JOIN usuario_preferencias pr ON pr.usuario_id = u.id
      WHERE p.congregacion_id = ? AND p.activa = 1 ORDER BY p.nombre`, [cong]);
  const extras = await filas(`SELECT mp.membresia_id, p.clave FROM membresias_permisos mp JOIN permisos p ON p.id = mp.permiso_id
    JOIN membresias m ON m.id = mp.membresia_id WHERE m.congregacion_id = ?`, [cong]);
  for (const p of lista) p.permisos_extra = extras.filter((e) => e.membresia_id === p.membresia_id).map((e) => e.clave);
  res.json(lista);
});

const persona = z.object({
  nombre: texto(160), tipo_publicador: z.enum(['publicador', 'precursor_auxiliar', 'precursor_regular']).default('publicador'),
  grupo_limpieza_id: idOpcional, grupo_predicacion_id: idOpcional,
});
congregacion.post('/personas', permiso('miembros.gestionar'), async (req, res) => {
  const d = validar(persona, req.body);
  const cong = req.miembro!.congregacion;
  const r = await escribir(req.ctx, async (c) => {
    await deLaCongregacion(c, 'grupos_limpieza', [d.grupo_limpieza_id], cong);
    await deLaCongregacion(c, 'grupos_predicacion', [d.grupo_predicacion_id], cong);
    return ejecutar(c, 'INSERT INTO personas (congregacion_id, nombre, tipo_publicador, grupo_limpieza_id, grupo_predicacion_id) VALUES (?, ?, ?, ?, ?)',
      [cong, d.nombre, d.tipo_publicador, d.grupo_limpieza_id, d.grupo_predicacion_id]);
  });
  res.status(201).json({ id: r.insertId });
});
congregacion.put('/personas/:id', permiso('miembros.gestionar'), async (req, res) => {
  const d = validar(persona, req.body);
  const cong = req.miembro!.congregacion;
  const r = await escribir(req.ctx, async (c) => {
    await deLaCongregacion(c, 'grupos_limpieza', [d.grupo_limpieza_id], cong);
    await deLaCongregacion(c, 'grupos_predicacion', [d.grupo_predicacion_id], cong);
    return ejecutar(c, 'UPDATE personas SET nombre = ?, tipo_publicador = ?, grupo_limpieza_id = ?, grupo_predicacion_id = ? WHERE id = ? AND congregacion_id = ? AND activa = 1',
      [d.nombre, d.tipo_publicador, d.grupo_limpieza_id, d.grupo_predicacion_id, id(req.params.id), cong]);
  });
  if (!r.affectedRows) throw noExiste('El hermano');
  res.json({});
});
congregacion.delete('/personas/:id', permiso('miembros.gestionar'), async (req, res) => {
  const r = await escribir(req.ctx, (c) => ejecutar(c, 'UPDATE personas SET activa = 0 WHERE id = ? AND congregacion_id = ? AND membresia_id IS NULL', [id(req.params.id), req.miembro!.congregacion]));
  if (!r.affectedRows) throw new ErrorApp(409, 'Tiene cuenta: dalo de baja como miembro');
  res.json({});
});
congregacion.post('/personas/vincular', permiso('miembros.gestionar'), async (req, res) => {
  const d = validar(z.object({ sin_cuenta: z.number().int().positive(), con_cuenta: z.number().int().positive() }), req.body);
  await escribir(req.ctx, (c) => c.query('CALL sp_vincular_persona(?, ?, ?)', [req.miembro!.congregacion, d.sin_cuenta, d.con_cuenta]));
  res.json({});
});

// ---------- Miembros, roles y permisos ----------
congregacion.get('/roles', permiso('roles.asignar'), async (_req, res) => {
  const [roles, permisos, rp] = await Promise.all([
    filas('SELECT id, clave, nombre, nivel, descripcion FROM roles ORDER BY nivel DESC'), filas('SELECT clave, nombre FROM permisos ORDER BY id'),
    filas(`SELECT rp.rol_id, p.clave FROM ${PERMISOS_DE_ROL} rp JOIN permisos p ON p.id = rp.permiso_id`),
  ]);
  for (const r of roles) r.permisos = rp.filter((x) => x.rol_id === r.id).map((x) => x.clave);
  res.json({ roles, permisos });
});

/** Bloquea la fila del miembro y evita que la congregación se quede sin administrador, salvo que lo decida el general. */
async function miembroParaCambiar(c: PoolConnection, cong: number, miembro: number, dejaDeSerAdmin: boolean) {
  const admins = await filas("SELECT id FROM membresias WHERE congregacion_id = ? AND rol_id = 1 AND estado = 'activa' FOR UPDATE", [cong], c);
  const m = await una(`SELECT m.id, m.usuario_id, r.nivel, u.nombre, u.correo FROM membresias m JOIN roles r ON r.id = m.rol_id JOIN usuarios u ON u.id = m.usuario_id
    WHERE m.id = ? AND m.congregacion_id = ? AND m.estado = 'activa' FOR UPDATE`, [miembro, cong], c);
  if (!m) throw noExiste('El miembro');
  if (dejaDeSerAdmin && admins.length === 1 && admins[0]!.id === m.id) throw new ErrorApp(409, 'Es el único administrador. Nombrá a otro antes.');
  return m;
}

congregacion.put('/miembros/:id/rol', permiso('roles.asignar'), async (req, res) => {
  const d = validar(z.object({ rol: z.enum(['admin', 'anciano', 'siervo', 'auxiliar', 'hermano']), permisos: z.array(z.string().max(50)).max(30).default([]) }), req.body);
  if (d.permisos.includes('roles.asignar')) throw new ErrorApp(400, 'Asignar roles es exclusivo del administrador');
  const cong = req.miembro!.congregacion;
  await escribir(req.ctx, async (c) => {
    const m = await miembroParaCambiar(c, cong, id(req.params.id), d.rol !== 'admin' && !req.usuario!.adminGeneral);
    const rol = (await una('SELECT id, nombre FROM roles WHERE clave = ?', [d.rol], c))!;
    const antes = await una('SELECT rol_id FROM membresias WHERE id = ?', [m.id], c);
    await ejecutar(c, 'UPDATE membresias SET rol_id = ? WHERE id = ?', [rol.id, m.id]);
    // Solo se tocan las diferencias, para que la auditoría muestre lo que realmente cambió.
    const actuales = await filas('SELECT mp.id, p.clave FROM membresias_permisos mp JOIN permisos p ON p.id = mp.permiso_id WHERE mp.membresia_id = ?', [m.id], c);
    for (const a of actuales) if (!d.permisos.includes(a.clave)) await ejecutar(c, 'DELETE FROM membresias_permisos WHERE id = ?', [a.id]);
    for (const p of new Set(d.permisos)) if (!actuales.some((a) => a.clave === p)) {
      const r = await ejecutar(c, 'INSERT INTO membresias_permisos (membresia_id, permiso_id, concedido_por) SELECT ?, id, ? FROM permisos WHERE clave = ?', [m.id, req.usuario!.id, p]);
      if (!r.affectedRows) throw new ErrorApp(400, 'Uno de los permisos no existe');
    }
    if (antes!.rol_id !== rol.id) {
      const g = await una('SELECT nombre FROM congregaciones WHERE id = ?', [cong], c);
      await encolar(c, m.correo, 'rol_cambiado', { nombre: m.nombre, congregacion: g!.nombre, rol: rol.nombre, enlace: '/' });
    }
  });
  res.json({});
});

congregacion.put('/miembros/:id/modo-simple', permiso('miembros.gestionar'), async (req, res) => {
  const d = validar(z.object({ activo: booleano }), req.body);
  await escribir(req.ctx, async (c) => {
    const m = await una("SELECT usuario_id FROM membresias WHERE id = ? AND congregacion_id = ? AND estado = 'activa'", [id(req.params.id), req.miembro!.congregacion], c);
    if (!m) throw noExiste('El miembro');
    await ejecutar(c, 'INSERT INTO usuario_preferencias (usuario_id, modo_simple) VALUES (?, ?) ON DUPLICATE KEY UPDATE modo_simple = VALUES(modo_simple)', [m.usuario_id, d.activo]);
  });
  res.json({});
});

congregacion.delete('/miembros/:id', async (req, res) => {
  const propio = id(req.params.id) === req.miembro!.id;
  if (!propio) exigir(req, 'miembros.gestionar');
  await escribir(req.ctx, async (c) => {
    const m = await miembroParaCambiar(c, req.miembro!.congregacion, id(req.params.id), !req.usuario!.adminGeneral);
    if (!propio && req.miembro!.rol !== 'admin' && m.nivel >= req.miembro!.nivel) throw new ErrorApp(403, 'Solo un administrador puede dar de baja a este miembro');
    await ejecutar(c, "UPDATE membresias SET estado = 'baja', rol_id = 5 WHERE id = ?", [m.id]);
    await ejecutar(c, 'DELETE FROM membresias_permisos WHERE membresia_id = ?', [m.id]);
    await ejecutar(c, 'UPDATE personas SET activa = 0 WHERE membresia_id = ?', [m.id]);
    // Sin esto podría volver a entrar solo, con un código que creó o que le habían mandado.
    await ejecutar(c, `UPDATE invitaciones i JOIN membresias m ON m.id = ? JOIN usuarios u ON u.id = m.usuario_id SET i.revocada_en = UTC_TIMESTAMP()
      WHERE i.congregacion_id = m.congregacion_id AND i.revocada_en IS NULL AND (i.creado_por = u.id OR i.correo = u.correo)`, [m.id]);
  });
  res.json({});
});

// ---------- Invitaciones ----------
congregacion.get('/invitaciones', permiso('miembros.gestionar'), async (req, res) => {
  res.json(await filas(`SELECT i.id, i.codigo, i.correo, i.max_usos, i.usos, i.vence_en, i.creado_en, CONCAT(u.nombre, ' ', u.apellido) AS creada_por
    FROM invitaciones i JOIN usuarios u ON u.id = i.creado_por
    WHERE i.congregacion_id = ? AND i.revocada_en IS NULL AND i.vence_en > UTC_TIMESTAMP() AND i.usos < i.max_usos ORDER BY i.id DESC`, [req.miembro!.congregacion]));
});
congregacion.post('/invitaciones', permiso('miembros.gestionar'), limitar(60, 60), async (req, res) => {
  const d = validar(z.object({
    correo: z.string().trim().toLowerCase().pipe(z.email('El correo no es válido')).nullish(),
    usos: z.number().int().min(1).max(200).default(1), dias: z.number().int().min(1).max(60).default(7),
  }), req.body);
  const nuevo = nuevoCodigo();
  await escribir(req.ctx, async (c) => {
    await ejecutar(c, 'INSERT INTO invitaciones (congregacion_id, codigo, correo, max_usos, vence_en, creado_por) VALUES (?, ?, ?, ?, UTC_TIMESTAMP() + INTERVAL ? DAY, ?)',
      [req.miembro!.congregacion, nuevo, d.correo ?? null, d.correo ? 1 : d.usos, d.dias, req.usuario!.id]);
    if (d.correo) {
      const g = await una('SELECT nombre FROM congregaciones WHERE id = ?', [req.miembro!.congregacion], c);
      await encolar(c, d.correo, 'invitacion', { congregacion: g!.nombre, invita: `${req.usuario!.nombre} ${req.usuario!.apellido}`, codigo: nuevo, enlace: `/unirse/${nuevo}` });
    }
  });
  res.status(201).json({ codigo: nuevo });
});
congregacion.delete('/invitaciones/:id', permiso('miembros.gestionar'), async (req, res) => {
  await escribir(req.ctx, (c) => ejecutar(c, 'UPDATE invitaciones SET revocada_en = UTC_TIMESTAMP() WHERE id = ? AND congregacion_id = ? AND revocada_en IS NULL', [id(req.params.id), req.miembro!.congregacion]));
  res.json({});
});

// ---------- Mapa y archivos ----------
congregacion.put('/mapa', permiso('territorios.gestionar'), subir, async (req, res) => {
  const cong = req.miembro!.congregacion;
  const archivo = await escribir(req.ctx, async (c) => {
    const a = await guardarArchivo(c, cong, req.usuario!.id, 'mapa', req.file);
    await ejecutar(c, 'UPDATE congregaciones SET mapa_archivo_id = ? WHERE id = ?', [a, cong]);
    return a;
  });
  res.json({ id: archivo });
});
congregacion.get('/archivos/:id', async (req, res) => {
  const a = await una('SELECT id, uso, nombre, mime, tamano, sha256 FROM archivos WHERE id = ? AND congregacion_id = ?', [id(req.params.id), req.miembro!.congregacion]);
  if (!a) throw noExiste('El archivo');
  if (a.uso === 'material') {
    const m = await una('SELECT reunion_id FROM reunion_materiales WHERE archivo_id = ? AND activo = 1', [a.id]);
    if (!m || !await puedeVerMaterial(req, m.reunion_id)) throw noExiste('El archivo');
    return void await enviarMaterial(req, res, m.reunion_id, a);
  }
  // Lo que se retiró de la vista tampoco se puede bajar adivinando el número.
  const vigente = a.uso === 'anuncio' ? await una('SELECT id FROM anuncios WHERE archivo_id = ? AND activo = 1 AND (visible_hasta IS NULL OR visible_hasta >= fn_hoy(congregacion_id))', [a.id])
    : a.uso === 'mapa' ? await una('SELECT id FROM congregaciones WHERE mapa_archivo_id = ?', [a.id]) : true;
  if (!vigente) throw noExiste('El archivo');
  await enviarArchivo(res, a);
});

// ---------- Auditoría y métricas ----------
congregacion.get('/auditoria', permiso('auditoria.ver'), async (req, res) => {
  const d = validar(z.object({ antes_de: z.coerce.number().int().positive().optional(), tabla: z.string().regex(/^\w{1,64}$/).optional() }), req.query);
  const lista = await filas(
    `SELECT a.id, a.creado_en, a.origen, a.accion, a.tabla, a.registro_id, a.antes, a.despues, a.ip, CONCAT(u.nombre, ' ', u.apellido) AS usuario
       FROM auditoria a LEFT JOIN usuarios u ON u.id = a.usuario_id
      WHERE a.congregacion_id = ? AND a.id < ? AND (? IS NULL OR a.tabla = ?) ORDER BY a.id DESC LIMIT 50`,
    [req.miembro!.congregacion, d.antes_de ?? Number.MAX_SAFE_INTEGER, d.tabla ?? null, d.tabla ?? null]);
  for (const a of lista) for (const k of ['antes', 'despues']) if (typeof a[k] === 'string') a[k] = JSON.parse(a[k]);
  res.json(lista);
});
congregacion.get('/archivos-movimientos', permiso('auditoria.ver'), async (req, res) => {
  const d = validar(z.object({ antes_de: z.coerce.number().int().positive().optional() }), req.query);
  res.json(await filas(
    `SELECT m.id, m.creado_en, m.movimiento, m.nombre, m.mime, m.tamano, m.sha256, m.ip, r.fecha AS reunion, CONCAT(u.nombre, ' ', u.apellido) AS usuario
       FROM archivos_movimientos m JOIN reuniones r ON r.id = m.reunion_id JOIN usuarios u ON u.id = m.usuario_id
      WHERE m.congregacion_id = ? AND m.id < ? ORDER BY m.id DESC LIMIT 50`, [req.miembro!.congregacion, d.antes_de ?? Number.MAX_SAFE_INTEGER]));
});
congregacion.get('/metricas', permiso('metricas.ver'), async (req, res) => {
  res.json(await filas('SELECT fecha, metrica, valor FROM metricas_diarias WHERE congregacion_id = ? AND fecha >= CURDATE() - INTERVAL 90 DAY ORDER BY metrica, fecha', [req.miembro!.congregacion]));
});
