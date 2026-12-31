// Usa una base separada para no ensuciar la de trabajo.
process.env.DB_NOMBRE = 'jw_prueba';
process.env.LIMITE_POR_IP = '100000';
process.env.GOOGLE_CLIENT_ID = 'prueba.apps.googleusercontent.com';
process.env.SMTP_HOST = '';
import { randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import { after, before } from 'node:test';

// Si otro módulo cargó la configuración antes, apuntaría a la base de trabajo: se corta acá, antes de escribir nada.
const { config } = await import('../src/config.ts');
if (config.bd.database !== 'jw_prueba') throw new Error("Importá './ayuda.ts' antes que cualquier módulo de src");
const { app } = await import('../src/app.ts');
export const bd = await import('../src/bd.ts');
const { cifrarClave } = await import('../src/seguridad.ts');

let servidor: Server, base = '';
before(async () => { await new Promise<void>((ok) => { servidor = app.listen(0, '127.0.0.1', () => ok()); }); base = `http://127.0.0.1:${(servidor.address() as any).port}/api`; });
export const direccion = () => base;
after(async () => { servidor.closeAllConnections(); servidor.close(); await bd.pool.end(); });

export const CLAVE = 'una clave larga';
export const unico = () => randomBytes(6).toString('hex');
export interface Cliente { token?: string; correo: string; id: number; pedir: typeof pedir }

export async function pedir(this: { token?: string } | void, metodo: string, ruta: string, cuerpo?: any, extra: Record<string, string> = {}) {
  const form = cuerpo instanceof FormData;
  const token = (this as any)?.token;
  const r = await fetch(base + ruta, {
    method: metodo, body: cuerpo === undefined ? undefined : form ? cuerpo : JSON.stringify(cuerpo),
    headers: { 'x-jw': '1', 'x-cliente': 'movil', ...(form || cuerpo === undefined ? {} : { 'content-type': 'application/json' }), ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra },
  });
  const b = Buffer.from(await r.arrayBuffer());
  const json = r.headers.get('content-type')?.includes('json') ? JSON.parse(b.toString()) : null;
  return { estado: r.status, json, b, h: r.headers };
}

const hash = await cifrarClave(CLAVE);
export async function usuario(nombre = 'Ana', apellido = 'Prueba'): Promise<Cliente> {
  const correo = `${unico()}@ejemplo.test`;
  const r = await bd.escribir({}, (c) => bd.ejecutar(c, 'INSERT INTO usuarios (nombre, apellido, correo, password_hash, correo_verificado_en) VALUES (?, ?, ?, ?, UTC_TIMESTAMP())', [nombre, apellido, correo, hash]));
  const e = await pedir('POST', '/entrar', { correo, clave: CLAVE });
  return { token: e.json.token, correo, id: r.insertId, pedir };
}

export async function congregacion(datos: any = {}) {
  const admin = await usuario('Admin', 'Principal');
  const r = await admin.pedir('POST', '/congregaciones', { nombre: `Prueba ${unico()}`, ...datos });
  if (r.estado !== 201) throw new Error(JSON.stringify(r.json));
  return { admin, id: r.json.id as number, c: `/c/${r.json.id}` };
}

export async function sumar(g: Awaited<ReturnType<typeof congregacion>>, rol = 'hermano', permisos: string[] = [], nombre = 'Hugo', apellido = 'Hermano') {
  const u = await usuario(nombre, apellido);
  const i = await g.admin.pedir('POST', `${g.c}/invitaciones`, {});
  const j = await u.pedir('POST', '/unirse', { codigo: i.json.codigo });
  if (j.estado !== 200) throw new Error(JSON.stringify(j.json));
  const m = (await u.pedir('GET', '/yo')).json.congregaciones[0];
  if (rol !== 'hermano' || permisos.length) await g.admin.pedir('PUT', `${g.c}/miembros/${m.miembroId}/rol`, { rol, permisos });
  return { ...u, miembroId: m.miembroId as number, personaId: m.personaId as number };
}

export const semanas = async (g: { admin: Cliente; c: string }) => (await g.admin.pedir('GET', `${g.c}/semanas`)).json as any[];
export const semana = async (u: Cliente, c: string, f: string) => (await u.pedir('GET', `${c}/semanas/${f}`)).json;
export function archivo(datos: Buffer, nombre: string, campos: Record<string, string> = {}) {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, v);
  f.set('archivo', new Blob([new Uint8Array(datos)]), nombre);
  return f;
}
export const PNG = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), randomBytes(600_000)]);
