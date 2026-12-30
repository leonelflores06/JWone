import { createHash, createHmac } from 'node:crypto';
import { config } from './config.ts';
import { ErrorApp } from './http.ts';

/* Carpeta privada en la nube (bucket compatible con S3). Cada pedido va firmado y vence solo;
   sin la firma, el bucket no entrega nada. */

export interface Deposito { nombre: string; servidor: string; region: string; id: string; clave: string }
const hmac = (clave: string | Buffer, texto: string) => createHmac('sha256', clave).update(texto).digest();
const codificar = (t: string) => encodeURIComponent(t).replace(/[!'()*]/g, (x) => `%${x.charCodeAt(0).toString(16).toUpperCase()}`);

/** Enlace firmado (AWS Signature v4) para una sola operación sobre un solo archivo. */
export function firmar(d: Deposito, metodo: 'GET' | 'PUT' | 'DELETE', ruta: string, segundos: number, extra: Record<string, string> = {}, ahora = new Date()) {
  const base = new URL(d.servidor), host = `${d.nombre}.${base.host}`;
  const momento = ahora.toISOString().replace(/[-:]|\.\d{3}/g, ''), dia = momento.slice(0, 8), alcance = `${dia}/${d.region}/s3/aws4_request`;
  const datos = Object.entries({
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256', 'X-Amz-Credential': `${d.id}/${alcance}`, 'X-Amz-Date': momento,
    'X-Amz-Expires': String(segundos), 'X-Amz-SignedHeaders': 'host', ...extra,
  }).map(([k, v]) => `${codificar(k)}=${codificar(v)}`).sort().join('&');
  const camino = `/${ruta.split('/').map(codificar).join('/')}`;
  const pedido = [metodo, camino, datos, `host:${host}`, '', 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const llave = ['s3', 'aws4_request'].reduce((k, t) => hmac(k, t), hmac(hmac(`AWS4${d.clave}`, dia), d.region));
  const firma = hmac(llave, ['AWS4-HMAC-SHA256', momento, alcance, createHash('sha256').update(pedido).digest('hex')].join('\n')).toString('hex');
  return `${base.protocol}//${host}${camino}?${datos}&X-Amz-Signature=${firma}`;
}

async function operar(metodo: 'PUT' | 'DELETE', ruta: string, cuerpo?: Blob) {
  // El error nunca incluye el enlace: lleva la firma.
  const estado = await fetch(firmar(config.deposito!, metodo, ruta, 900), { method: metodo, body: cuerpo, redirect: 'error', signal: AbortSignal.timeout(600_000) })
    .then(async (r) => { await r.body?.cancel(); return r.ok ? 0 : r.status; }, () => -1);
  if (!estado) return;
  console.error(`Depósito de archivos: ${metodo} falló (${estado === -1 ? 'sin conexión' : estado})`);
  throw new ErrorApp(502, 'No se pudo guardar el cambio en la nube. Probá de nuevo en unos minutos.');
}
export const subirAlDeposito = (ruta: string, cuerpo: Blob) => operar('PUT', ruta, cuerpo);
export const borrarDelDeposito = (ruta: string) => operar('DELETE', ruta);
/** Vence en un minuto: alcanza para empezar a bajarlo. Siempre se descarga, nunca se abre como página. */
export const enlaceDeDescarga = (ruta: string, nombre: string) => firmar(config.deposito!, 'GET', ruta, 60, {
  'response-content-type': 'application/octet-stream', 'response-content-disposition': `attachment; filename*=UTF-8''${codificar(nombre)}`,
});
