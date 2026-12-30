// Prepara .env la primera vez, con claves propias de esta máquina.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';

export const raiz = join(import.meta.dirname, '..');
const ruta = join(raiz, '.env');

export function cargarEntorno() {
  if (!existsSync(ruta)) {
    if (process.env.NODE_ENV === 'production') return; // en un servidor viene en variables de entorno
    const clave = () => randomBytes(18).toString('hex');
    writeFileSync(ruta, readFileSync(join(raiz, '.env.example'), 'utf8')
      .replace('DB_ADMIN_CLAVE=', `DB_ADMIN_CLAVE=${clave()}`)
      .replace('DB_CLAVE=', `DB_CLAVE=${clave()}`));
    console.log('Se creó .env con claves nuevas.');
  }
  process.loadEnvFile(ruta);
}
