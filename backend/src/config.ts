import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { claveApp } from './clave-app.ts';

export const raiz = join(import.meta.dirname, '..');
if (existsSync(join(raiz, '.env'))) process.loadEnvFile(join(raiz, '.env'));

const e = process.env;
/** Las cinco variables van juntas: con alguna suelta es un error de configuración, no "sin depósito". */
function leerDeposito() {
  const [nombre, servidor, region, id, clave] = ['AWS_S3_BUCKET_NAME', 'AWS_ENDPOINT_URL', 'AWS_DEFAULT_REGION', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY'].map((n) => e[n]?.trim() ?? '') as [string, string, string, string, string];
  if (!nombre && !id && !clave) return null;
  if (!nombre || !region || !id || !clave || !servidor.startsWith('https://')) throw new Error('El depósito de archivos está a medio configurar: revisá las variables AWS_* (AWS_ENDPOINT_URL va con https://)');
  return { nombre, servidor, region, id, clave };
}
function obligatoria(nombre: string) {
  const v = e[nombre];
  if (!v) throw new Error(`Falta ${nombre} en .env`);
  return v;
}

export const produccion = e.NODE_ENV === 'production';
const deposito = leerDeposito();
export const config = {
  puerto: Number(e.PUERTO || e.PORT || 3000),
  urlWeb: (e.URL_WEB || 'http://localhost:5173').replace(/\/$/, ''),
  /** Front compilado, para servir todo desde acá. Si la carpeta no existe, el back atiende solo /api. */
  carpetaWeb: resolve(raiz, e.CARPETA_WEB || '../frontend/dist'),
  proxies: Number(e.PROXIES_CONFIABLES || 0),
  limitePorIp: Number(e.LIMITE_POR_IP || 100),
  bd: {
    host: obligatoria('DB_HOST'), port: Number(e.DB_PUERTO || 3306), database: obligatoria('DB_NOMBRE'),
    user: obligatoria('DB_USUARIO'), password: claveApp() ?? obligatoria('DB_CLAVE'), ssl: e.DB_SSL === 'si',
  },
  googleClientId: e.GOOGLE_CLIENT_ID || null,
  smtp: e.SMTP_HOST ? {
    host: e.SMTP_HOST, port: Number(e.SMTP_PUERTO || 587), secure: e.SMTP_PUERTO === '465',
    requireTLS: e.SMTP_PUERTO !== '465', auth: { user: e.SMTP_USUARIO || '', pass: e.SMTP_CLAVE || '' },
  } : null,
  /** Envío por HTTPS, para los servidores que bloquean SMTP. Tiene prioridad. */
  brevoClave: e.BREVO_CLAVE?.trim() || null,
  /** Bandeja con los correos sin enviar. Muestra enlaces de cuentas: solo para una computadora propia. */
  correosPrueba: e.CORREOS_PRUEBA === 'si' && !e.SMTP_HOST && !e.BREVO_CLAVE && !produccion,
  /** Carpeta en la nube para el material de sonido. Sin ella se guarda en la base, con un tope menor para no llenarla. */
  deposito,
  maximoMaterial: (deposito ? 200 : 25) * 1024 * 1024,
  cuotaArchivos: Number(e.CUOTA_ARCHIVOS_MB || 2048) * 1024 * 1024,
  /** Correos de quienes administran todas las congregaciones. Solo se define acá: ninguna pantalla puede dar este poder. */
  adminsGenerales: new Set((e.ADMINS_GENERALES || '').toLowerCase().split(/[\s,;]+/).filter(Boolean)),
  correoDesde: e.CORREO_DESDE || 'Congregación <no-responder@localhost>',
};
if (produccion && !config.urlWeb.startsWith('https://')) throw new Error('En producción URL_WEB tiene que empezar con https://: va en los enlaces de los correos');
// Se revisa acá porque fetch mostraría la clave en su mensaje de error.
if (config.brevoClave && !/^[\x21-\x7e]+$/.test(config.brevoClave)) throw new Error('BREVO_CLAVE tiene espacios o caracteres que no corresponden');
/** Sin esto en producción los correos esperan en la cola: salen cuando se configure. */
export const enviaCorreos = !!(config.brevoClave || config.smtp);
