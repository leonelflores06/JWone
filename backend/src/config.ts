import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const raiz = join(import.meta.dirname, '..');
if (existsSync(join(raiz, '.env'))) process.loadEnvFile(join(raiz, '.env'));

const e = process.env;
function obligatoria(nombre: string) {
  const v = e[nombre];
  if (!v) throw new Error(`Falta ${nombre} en .env`);
  return v;
}

export const produccion = e.NODE_ENV === 'production';
export const config = {
  puerto: Number(e.PUERTO || 3000),
  urlWeb: (e.URL_WEB || 'http://localhost:5173').replace(/\/$/, ''),
  /** Front compilado, para servir todo desde acá. Si la carpeta no existe, el back atiende solo /api. */
  carpetaWeb: resolve(raiz, e.CARPETA_WEB || '../frontend/dist'),
  proxies: Number(e.PROXIES_CONFIABLES || 0),
  limitePorIp: Number(e.LIMITE_POR_IP || 100),
  bd: {
    host: obligatoria('DB_HOST'), port: Number(e.DB_PUERTO || 3306), database: obligatoria('DB_NOMBRE'),
    user: obligatoria('DB_USUARIO'), password: obligatoria('DB_CLAVE'), ssl: e.DB_SSL === 'si',
  },
  googleClientId: e.GOOGLE_CLIENT_ID || null,
  smtp: e.SMTP_HOST ? {
    host: e.SMTP_HOST, port: Number(e.SMTP_PUERTO || 587), secure: e.SMTP_PUERTO === '465',
    requireTLS: e.SMTP_PUERTO !== '465', auth: { user: e.SMTP_USUARIO || '', pass: e.SMTP_CLAVE || '' },
  } : null,
  /** Bandeja con los correos sin enviar. Muestra enlaces de cuentas: solo para una computadora propia. */
  correosPrueba: e.CORREOS_PRUEBA === 'si' && !e.SMTP_HOST && !produccion,
  cuotaArchivos: Number(e.CUOTA_ARCHIVOS_MB || 2048) * 1024 * 1024,
  correoDesde: e.CORREO_DESDE || 'Congregación <no-responder@localhost>',
};
if (produccion && !config.smtp) throw new Error('En producción hace falta configurar SMTP_HOST');
