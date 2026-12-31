import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import multer from 'multer';
import { randomUUID } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { z } from 'zod';
import { type Contexto, filas, pool, una } from './bd.ts';
import { config, produccion } from './config.ts';
import { huella, nuevoToken } from './seguridad.ts';

export class ErrorApp extends Error {
  estado: number;
  codigo?: string;
  constructor(estado: number, mensaje: string, codigo?: string) { super(mensaje); this.estado = estado; this.codigo = codigo; }
}
export const noExiste = (que = 'Eso') => new ErrorApp(404, `${que} no existe o no está disponible`);

export interface Usuario { id: number; nombre: string; apellido: string; correo: string; sesionId: number; adminGeneral: boolean }
export interface Miembro { id: number | null; congregacion: number; rol: string; nivel: number; permisos: Set<string>; personaId: number | null }
declare global {
  namespace Express {
    interface Request { usuario?: Usuario; miembro?: Miembro; ctx: Contexto }
  }
}

export const DIAS_SESION = 60;
const COOKIE = produccion ? '__Host-jw_sesion' : 'jw_sesion';
const opcionesCookie = { httpOnly: true, sameSite: 'lax', secure: produccion, path: '/' } as const;

export function contexto(req: Request, _res: Response, next: NextFunction) {
  req.ctx = { ip: req.ip ?? null, peticion: randomUUID() };
  next();
}

function leerCookie(req: Request) {
  for (const parte of (req.headers.cookie ?? '').split(';')) {
    const i = parte.indexOf('=');
    if (i > 0 && parte.slice(0, i).trim() === COOKIE) return parte.slice(i + 1).trim();
  }
}

/** La web usa cookie; la futura app móvil, "Authorization: Bearer". */
export async function sesion(req: Request, _res: Response, next: NextFunction) {
  const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
  const token = bearer ?? leerCookie(req);
  // Otro sitio no puede mandar este encabezado sin permiso CORS, que no damos: frena CSRF.
  if (!bearer && !['GET', 'HEAD'].includes(req.method) && req.headers['x-jw'] !== '1') {
    throw new ErrorApp(403, 'Pedido no permitido');
  }
  if (token) {
    const u = await una(
      `SELECT s.id AS sesionId, u.id, u.nombre, u.apellido, u.correo, u.correo_verificado_en IS NOT NULL AS confirmado, s.ultimo_uso_en < UTC_TIMESTAMP() - INTERVAL 10 MINUTE AS vieja
         FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id
        WHERE s.token_hash = ? AND s.revocada_en IS NULL AND s.vence_en > UTC_TIMESTAMP() AND u.estado = 'activo'`, [huella(token)]);
    if (u) {
      req.usuario = { id: u.id, nombre: u.nombre, apellido: u.apellido, correo: u.correo, sesionId: u.sesionId, adminGeneral: !!u.confirmado && config.adminsGenerales.has(u.correo.toLowerCase()) };
      req.ctx.usuario = u.id;
      if (u.vieja) {
        await pool.query('UPDATE sesiones SET ultimo_uso_en = UTC_TIMESTAMP() WHERE id = ?', [u.sesionId]);
        await pool.query('UPDATE usuarios SET ultimo_acceso_en = UTC_TIMESTAMP() WHERE id = ?', [u.id]);
      }
    }
  }
  next();
}

export async function iniciarSesion(req: Request, res: Response, usuarioId: number) {
  const token = nuevoToken();
  await pool.query(
    'INSERT INTO sesiones (usuario_id, token_hash, agente, ip, vence_en) VALUES (?, ?, ?, ?, UTC_TIMESTAMP() + INTERVAL ? DAY)',
    [usuarioId, huella(token), (req.headers['user-agent'] ?? '').slice(0, 255), req.ip ?? null, DIAS_SESION]);
  await pool.query('UPDATE usuarios SET ultimo_acceso_en = UTC_TIMESTAMP() WHERE id = ?', [usuarioId]);
  if (req.headers['x-cliente'] === 'movil') return { token };
  res.cookie(COOKIE, token, { ...opcionesCookie, maxAge: DIAS_SESION * 86_400_000 });
  return {};
}
export const borrarCookie = (res: Response) => res.clearCookie(COOKIE, opcionesCookie);

export function conSesion(req: Request, _res: Response, next: NextFunction) {
  if (!req.usuario) throw new ErrorApp(401, 'Tenés que iniciar sesión', 'sin_sesion');
  next();
}

export function conAdminGeneral(req: Request, _res: Response, next: NextFunction) {
  if (!req.usuario?.adminGeneral) throw new ErrorApp(404, 'Esa dirección no existe');
  next();
}

/** Permisos de cada rol. El material de sonido lo cargan de anciano para arriba; a otro se lo puede dar el administrador como excepción. */
export const PERMISOS_DE_ROL = `(SELECT rp.rol_id, rp.permiso_id FROM roles_permisos rp JOIN roles r ON r.id = rp.rol_id JOIN permisos p ON p.id = rp.permiso_id
  WHERE p.clave <> 'materiales.gestionar' OR r.nivel >= 40)`;

/** Carga la membresía. Quien no es miembro recibe 404: no se revela qué congregaciones existen. El administrador general entra a todas. */
export async function conCongregacion(req: Request, _res: Response, next: NextFunction) {
  const congregacion = id(req.params.cong);
  const general = req.usuario!.adminGeneral;
  const m = await una(
    `SELECT m.id, r.clave AS rol, r.nivel, m.rol_id, p.id AS personaId
       FROM congregaciones c LEFT JOIN membresias m ON m.congregacion_id = c.id AND m.usuario_id = ? AND m.estado = 'activa'
       LEFT JOIN roles r ON r.id = m.rol_id LEFT JOIN personas p ON p.membresia_id = m.id
      WHERE c.id = ? AND (? OR (m.id IS NOT NULL AND c.activa = 1))`, [req.usuario!.id, congregacion, general]);
  if (!m) throw noExiste('La congregación');
  const permisos = general ? await filas('SELECT clave FROM permisos') : await filas(
    `SELECT p.clave FROM permisos p WHERE p.id IN (SELECT permiso_id FROM ${PERMISOS_DE_ROL} rp WHERE rol_id = ?)
        OR p.id IN (SELECT permiso_id FROM membresias_permisos WHERE membresia_id = ?)`, [m.rol_id, m.id]);
  req.miembro = { id: m.id, congregacion, rol: general ? 'admin' : m.rol, nivel: general ? 100 : m.nivel, personaId: m.personaId, permisos: new Set(permisos.map((p) => p.clave)) };
  req.ctx.congregacion = congregacion;
  next();
}

export function exigir(req: Request, permiso: string) {
  if (!req.miembro!.permisos.has(permiso)) throw new ErrorApp(403, 'No tenés permiso para hacer esto');
}
/** Qué permiso hace falta para asignar en cada área: 1 sonido, 2 reunión, 3 acomodadores, 4 limpieza. */
export const AREA_PERMISO: Record<number, string> = { 1: 'asignaciones.sonido', 2: 'asignaciones.reunion', 3: 'asignaciones.acomodadores', 4: 'limpieza.gestionar' };
export const permiso = (clave: string) => (req: Request, _res: Response, next: NextFunction) => { exigir(req, clave); next(); };

export function id(v: unknown): number {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n <= 0) throw noExiste();
  return n;
}
export function validar<T extends z.ZodType>(esquema: T, datos: unknown): z.output<T> {
  const r = esquema.safeParse(datos ?? {});
  if (r.success) return r.data;
  const p = r.error.issues[0]!;
  throw new ErrorApp(400, p.code === 'custom' || /[áéíóú¿ ]/.test(p.message) && !/^(Invalid|Too|Expected|Unrecognized)/.test(p.message)
    ? p.message : `Revisá el campo "${p.path.join('.')}"`);
}

// Piezas de validación compartidas
export const texto = (max: number) => z.string().trim().min(1, 'Completá los campos obligatorios').max(max);
/** Los nombres salen en correos: sin enlaces, para que nadie los use para mandar publicidad o engaños. */
export const nombreSinEnlaces = (max: number) => texto(max).refine((v) => !/:\/\/|www\.|\w\.(com|net|org|info|xyz|top|app|io)\b|\.\w{2,}\//i.test(v), 'El nombre no puede tener enlaces');
export const opcional = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
export const fecha = z.iso.date('La fecha no es válida');
export const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:00)?$/, 'La hora no es válida');
export const idOpcional = z.number().int().positive().nullish().transform((v) => v ?? null);
export const booleano = z.boolean().transform((v) => (v ? 1 : 0));

export const TAMANO_MAXIMO = 25 * 1024 * 1024;

/** Por IP es amplio, porque en el salón muchos comparten el wifi. */
export const limitar = (maximo = config.limitePorIp, minutos = 15, clave?: (req: Request) => string) => rateLimit({
  windowMs: minutos * 60_000, limit: maximo, standardHeaders: true, legacyHeaders: false,
  ...(clave ? { keyGenerator: clave } : {}),
  message: { error: 'Demasiados intentos. Esperá unos minutos y probá de nuevo.' },
});
const enCadena = (uno: RequestHandler, dos: RequestHandler): RequestHandler => (req, res, next) => { void uno(req, res, (e?: unknown) => (e ? next(e) : void dos(req, res, next))); };
const correoPedido = (req: Request) => String(req.body?.correo ?? '').trim().toLowerCase().slice(0, 190);
/** Estricto por correo y conexión. El tope general es más alto, para que nadie pueda bloquear la cuenta de otro con pocos intentos. */
export const limitarCorreo = () => enCadena(
  limitar(10, 15, (req) => `${correoPedido(req)}|${ipKeyGenerator(req.ip ?? '')}`),
  limitar(50, 15, correoPedido),
);
const recibir = multer({ storage: multer.memoryStorage(), limits: { fileSize: TAMANO_MAXIMO, files: 1, fields: 10, fieldSize: 20_000 } }).single('archivo');
/** Va siempre después de revisar el permiso: el archivo se recibe en memoria. */
export const subir = enCadena(limitar(), recibir);


const recibirMaterial = multer({ storage: multer.diskStorage({ destination: tmpdir() }), limits: { fileSize: config.maximoMaterial, files: 1, fields: 10, fieldSize: 20_000 } }).single('archivo');
let subiendo = 0;
/** El material puede pesar mucho: pasa por el disco, de a pocos a la vez, y la copia se borra al terminar. */
export const subirMaterial = enCadena(limitar(), (req, res, next) => {
  if (res.closed) return; // ya cortó: su cierre no va a volver a avisar y el lugar quedaría tomado
  if (subiendo >= 3) throw new ErrorApp(503, 'Hay otros archivos subiendo. Probá de nuevo en un minuto.');
  subiendo++;
  res.once('close', () => { subiendo--; if (req.file) void unlink(req.file.path).catch(() => {}); });
  void recibirMaterial(req, res, (e?: any) => next(e?.code === 'LIMIT_FILE_SIZE' ? new ErrorApp(400, `El archivo supera los ${config.maximoMaterial / 1024 / 1024} MB`) : e));
});

export function manejarErrores(e: any, req: Request, res: Response, next: NextFunction) {
  if (res.headersSent) return next(e);
  if (e instanceof ErrorApp) return void res.status(e.estado).json({ error: e.message, codigo: e.codigo });
  if (e?.sqlState === '45000') return void res.status(409).json({ error: e.sqlMessage });
  if (e instanceof multer.MulterError) {
    return void res.status(400).json({ error: e.code === 'LIMIT_FILE_SIZE' ? 'El archivo supera los 25 MB' : 'No se pudo recibir el archivo' });
  }
  if (e?.type === 'entity.parse.failed' || e?.type === 'entity.too.large') return void res.status(400).json({ error: 'El pedido no es válido' });
  console.error(`[${req.ctx?.peticion}] ${req.method} ${req.path}`, e);
  res.status(500).json({ error: 'Algo falló de nuestro lado. Probá de nuevo.', peticion: req.ctx?.peticion });
}
