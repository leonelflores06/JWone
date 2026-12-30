import type { Request, Response } from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, openAsBlob } from 'node:fs';
import type { PoolConnection } from 'mysql2/promise';
import { ejecutar, escribir, type Fila, filas, una } from './bd.ts';
import { config } from './config.ts';
import { borrarDelDeposito, enlaceDeDescarga, subirAlDeposito } from './deposito.ts';
import { ErrorApp } from './http.ts';
import { huella } from './seguridad.ts';

const PARTE = 256 * 1024;

const OFICINA: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

/** El tipo sale del contenido, no de lo que diga el navegador. */
export function detectarTipo(b: Buffer, nombre: string): string | null {
  const ascii = (i: number, n: number) => b.toString('latin1', i, i + n);
  if (b.length < 12) return null;
  if (ascii(0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'image/webp';
  if (ascii(0, 5) === '%PDF-') return 'application/pdf';
  if (ascii(4, 4) === 'ftyp') return 'video/mp4';
  if (ascii(0, 3) === 'ID3' || (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0)) return 'audio/mpeg';
  if (ascii(0, 4) === 'PK\x03\x04') return OFICINA[nombre.toLowerCase().split('.').pop()!] ?? 'application/zip';
  return null;
}
const IMAGENES = ['image/png', 'image/jpeg', 'image/webp'];
const PERMITIDOS = {
  mapa: IMAGENES,
  territorio: [...IMAGENES, 'application/pdf'],
  anuncio: [...IMAGENES, 'application/pdf'],
};

/** Multer entrega el nombre en latin1; se quitan rutas y caracteres de control. */
const limpiarNombre = (n: string) => Buffer.from(n, 'latin1').toString('utf8').replace(/^.*[\\/]/, '').replace(/[\x00-\x1f\x7f"]/g, '').slice(-200) || 'archivo';

async function revisarCuota(congregacion: number, tamano: number, c?: PoolConnection) {
  // El material que se quitó ya no está en la nube, así que no ocupa.
  const { usado } = (await una(`SELECT COALESCE(SUM(a.tamano), 0) AS usado FROM archivos a WHERE a.congregacion_id = ? AND NOT (a.uso = 'material'
    AND NOT EXISTS (SELECT 1 FROM reunion_materiales m WHERE m.archivo_id = a.id AND m.activo = 1) AND NOT EXISTS (SELECT 1 FROM archivos_partes p WHERE p.archivo_id = a.id))`, [congregacion], c))!;
  if (Number(usado) + tamano > config.cuotaArchivos) throw new ErrorApp(409, 'La congregación llegó al límite de espacio para archivos. Quitá material de reuniones pasadas o avisale al administrador.');
}
async function registrar(c: PoolConnection, congregacion: number, usuario: number, uso: string, a: Datos) {
  return (await ejecutar(c, 'INSERT INTO archivos (congregacion_id, uso, nombre, mime, tamano, sha256, subido_por) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [congregacion, uso, a.nombre, a.mime, a.tamano, a.sha256, usuario])).insertId;
}
async function guardarEnBase(c: PoolConnection, id: number, datos: Blob) {
  for (let i = 0; i * PARTE < datos.size; i++) {
    await c.execute('INSERT INTO archivos_partes (archivo_id, numero, datos) VALUES (?, ?, ?)', [id, i, Buffer.from(await datos.slice(i * PARTE, (i + 1) * PARTE).arrayBuffer())]);
  }
}

export async function guardarArchivo(c: PoolConnection, congregacion: number, usuario: number, uso: keyof typeof PERMITIDOS, f: Express.Multer.File | undefined) {
  if (!f) throw new ErrorApp(400, 'Elegí un archivo');
  const nombre = limpiarNombre(f.originalname), mime = detectarTipo(f.buffer, nombre);
  if (!mime || !PERMITIDOS[uso].includes(mime)) throw new ErrorApp(400, uso === 'mapa' ? 'La foto tiene que ser JPG, PNG o WebP' : 'Ese tipo de archivo no se admite');
  await revisarCuota(congregacion, f.size, c);
  const id = await registrar(c, congregacion, usuario, uso, { nombre, mime, tamano: f.size, sha256: huella(f.buffer) });
  await guardarEnBase(c, id, new Blob([new Uint8Array(f.buffer)]));
  return id;
}

// ---------- Material de sonido: de cualquier tipo, en la nube ----------
interface Datos { nombre: string; mime: string; tamano: number; sha256: string }
const EN_BASE = 'archivos_partes';
/** Cada paso queda en `archivos_movimientos`, que no se puede modificar. Si no se puede anotar, no se hace. */
async function anotarMovimiento(req: Request, reunion: number, movimiento: string, a: Datos, archivoId: number | null, ruta: string, c?: PoolConnection) {
  const anotar = (x: PoolConnection) => ejecutar(x, `INSERT INTO archivos_movimientos (congregacion_id, reunion_id, archivo_id, movimiento, destino, ruta, nombre, mime, tamano, sha256, usuario_id, ip, peticion)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [req.miembro!.congregacion, reunion, archivoId, movimiento, ruta === EN_BASE ? 'base' : 'nube', ruta, a.nombre, a.mime, a.tamano, a.sha256, req.usuario!.id, req.ctx.ip ?? null, req.ctx.peticion ?? null]);
  await (c ? anotar(c) : escribir(req.ctx, anotar));
}
/** Dónde quedó cada archivo lo dice su subida. */
const rutaEnLaNube = async (archivoId: number): Promise<string | undefined> =>
  (await una("SELECT ruta FROM archivos_movimientos WHERE archivo_id = ? AND movimiento = 'subida' AND destino = 'nube'", [archivoId]))?.ruta;

/** Sube el archivo antes de abrir la transacción, para no dejar la base esperando. Devuelve cómo anotarlo, o descartarlo si algo falla. */
export async function prepararMaterial(req: Request, reunion: number, f: Express.Multer.File) {
  const congregacion = req.miembro!.congregacion;
  if (!f.size) throw new ErrorApp(400, 'El archivo está vacío');
  await revisarCuota(congregacion, f.size);
  const nombre = limpiarNombre(f.originalname), datos = await openAsBlob(f.path), suma = createHash('sha256');
  for await (const parte of createReadStream(f.path)) suma.update(parte);
  const mime = detectarTipo(Buffer.from(await datos.slice(0, 64).arrayBuffer()), nombre) ?? 'application/octet-stream';
  const a = { nombre, mime, tamano: f.size, sha256: suma.digest('hex') };
  // Cada subida tiene su propio lugar: borrar una nunca toca otra, aunque el contenido sea el mismo.
  const ruta = config.deposito ? `material/${congregacion}/${randomUUID()}` : EN_BASE;
  const descartar = async () => {
    if (ruta === EN_BASE) return;
    await borrarDelDeposito(ruta).catch(() => {});
    await anotarMovimiento(req, reunion, 'subida_fallida', a, null, ruta);
  };
  if (ruta !== EN_BASE) {
    await anotarMovimiento(req, reunion, 'subida_iniciada', a, null, ruta);
    try { await subirAlDeposito(ruta, datos); } catch (e) { await descartar(); throw e; }
  }
  return {
    nombre, descartar,
    async anotar(c: PoolConnection) {
      // De a una por congregación: dos subidas juntas no pueden pasarse del límite.
      await c.query('SELECT id FROM congregaciones WHERE id = ? FOR UPDATE', [congregacion]);
      await revisarCuota(congregacion, f.size, c);
      const id = await registrar(c, congregacion, req.usuario!.id, 'material', a);
      if (ruta === EN_BASE) await guardarEnBase(c, id, datos);
      await anotarMovimiento(req, reunion, 'subida', a, id, ruta, c);
      return id;
    },
  };
}

/** Anota la baja junto con el cambio en la base. Devuelve cómo borrarlo de la nube, para hacerlo cuando ya quedó firme. */
export async function quitarMaterial(req: Request, reunion: number, archivoId: number, c: PoolConnection) {
  const a = await una('SELECT nombre, mime, tamano, sha256 FROM archivos WHERE id = ? AND congregacion_id = ?', [archivoId, req.miembro!.congregacion], c) as unknown as Datos;
  const ruta = await rutaEnLaNube(archivoId) ?? EN_BASE;
  await anotarMovimiento(req, reunion, 'borrado', a, archivoId, ruta, c);
  return async () => {
    if (ruta === EN_BASE || !config.deposito) return;
    // Si falla queda ocupando lugar, pero nadie lo puede bajar.
    await borrarDelDeposito(ruta).catch(() => anotarMovimiento(req, reunion, 'borrado_fallido', a, archivoId, ruta));
  };
}

export async function enviarMaterial(req: Request, res: Response, reunion: number, a: Fila) {
  const ruta = await rutaEnLaNube(a.id);
  if (ruta && !config.deposito) throw new ErrorApp(503, 'Los archivos no están disponibles en este momento');
  await anotarMovimiento(req, reunion, 'descarga', a as unknown as Datos, a.id, ruta ?? EN_BASE);
  if (!ruta) return enviarArchivo(res, { ...a, mime: 'application/octet-stream' }, 'no-store');
  res.set('Referrer-Policy', 'no-referrer').redirect(302, enlaceDeDescarga(ruta, a.nombre));
}

export async function enviarArchivo(res: Response, a: Fila, cache = 'private, max-age=86400') {
  const verEnPantalla = IMAGENES.includes(a.mime) || ['application/pdf', 'video/mp4', 'audio/mpeg'].includes(a.mime);
  res.set({
    'Content-Type': a.mime, 'Content-Length': String(a.tamano), 'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': `${verEnPantalla ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.nombre)}`,
    'Cache-Control': cache, 'Cross-Origin-Resource-Policy': 'same-origin',
    ...(a.mime === 'application/pdf' ? {} : { 'Content-Security-Policy': "default-src 'none'; sandbox" }),
  });
  const partes = await filas('SELECT datos FROM archivos_partes WHERE archivo_id = ? ORDER BY numero', [a.id]);
  for (const p of partes) res.write(p.datos);
  res.end();
}
