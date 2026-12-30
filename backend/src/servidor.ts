import { app } from './app.ts';
import { escribir, filas, pool } from './bd.ts';
import { config, enviaCorreos, produccion } from './config.ts';
import { iniciarCorreo } from './correo.ts';
import { desfase } from './rutas/congregacion.ts';

/** El horario de verano cambia el desfase con UTC; se revisa cada hora. */
async function actualizarHusos() {
  for (const c of await filas('SELECT id, zona_horaria, desfase_utc_min FROM congregaciones WHERE activa = 1')) {
    const d = desfase(c.zona_horaria);
    if (d !== c.desfase_utc_min) await escribir({ congregacion: c.id }, (x) => x.query('UPDATE congregaciones SET desfase_utc_min = ? WHERE id = ?', [d, c.id]));
  }
}

const avisar = (e: Error) => console.error('Husos horarios:', e.message);
await actualizarHusos();
const husos = setInterval(() => actualizarHusos().catch(avisar), 3_600_000);
const correo = enviaCorreos || !produccion ? iniciarCorreo() : undefined;
if (!correo) console.warn('AVISO: falta configurar el correo (BREVO_CLAVE o SMTP_HOST). Los mensajes quedan en espera.');
const [[ev]] = await pool.query<any[]>('SELECT @@event_scheduler AS e') as any;
if (ev.e !== 'ON') console.warn('AVISO: event_scheduler está apagado en MySQL; no habrá recordatorios automáticos.');

// En desarrollo solo escucha en esta máquina.
const servidor = app.listen(config.puerto, produccion ? '0.0.0.0' : '127.0.0.1', () => console.log(`API lista en http://localhost:${config.puerto}`));

// Una subida grande con internet lento tarda más que los 5 minutos que da Node.
servidor.requestTimeout = 15 * 60_000;

for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => {
  clearInterval(correo); clearInterval(husos);
  servidor.close(async () => { await pool.end(); process.exit(0); });
  setTimeout(() => process.exit(1), 5000).unref();
});
