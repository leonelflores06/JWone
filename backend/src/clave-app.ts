import { createHmac } from 'node:crypto';

/**
 * Clave del usuario con el que entra la app. Sin DB_CLAVE se deriva de la de administración:
 * así, en un servidor, hay una sola clave que cuidar y la app igual entra con permisos limitados.
 */
export function claveApp() {
  const { DB_CLAVE, DB_ADMIN_CLAVE } = process.env;
  return DB_CLAVE || (DB_ADMIN_CLAVE ? createHmac('sha256', DB_ADMIN_CLAVE).update('jw:usuario-app').digest('hex') : undefined);
}
