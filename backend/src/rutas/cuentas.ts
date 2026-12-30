import { Router } from 'express';
import type { Request } from 'express';
import { OAuth2Client } from 'google-auth-library';
import type { PoolConnection } from 'mysql2/promise';
import { z } from 'zod';
import { ejecutar, escribir, filas, pool, una } from '../bd.ts';
import { config } from '../config.ts';
import { encolar } from '../correo.ts';
import { booleano, borrarCookie, conSesion, ErrorApp, id, iniciarSesion, limitar, limitarCorreo, nombreSinEnlaces, opcional, PERMISOS_DE_ROL, texto, validar } from '../http.ts';
import { cifrarClave, huella, nuevoToken, verificarClave } from '../seguridad.ts';

export const cuentas = Router();
const google = config.googleClientId ? new OAuth2Client(config.googleClientId) : null;

const correo = z.string().trim().toLowerCase().max(190).pipe(z.email('El correo no es válido'));
const clave = z.string().min(8, 'La clave tiene que tener al menos 8 caracteres').max(200, 'La clave es demasiado larga');
const frenar = limitar();

async function crearToken(c: PoolConnection, usuario: number, tipo: 'verificar_correo' | 'restablecer_clave', horas: number) {
  const token = nuevoToken();
  // Pedir uno nuevo anula los anteriores.
  await ejecutar(c, 'UPDATE usuario_tokens SET usado_en = UTC_TIMESTAMP() WHERE usuario_id = ? AND tipo = ? AND usado_en IS NULL', [usuario, tipo]);
  await ejecutar(c, 'INSERT INTO usuario_tokens (usuario_id, tipo, token_hash, vence_en) VALUES (?, ?, ?, UTC_TIMESTAMP() + INTERVAL ? HOUR)',
    [usuario, tipo, huella(token), horas]);
  return token;
}

async function usarToken(c: PoolConnection, token: string, tipo: string): Promise<number> {
  const t = await una(
    `SELECT id, usuario_id FROM usuario_tokens WHERE token_hash = ? AND tipo = ? AND usado_en IS NULL AND vence_en > UTC_TIMESTAMP() FOR UPDATE`,
    [huella(token), tipo], c);
  if (!t) throw new ErrorApp(400, 'El enlace venció o ya se usó. Pedí uno nuevo.');
  await ejecutar(c, 'UPDATE usuario_tokens SET usado_en = UTC_TIMESTAMP() WHERE id = ?', [t.id]);
  return t.usuario_id;
}

async function anotarAcceso(req: Request, metodo: string, resultado: string, mail: string | null, usuario: number | null) {
  await pool.query('INSERT INTO accesos (usuario_id, correo, metodo, resultado, ip, agente) VALUES (?, ?, ?, ?, ?, ?)',
    [usuario, mail, metodo, resultado, req.ip ?? null, (req.headers['user-agent'] ?? '').slice(0, 255)]);
}

const mandarVerificacion = async (c: PoolConnection, u: { id: number; nombre: string; correo: string }) =>
  encolar(c, u.correo, 'verificar_correo', { nombre: u.nombre, enlace: `/confirmar#${await crearToken(c, u.id, 'verificar_correo', 24)}` });

cuentas.post('/registro', frenar, limitarCorreo(), async (req, res) => {
  const d = validar(z.object({ nombre: nombreSinEnlaces(80), apellido: nombreSinEnlaces(80), correo, clave }), req.body);
  const hash = await cifrarClave(d.clave);
  await escribir(req.ctx, async (c) => {
    const ya = await una('SELECT id, nombre, correo_verificado_en FROM usuarios WHERE correo = ? FOR UPDATE', [d.correo], c);
    if (ya?.correo_verificado_en) return encolar(c, d.correo, 'cuenta_existente', { nombre: ya.nombre, enlace: '/entrar' });
    let usuario = ya?.id as number;
    if (ya) await ejecutar(c, 'UPDATE usuarios SET nombre = ?, apellido = ?, password_hash = ? WHERE id = ?', [d.nombre, d.apellido, hash, ya.id]);
    else {
      usuario = (await ejecutar(c, 'INSERT INTO usuarios (nombre, apellido, correo, password_hash) VALUES (?, ?, ?, ?)', [d.nombre, d.apellido, d.correo, hash])).insertId;
      await ejecutar(c, 'INSERT INTO usuario_preferencias (usuario_id) VALUES (?)', [usuario]);
    }
    await mandarVerificacion(c, { id: usuario, nombre: d.nombre, correo: d.correo });
  });
  // Misma respuesta exista o no la cuenta: no se revela quién está registrado.
  res.status(202).json({ mensaje: 'Te mandamos un correo para confirmar tu cuenta.' });
});

cuentas.post('/confirmar', frenar, async (req, res) => {
  const d = validar(z.object({ token: texto(100), clave: z.string().min(1, 'Escribí tu clave').max(200) }), req.body);
  const usuario = await escribir(req.ctx, async (c) => {
    const u = await usarToken(c, d.token, 'verificar_correo');
    // El enlace prueba de quién es el correo; la clave prueba que la eligió esa misma persona y no quien registró un correo ajeno.
    const { password_hash } = (await una('SELECT password_hash FROM usuarios WHERE id = ?', [u], c))!;
    if (!await verificarClave(d.clave, password_hash)) throw new ErrorApp(400, 'Esa no es la clave con la que se creó la cuenta. Si no la sabés, tocá "Olvidé mi clave".');
    const r = await ejecutar(c, "UPDATE usuarios SET correo_verificado_en = UTC_TIMESTAMP() WHERE id = ? AND estado = 'activo'", [u]);
    if (!r.affectedRows) throw new ErrorApp(403, 'La cuenta está suspendida');
    return u;
  });
  await anotarAcceso(req, 'enlace', 'ok', null, usuario);
  res.json(await iniciarSesion(req, res, usuario));
});

cuentas.post('/entrar', frenar, limitarCorreo(), async (req, res) => {
  const d = validar(z.object({ correo, clave: z.string().min(1).max(200) }), req.body);
  const u = await una('SELECT id, nombre, correo, password_hash, correo_verificado_en, estado FROM usuarios WHERE correo = ?', [d.correo]);
  if (!await verificarClave(d.clave, u?.password_hash)) {
    await anotarAcceso(req, 'clave', u ? 'clave_incorrecta' : 'sin_cuenta', d.correo, u?.id ?? null);
    throw new ErrorApp(401, 'El correo o la clave no coinciden');
  }
  if (u!.estado !== 'activo') {
    await anotarAcceso(req, 'clave', 'suspendido', d.correo, u!.id);
    throw new ErrorApp(403, 'La cuenta está suspendida');
  }
  if (!u!.correo_verificado_en) {
    await anotarAcceso(req, 'clave', 'sin_verificar', d.correo, u!.id);
    await escribir(req.ctx, (c) => mandarVerificacion(c, u as any));
    throw new ErrorApp(403, 'Falta confirmar tu correo. Te mandamos el enlace otra vez.', 'sin_verificar');
  }
  await anotarAcceso(req, 'clave', 'ok', d.correo, u!.id);
  res.json(await iniciarSesion(req, res, u!.id));
});

cuentas.post('/google', frenar, async (req, res) => {
  if (!google) throw new ErrorApp(404, 'El ingreso con Google todavía no está configurado');
  const { credencial } = validar(z.object({ credencial: texto(5000) }), req.body);
  const p = await google.verifyIdToken({ idToken: credencial, audience: config.googleClientId! })
    .then((t) => t.getPayload(), () => undefined);
  if (!p?.sub || !p.email || !p.email_verified) throw new ErrorApp(401, 'Google no pudo confirmar tu identidad');
  const mail = p.email.toLowerCase();
  // Fuera de Gmail y Workspace, Google no garantiza quién controla hoy ese correo.
  const garantizado = mail.endsWith('@gmail.com') || !!p.hd;
  const usuario = await escribir(req.ctx, async (c) => {
    const ya = await una("SELECT u.id, u.estado, u.correo FROM usuario_identidades i JOIN usuarios u ON u.id = i.usuario_id WHERE i.proveedor = 'google' AND i.sujeto = ?", [p.sub], c);
    // A una cuenta con poder sobre todo no se entra nunca con un Google dudoso, ni siquiera ya enlazado.
    const destino = String(ya?.correo ?? mail).toLowerCase();
    if (config.adminsGenerales.has(destino) && !(garantizado && destino === mail)) throw new ErrorApp(409, 'Entrá con tu correo y tu clave.');
    if (ya) return ya;
    let u = await una('SELECT id, estado, correo_verificado_en FROM usuarios WHERE correo = ? FOR UPDATE', [mail], c);
    if (!u) {
      const r = await ejecutar(c, 'INSERT INTO usuarios (nombre, apellido, correo, correo_verificado_en) VALUES (?, ?, ?, UTC_TIMESTAMP())',
        [(p.given_name || p.name || mail.split('@')[0]!).slice(0, 80), (p.family_name || '').slice(0, 80), mail]);
      await ejecutar(c, 'INSERT INTO usuario_preferencias (usuario_id) VALUES (?)', [r.insertId]);
      u = { id: r.insertId, estado: 'activo' };
    } else if (!u.correo_verificado_en) {
      // Alguien pudo registrar este correo sin ser el dueño: esa clave se descarta.
      await ejecutar(c, 'UPDATE usuarios SET password_hash = NULL, correo_verificado_en = UTC_TIMESTAMP() WHERE id = ?', [u.id]);
      await ejecutar(c, 'UPDATE usuario_tokens SET usado_en = UTC_TIMESTAMP() WHERE usuario_id = ? AND usado_en IS NULL', [u.id]);
    } else if (!garantizado) {
      throw new ErrorApp(409, 'Ya hay una cuenta con ese correo. Entrá con tu clave.');
    }
    await ejecutar(c, "INSERT INTO usuario_identidades (usuario_id, proveedor, sujeto) VALUES (?, 'google', ?)", [u.id, p.sub]);
    return u;
  });
  await anotarAcceso(req, 'google', usuario.estado === 'activo' ? 'ok' : 'suspendido', mail, usuario.id);
  if (usuario.estado !== 'activo') throw new ErrorApp(403, 'La cuenta está suspendida');
  res.json(await iniciarSesion(req, res, usuario.id));
});

cuentas.post('/olvide', frenar, limitarCorreo(), async (req, res) => {
  const d = validar(z.object({ correo }), req.body);
  await escribir(req.ctx, async (c) => {
    const u = await una("SELECT id, nombre FROM usuarios WHERE correo = ? AND estado = 'activo'", [d.correo], c);
    if (u) await encolar(c, d.correo, 'restablecer_clave', { nombre: u.nombre, enlace: `/nueva-clave#${await crearToken(c, u.id, 'restablecer_clave', 1)}` });
  });
  res.status(202).json({ mensaje: 'Si ese correo tiene una cuenta, te llega un enlace para elegir una clave nueva.' });
});

async function cambiarClave(c: PoolConnection, usuario: number, nueva: string, menosSesion = 0) {
  await ejecutar(c, 'UPDATE usuarios SET password_hash = ?, correo_verificado_en = COALESCE(correo_verificado_en, UTC_TIMESTAMP()) WHERE id = ?', [await cifrarClave(nueva), usuario]);
  await ejecutar(c, 'UPDATE usuario_tokens SET usado_en = UTC_TIMESTAMP() WHERE usuario_id = ? AND usado_en IS NULL', [usuario]);
  await ejecutar(c, 'UPDATE sesiones SET revocada_en = UTC_TIMESTAMP() WHERE usuario_id = ? AND id <> ? AND revocada_en IS NULL', [usuario, menosSesion]);
  const u = await una('SELECT nombre, correo FROM usuarios WHERE id = ?', [usuario], c);
  await encolar(c, u!.correo, 'clave_cambiada', { nombre: u!.nombre, enlace: '/olvide' });
}

cuentas.post('/nueva-clave', frenar, async (req, res) => {
  const d = validar(z.object({ token: texto(100), clave }), req.body);
  await escribir(req.ctx, async (c) => cambiarClave(c, await usarToken(c, d.token, 'restablecer_clave'), d.clave));
  res.json({ mensaje: 'Listo. Ya podés entrar con tu clave nueva.' });
});

cuentas.post('/salir', async (req, res) => {
  if (req.usuario) await pool.query('UPDATE sesiones SET revocada_en = UTC_TIMESTAMP() WHERE id = ?', [req.usuario.sesionId]);
  borrarCookie(res);
  res.json({});
});

cuentas.get('/yo', async (req, res) => {
  if (!req.usuario) return void res.json({ usuario: null });
  const u = await una(
    `SELECT u.id, u.nombre, u.apellido, u.correo, u.telefono, u.password_hash IS NOT NULL AS tieneClave,
            COALESCE(p.modo_simple, 0) AS modo_simple, COALESCE(p.tamano_texto, 'normal') AS tamano_texto, COALESCE(p.recibir_correos, 1) AS recibir_correos
       FROM usuarios u LEFT JOIN usuario_preferencias p ON p.usuario_id = u.id WHERE u.id = ?`, [req.usuario.id]);
  const general = req.usuario.adminGeneral;
  const congregaciones = await filas(
    `SELECT c.id, c.nombre, c.ciudad, c.activa, c.mapa_archivo_id, r.clave AS rol, r.nombre AS rolNombre, r.nivel, m.id AS miembroId, m.rol_id, p.id AS personaId, fn_hoy(c.id) AS hoy
       FROM congregaciones c LEFT JOIN membresias m ON m.congregacion_id = c.id AND m.usuario_id = ? AND m.estado = 'activa'
       LEFT JOIN roles r ON r.id = m.rol_id LEFT JOIN personas p ON p.membresia_id = m.id
      WHERE ? OR (m.id IS NOT NULL AND c.activa = 1) ORDER BY c.nombre`, [req.usuario.id, general]);
  const todos = general ? (await filas('SELECT clave FROM permisos')).map((p) => p.clave) : [];
  for (const c of congregaciones) {
    if (general) { Object.assign(c, { rol: 'admin', rolNombre: 'Administrador general', nivel: 100, permisos: todos }); continue; }
    c.permisos = (await filas(`SELECT clave FROM permisos WHERE id IN (SELECT permiso_id FROM ${PERMISOS_DE_ROL} rp WHERE rol_id = ?)
      OR id IN (SELECT permiso_id FROM membresias_permisos WHERE membresia_id = ?)`, [c.rol_id, c.miembroId])).map((p) => p.clave);
  }
  res.json({ usuario: { ...u, adminGeneral: general }, congregaciones });
});

cuentas.patch('/yo', conSesion, async (req, res) => {
  const d = validar(z.object({
    nombre: nombreSinEnlaces(80), apellido: nombreSinEnlaces(80), telefono: opcional(30),
    modo_simple: booleano, tamano_texto: z.enum(['normal', 'grande', 'muy_grande']), recibir_correos: booleano,
  }).partial(), req.body);
  const u = req.usuario!.id;
  await escribir(req.ctx, async (c) => {
    for (const k of ['nombre', 'apellido', 'telefono'] as const) if (d[k] !== undefined) await ejecutar(c, 'UPDATE usuarios SET ?? = ? WHERE id = ?', [k, d[k], u]);
    if (d.nombre || d.apellido) {
      await ejecutar(c, `UPDATE personas p JOIN membresias m ON m.id = p.membresia_id JOIN usuarios u ON u.id = m.usuario_id
        SET p.nombre = TRIM(CONCAT(u.nombre, ' ', u.apellido)) WHERE u.id = ?`, [u]);
    }
    await ejecutar(c, 'INSERT INTO usuario_preferencias (usuario_id) VALUES (?) ON DUPLICATE KEY UPDATE usuario_id = usuario_id', [u]);
    for (const k of ['modo_simple', 'tamano_texto', 'recibir_correos'] as const) if (d[k] !== undefined) await ejecutar(c, 'UPDATE usuario_preferencias SET ?? = ? WHERE usuario_id = ?', [k, d[k], u]);
  });
  res.json({});
});

cuentas.put('/yo/clave', conSesion, frenar, async (req, res) => {
  const d = validar(z.object({ actual: z.string().max(200).optional(), clave }), req.body);
  const u = await una('SELECT password_hash FROM usuarios WHERE id = ?', [req.usuario!.id]);
  if (u!.password_hash && !await verificarClave(d.actual ?? '', u!.password_hash)) throw new ErrorApp(400, 'La clave actual no coincide');
  await escribir(req.ctx, (c) => cambiarClave(c, req.usuario!.id, d.clave, req.usuario!.sesionId));
  res.json({ mensaje: 'Clave cambiada. Cerramos las otras sesiones.' });
});

cuentas.get('/yo/sesiones', conSesion, async (req, res) => {
  res.json(await filas(`SELECT id, agente, ip, creado_en, ultimo_uso_en, id = ? AS actual FROM sesiones
    WHERE usuario_id = ? AND revocada_en IS NULL AND vence_en > UTC_TIMESTAMP() ORDER BY ultimo_uso_en DESC`, [req.usuario!.sesionId, req.usuario!.id]));
});
cuentas.delete('/yo/sesiones/:id', conSesion, async (req, res) => {
  await pool.query('UPDATE sesiones SET revocada_en = UTC_TIMESTAMP() WHERE id = ? AND usuario_id = ?', [id(req.params.id), req.usuario!.id]);
  res.json({});
});

cuentas.get('/yo/avisos', conSesion, async (req, res) => {
  res.json(await filas('SELECT id, titulo, cuerpo, enlace, leida_en, creado_en FROM notificaciones WHERE usuario_id = ? ORDER BY id DESC LIMIT 50', [req.usuario!.id]));
});
cuentas.post('/yo/avisos/leidos', conSesion, async (req, res) => {
  await pool.query('UPDATE notificaciones SET leida_en = UTC_TIMESTAMP() WHERE usuario_id = ? AND leida_en IS NULL', [req.usuario!.id]);
  res.json({});
});
