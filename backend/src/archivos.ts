import type { Response } from 'express';
import type { PoolConnection } from 'mysql2/promise';
import { ejecutar, type Fila, filas, una } from './bd.ts';
import { config } from './config.ts';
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
  material: null, // cualquiera de los que se reconocen
};

export async function guardarArchivo(c: PoolConnection, congregacion: number, usuario: number, uso: keyof typeof PERMITIDOS, f: Express.Multer.File | undefined) {
  if (!f) throw new ErrorApp(400, 'Elegí un archivo');
  // Multer entrega el nombre en latin1; se quitan rutas y caracteres de control.
  const nombre = Buffer.from(f.originalname, 'latin1').toString('utf8').replace(/^.*[\\/]/, '').replace(/[\x00-\x1f\x7f"]/g, '').slice(-200) || 'archivo';
  const mime = detectarTipo(f.buffer, nombre);
  const permitidos = PERMITIDOS[uso];
  if (!mime || (permitidos && !permitidos.includes(mime))) {
    throw new ErrorApp(400, uso === 'mapa' ? 'La foto tiene que ser JPG, PNG o WebP' : 'Ese tipo de archivo no se admite');
  }
  const { usado } = (await una('SELECT COALESCE(SUM(tamano), 0) AS usado FROM archivos WHERE congregacion_id = ?', [congregacion], c))!;
  if (Number(usado) + f.size > config.cuotaArchivos) throw new ErrorApp(409, 'La congregación llegó al límite de espacio para archivos. Avisale al administrador.');
  const { insertId } = await ejecutar(c,
    'INSERT INTO archivos (congregacion_id, uso, nombre, mime, tamano, sha256, subido_por) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [congregacion, uso, nombre, mime, f.size, huella(f.buffer), usuario]);
  for (let i = 0; i * PARTE < f.size; i++) {
    await c.execute('INSERT INTO archivos_partes (archivo_id, numero, datos) VALUES (?, ?, ?)', [insertId, i, f.buffer.subarray(i * PARTE, (i + 1) * PARTE)]);
  }
  return insertId;
}

export async function enviarArchivo(res: Response, a: Fila) {
  const verEnPantalla = IMAGENES.includes(a.mime) || ['application/pdf', 'video/mp4', 'audio/mpeg'].includes(a.mime);
  res.set({
    'Content-Type': a.mime, 'Content-Length': String(a.tamano), 'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': `${verEnPantalla ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.nombre)}`,
    'Cache-Control': 'private, max-age=86400', 'Cross-Origin-Resource-Policy': 'same-origin',
    ...(a.mime === 'application/pdf' ? {} : { 'Content-Security-Policy': "default-src 'none'; sandbox" }),
  });
  const partes = await filas('SELECT datos FROM archivos_partes WHERE archivo_id = ? ORDER BY numero', [a.id]);
  for (const p of partes) res.write(p.datos);
  res.end();
}
