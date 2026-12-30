// Corre en un hilo aparte (ver abrir en excel.ts): si un archivo malicioso agota la memoria, cae solo este hilo.
import { parentPort, workerData } from 'node:worker_threads';
import { crc32, inflateRawSync } from 'node:zlib';
import leerExcel from 'read-excel-file/node';

const MAX_DESCOMPRIMIDO = 40 * 1024 * 1024;
const MAX_FILAS = 5000, MAX_COLUMNAS = 100, MAX_TEXTO = 1000;

/** Rearma el zip con lo que contiene de verdad. Los tamaños que declara el archivo no son confiables. */
function rearmar(b: Buffer) {
  const fin = b.lastIndexOf('PK\x05\x06', b.length, 'latin1');
  const cantidad = fin < 0 ? 0 : b.readUInt16LE(fin + 10);
  if (!cantidad || cantidad > 500) throw new Error('índice inválido');
  const locales: Buffer[] = [], indice: Buffer[] = [];
  let p = b.readUInt32LE(fin + 16), libre = MAX_DESCOMPRIMIDO, lugar = 0;
  for (let i = 0; i < cantidad; i++) {
    if (b.readUInt32LE(p) !== 0x02014b50) throw new Error('índice inválido');
    const metodo = b.readUInt16LE(p + 10), comprimido = b.readUInt32LE(p + 20), largo = b.readUInt16LE(p + 28), local = b.readUInt32LE(p + 42);
    const nombre = b.subarray(p + 46, p + 46 + largo);
    const inicio = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
    const crudo = b.subarray(inicio, inicio + comprimido);
    // Las imágenes no se necesitan.
    const datos = nombre.includes('media/') ? Buffer.alloc(0) : metodo === 8 ? inflateRawSync(crudo, { maxOutputLength: Math.max(1, libre) }) : metodo === 0 ? crudo : null;
    if (!datos || (libre -= datos.length) < 0) throw new Error('demasiado grande');
    const cab = Buffer.alloc(30);
    cab.writeUInt32LE(0x04034b50, 0); cab.writeUInt16LE(20, 4); cab.writeUInt16LE(0x800, 6); cab.writeUInt16LE(0x21, 12);
    cab.writeUInt32LE(crc32(datos), 14); cab.writeUInt32LE(datos.length, 18); cab.writeUInt32LE(datos.length, 22); cab.writeUInt16LE(nombre.length, 26);
    const ent = Buffer.alloc(46);
    ent.writeUInt32LE(0x02014b50, 0); ent.writeUInt16LE(20, 4); cab.copy(ent, 6, 4, 30); ent.writeUInt32LE(lugar, 42);
    locales.push(cab, nombre, datos); indice.push(ent, nombre);
    lugar += 30 + nombre.length + datos.length;
    p += 46 + largo + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  const centro = Buffer.concat(indice), cierre = Buffer.alloc(22);
  cierre.writeUInt32LE(0x06054b50, 0); cierre.writeUInt16LE(cantidad, 8); cierre.writeUInt16LE(cantidad, 10);
  cierre.writeUInt32LE(centro.length, 12); cierre.writeUInt32LE(lugar, 16);
  return Buffer.concat([...locales, centro, cierre]);
}

let respuesta: unknown;
try {
  const hojas = (await leerExcel(rearmar(Buffer.from(workerData)) as any)) as any as { sheet: string; data: unknown[][] }[];
  const grande = hojas.reduce((n, h) => n + h.data.length, 0) > MAX_FILAS || hojas.some((h) => h.data.some((f) => f.length > MAX_COLUMNAS));
  respuesta = grande ? { grande } : {
    hojas: hojas.map((h) => ({ sheet: h.sheet, data: h.data.map((f) => f.map((v) => (typeof v === 'string' ? v.slice(0, MAX_TEXTO) : v))) })),
  };
} catch { respuesta = {}; }
parentPort!.postMessage(respuesta);
