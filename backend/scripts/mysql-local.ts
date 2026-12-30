// MySQL propio del proyecto (puerto 3307), con los binarios de XAMPP y datos en var/mysql.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync } from 'node:fs';
import { connect } from 'node:net';
import { join } from 'node:path';
import mysql from 'mysql2/promise';
import { cargarEntorno, raiz } from './entorno.ts';

const datos = join(raiz, 'var', 'mysql');

export function puertoAbierto(puerto: number) {
  return new Promise<boolean>((listo) => {
    const s = connect(puerto, '127.0.0.1');
    s.once('connect', () => { s.destroy(); listo(true); });
    s.once('error', () => listo(false));
  });
}

export async function asegurarMysql() {
  const { DB_HOST, DB_PUERTO, DB_ADMIN_CLAVE, MYSQL_BIN } = process.env;
  const puerto = Number(DB_PUERTO);
  if (DB_HOST !== '127.0.0.1' || await puertoAbierto(puerto)) return null;

  if (!existsSync(join(datos, 'mysql'))) {
    console.log('Creando la base de datos local en var/mysql ...');
    const r = spawnSync(join(MYSQL_BIN!, 'mysql_install_db.exe'),
      [`--datadir=${datos}`, `--password=${DB_ADMIN_CLAVE}`, `--port=${puerto}`], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`No se pudo crear la base: ${r.error ?? r.stdout + r.stderr}`);
    appendFileSync(join(datos, 'my.ini'), [
      '', '[mysqld]', 'bind-address=127.0.0.1', 'event_scheduler=ON', 'default-time-zone=+00:00',
      'character-set-server=utf8mb4', 'collation-server=utf8mb4_unicode_ci', 'max_allowed_packet=64M',
      'innodb_log_file_size=64M', 'log_bin_trust_function_creators=1', ''].join('\n'));
  }
  // Desprendido: si no, Windows lo corta de golpe cuando termina este programa.
  const proceso = spawn(join(MYSQL_BIN!, 'mysqld.exe'),
    [`--defaults-file=${join(datos, 'my.ini')}`, `--datadir=${datos}`, '--standalone'], { stdio: 'ignore', detached: true, windowsHide: true });
  for (let i = 0; i < 100; i++) {
    if (await puertoAbierto(puerto)) return proceso;
    if (proceso.exitCode !== null) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`MySQL no arrancó. Mirá el archivo .err en ${datos}`);
}

/** Cierre ordenado: en Windows matar el proceso sería como un corte de luz. */
export async function cerrarMysql() {
  const { DB_HOST, DB_PUERTO, DB_ADMIN_USUARIO, DB_ADMIN_CLAVE } = process.env;
  const c = await mysql.createConnection({ host: DB_HOST, port: Number(DB_PUERTO), user: DB_ADMIN_USUARIO, password: DB_ADMIN_CLAVE });
  await c.query('SHUTDOWN');
  c.destroy();
}

if (import.meta.main) {
  cargarEntorno();
  const p = await asegurarMysql();
  console.log(`MySQL listo en 127.0.0.1:${process.env.DB_PUERTO}${p ? '. Ctrl+C para cerrarlo.' : ' (ya estaba abierto).'}`);
}
