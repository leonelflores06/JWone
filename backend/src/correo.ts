import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PoolConnection } from 'mysql2/promise';
import nodemailer from 'nodemailer';
import { ejecutar, escribir, type Fila, filas, pool } from './bd.ts';
import { config, raiz } from './config.ts';

export const carpetaPrueba = join(raiz, 'var', `correos-${config.bd.database}`);
const transporte = config.smtp ? nodemailer.createTransport(config.smtp) : null;

/** "Nombre <correo>" en partes, como lo pide la API de Brevo. */
function remitente() {
  const [, nombre, correo] = /^(.*?)\s*<([^<>]+)>$/.exec(config.correoDesde) ?? [, '', config.correoDesde];
  return nombre ? { name: nombre, email: correo } : { email: correo };
}

export async function enviarPorBrevo(clave: string, para: string, a: { asunto: string; texto: string; html: string }) {
  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST', headers: { 'api-key': clave, 'content-type': 'application/json', accept: 'application/json' }, signal: AbortSignal.timeout(20_000),
    body: JSON.stringify({ sender: remitente(), to: [{ email: para }], subject: a.asunto, textContent: a.texto, htmlContent: a.html }),
  });
  if (!r.ok) throw new Error(`Brevo respondió ${r.status}: ${(await r.text()).slice(0, 180)}`);
}

/** Encola dentro de la transacción de quien llama: si algo falla, el correo tampoco sale. */
export async function encolar(c: PoolConnection, para: string, plantilla: string, datos: Fila & { enlace: string }) {
  await ejecutar(c, 'INSERT INTO correos_cola (para, plantilla, datos) VALUES (?, ?, ?)', [para, plantilla, JSON.stringify(datos)]);
}

const html = (t: unknown) => String(t ?? '').replace(/[&<>"']/g, (x) => `&#${x.charCodeAt(0)};`);
const completar = (t: string, datos: Fila, f: (v: unknown) => string) => t.replace(/\{\{(\w+)\}\}/g, (_, k) => f(datos[k]));

export function armar(p: Fila, datos: Fila) {
  const enlace = config.urlWeb + (String(datos.enlace ?? '/').startsWith('/') ? datos.enlace ?? '/' : '/');
  const parrafos = completar(p.cuerpo, datos, html).split('\n\n')
    .map((x) => `<p style="margin:0 0 16px">${x}</p>`).join('');
  return {
    asunto: completar(p.asunto, datos, (v) => String(v ?? '')).replace(/[\r\n]+/g, ' '),
    texto: `${completar(p.cuerpo, datos, (v) => String(v ?? ''))}\n\n${enlace}`,
    enlace,
    html: `<div style="background:#f5f5f4;padding:32px 16px;font:17px/1.5 Arial,sans-serif;color:#262420">
      <div style="max-width:520px;margin:auto;background:#fff;border-radius:18px;padding:32px">${parrafos}
      <p style="margin:24px 0 0"><a href="${html(enlace)}" style="display:inline-block;background:#cda44d;color:#221a07;text-decoration:none;font-weight:bold;padding:14px 26px;border-radius:12px">${html(p.boton ?? 'Abrir')}</a></p>
      </div></div>`,
  };
}

async function enviar(m: Fila) {
  const datos = JSON.parse(m.datos ?? '{}');
  const a = armar(m, datos);
  if (config.brevoClave) {
    await enviarPorBrevo(config.brevoClave, m.para, a);
  } else if (transporte) {
    await transporte.sendMail({ from: config.correoDesde, to: { name: '', address: m.para }, subject: a.asunto, text: a.texto, html: a.html });
  } else {
    mkdirSync(carpetaPrueba, { recursive: true });
    writeFileSync(join(carpetaPrueba, `${String(m.id).padStart(8, '0')}.json`),
      JSON.stringify({ para: m.para, asunto: a.asunto, texto: a.texto, enlace: a.enlace, fecha: new Date().toISOString() }, null, 2));
  }
}

const MAX_INTENTOS = 5;

export async function procesarCola() {
  // Se reclaman con bloqueo corto para que dos instancias no manden el mismo correo.
  const lote = await escribir({}, async (c) => {
    const l = await filas(
      `SELECT q.id, q.para, q.datos, q.intentos, p.asunto, p.cuerpo, p.boton FROM correos_cola q
         JOIN correo_plantillas p ON p.clave = q.plantilla
        WHERE q.estado IN ('pendiente','enviando') AND q.proximo_intento_en <= UTC_TIMESTAMP()
        ORDER BY q.id LIMIT 20 FOR UPDATE`, [], c);
    if (l.length) {
      await ejecutar(c, `UPDATE correos_cola SET estado = 'enviando', intentos = intentos + 1,
        proximo_intento_en = UTC_TIMESTAMP() + INTERVAL 10 MINUTE WHERE id IN (?)`, [l.map((x) => x.id)]);
    }
    return l;
  });
  for (const m of lote) {
    try {
      await enviar(m);
      await pool.query("UPDATE correos_cola SET estado = 'enviado', enviado_en = UTC_TIMESTAMP(), datos = NULL, error = NULL WHERE id = ?", [m.id]);
    } catch (e) {
      const n = m.intentos + 1;
      await pool.query(
        'UPDATE correos_cola SET estado = ?, error = ?, proximo_intento_en = UTC_TIMESTAMP() + INTERVAL ? MINUTE WHERE id = ?',
        [n >= MAX_INTENTOS ? 'fallido' : 'pendiente', String((e as Error).message).slice(0, 255), n * 5, m.id]);
      console.error(`Correo ${m.id}: intento ${n} falló: ${(e as Error).message}`);
    }
  }
  return lote.length;
}

export function iniciarCorreo() {
  let ocupado = false;
  return setInterval(async () => {
    if (ocupado) return;
    ocupado = true;
    try { while (await procesarCola() === 20); } catch (e) { console.error('Cola de correo:', (e as Error).message); }
    ocupado = false;
  }, 3000);
}
