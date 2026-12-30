// Abre el back y el front juntos. Cada uno también arranca solo, con "npm run dev" en su carpeta.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const carpeta = (n: string) => join(import.meta.dirname, n);
for (const n of ['backend', 'frontend']) {
  if (!existsSync(join(carpeta(n), 'node_modules'))) { console.error('Falta instalar. Corré primero: npm run instalar'); process.exit(1); }
}
// El canal "ipc" le avisa al back cuando esto se cierra, para que apague bien la base.
const back = spawn(process.execPath, ['scripts/dev.ts'], { cwd: carpeta('backend'), stdio: ['inherit', 'inherit', 'inherit', 'ipc'] });
const front = spawn(process.execPath, ['node_modules/vite/bin/vite.js'], { cwd: carpeta('frontend'), stdio: 'inherit' });
console.log('\n  Abrí http://localhost:5173   (Ctrl+C para cerrar todo)\n');

const cerrar = () => { front.kill(); if (back.connected) back.disconnect(); };
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, cerrar);
front.on('exit', cerrar);
back.on('exit', (c) => { front.kill(); process.exitCode = c ?? 1; });
