// Un solo comando para trabajar en el back: MySQL, migraciones y API con recarga al guardar.
import { spawn } from 'node:child_process';
import { cargarEntorno, raiz } from './entorno.ts';
import { migrar } from './migrar.ts';
import { asegurarMysql, cerrarMysql } from './mysql-local.ts';

cargarEntorno();
const mysql = await asegurarMysql();
await migrar();
const api = spawn(process.execPath, ['--watch-path=src', 'src/servidor.ts'], { cwd: raiz, stdio: 'inherit' });

let cerrando = false;
async function cerrar(codigo: number) {
  if (cerrando) return;
  cerrando = true;
  api.kill();
  if (mysql) {
    const cerrado = new Promise((r) => mysql.once('exit', r));
    // Se espera a que termine de guardar; con un tope por si algo queda trabado.
    await cerrarMysql().catch(() => {});
    await Promise.race([cerrado, new Promise((r) => setTimeout(r, 15000))]);
  }
  process.exit(codigo);
}
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => cerrar(0));
process.on('disconnect', () => cerrar(0)); // se cerró iniciar.ts
api.on('exit', (c) => cerrar(c ?? 1));
