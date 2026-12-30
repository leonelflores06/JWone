// Migra la base de pruebas una vez y corre los archivos de prueba en paralelo.
import { spawnSync } from 'node:child_process';
import { globSync } from 'node:fs';
import { cargarEntorno, raiz } from './entorno.ts';
import { migrar } from './migrar.ts';
import { asegurarMysql, cerrarMysql } from './mysql-local.ts';

cargarEntorno();
const mysql = await asegurarMysql();
await migrar('jw_prueba');
const r = spawnSync(process.execPath, ['--test', ...globSync('test/*.test.ts', { cwd: raiz })], { cwd: raiz, stdio: 'inherit' });
if (mysql) await cerrarMysql();
process.exit(r.status ?? 1);
