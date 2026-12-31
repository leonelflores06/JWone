import compression from 'compression';
import express, { Router } from 'express';
import helmet from 'helmet';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pool } from './bd.ts';
import { config, enviaCorreos, produccion } from './config.ts';
import { carpetaPrueba } from './correo.ts';
import { conCongregacion, conSesion, contexto, ErrorApp, manejarErrores, sesion } from './http.ts';
import { congregacion, ingreso } from './rutas/congregacion.ts';
import { cuentas } from './rutas/cuentas.ts';
import { importaciones } from './rutas/importaciones.ts';
import { predicacion } from './rutas/predicacion.ts';
import { programa } from './rutas/programa.ts';
import { sonido } from './rutas/sonido.ts';

export const app = express();
app.disable('x-powered-by');
app.set('trust proxy', config.proxies);
app.use(helmet({
  contentSecurityPolicy: { directives: {
    defaultSrc: ["'self'"], scriptSrc: ["'self'", 'https://accounts.google.com/gsi/client'], frameSrc: ["'self'", 'https://accounts.google.com/gsi/'],
    connectSrc: ["'self'", 'https://accounts.google.com/gsi/'], styleSrc: ["'self'", "'unsafe-inline'", 'https://accounts.google.com/gsi/style'],
    imgSrc: ["'self'", 'data:', 'blob:'], objectSrc: ["'none'"], frameAncestors: ["'self'"], upgradeInsecureRequests: produccion ? [] : null,
  } },
  crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
}));

const api = Router();
api.use(express.json({ limit: '200kb' }), contexto, (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
api.get('/salud', async (_req, res) => { await pool.query('SELECT 1'); res.json({ ok: true }); });
api.get('/publico', (_req, res) => { res.json({ googleClientId: config.googleClientId, correosPrueba: config.correosPrueba, sinCorreo: produccion && !enviaCorreos, maximoMaterialMb: config.maximoMaterial / 1024 / 1024 }); });
if (config.correosPrueba) {
  // Bandeja de prueba para desarrollar sin SMTP. No existe en producción.
  api.get('/correos-prueba', (_req, res) => {
    const l = existsSync(carpetaPrueba) ? readdirSync(carpetaPrueba).filter((f) => f.endsWith('.json')).sort().reverse().slice(0, 30) : [];
    res.json(l.map((f) => JSON.parse(readFileSync(join(carpetaPrueba, f), 'utf8'))));
  });
}
api.use(sesion, cuentas);
const dentro = Router({ mergeParams: true });
dentro.use(conCongregacion, congregacion, programa, importaciones, sonido, predicacion);
api.use('/c/:cong', conSesion, dentro);
api.use(ingreso);
api.use(() => { throw new ErrorApp(404, 'Esa dirección no existe'); });
app.use('/api', api);

// Si el front está compilado al lado, este mismo servidor lo entrega.
const web = config.carpetaWeb;
if (existsSync(web)) {
  app.use(compression()); // va después de /api: solo comprime la web, que no lleva datos de nadie
  // Los archivos de assets llevan la versión en el nombre: el celular los baja una sola vez.
  app.use('/assets', express.static(join(web, 'assets'), { index: false, immutable: true, maxAge: '1y' }), (_req, res) => { res.status(404).end(); });
  app.use(express.static(web, { index: false }));
  app.get('/{*ruta}', (_req, res) => res.sendFile(join(web, 'index.html')));
}
app.use(manejarErrores);
