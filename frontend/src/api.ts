import { useCallback, useEffect, useState } from 'react';

export class ErrorApi extends Error { estado: number; codigo?: string; constructor(m: string, e: number, c?: string) { super(m); this.estado = e; this.codigo = c; } }

export async function pedir<T = any>(metodo: string, ruta: string, cuerpo?: unknown): Promise<T> {
  const form = cuerpo instanceof FormData;
  let r: Response;
  try {
    r = await fetch(`/api${ruta}`, {
      method: metodo, credentials: 'same-origin', body: cuerpo === undefined ? undefined : form ? cuerpo : JSON.stringify(cuerpo),
      headers: { 'x-jw': '1', ...(cuerpo === undefined || form ? {} : { 'content-type': 'application/json' }) },
    });
  } catch { throw new ErrorApi('No hay conexión. Revisá internet y probá de nuevo.', 0); }
  const j = await r.json().catch(() => null);
  if (!r.ok) {
    if (j?.codigo === 'sin_sesion') window.dispatchEvent(new Event('sin-sesion'));
    throw new ErrorApi(j?.error ?? 'Algo falló. Probá de nuevo.', r.status, j?.codigo);
  }
  return j as T;
}

/** Trae datos y los vuelve a pedir si cambia la ruta. Con ruta null no pide nada. */
export function useDatos<T = any>(ruta: string | null) {
  const [e, poner] = useState<{ ruta: string | null; datos?: T; error?: string }>({ ruta: null });
  const [vez, setVez] = useState(0);
  useEffect(() => {
    if (!ruta) return;
    let vigente = true;
    pedir<T>('GET', ruta).then((datos) => vigente && poner({ ruta, datos }), (x) => vigente && poner({ ruta, error: x.message }));
    return () => { vigente = false; };
  }, [ruta, vez]);
  const actual = e.ruta === ruta ? e : { datos: undefined, error: undefined };
  return { datos: actual.datos, error: actual.error, recargar: useCallback(() => setVez((v) => v + 1), []) };
}

/** Ejecuta una acción mostrando ocupado, error y mensaje. Devuelve true si salió bien. */
export function useAccion() {
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const hacer = async (tarea: () => Promise<any>, bien = '') => {
    setOcupado(true); setError(''); setMensaje('');
    try { const r = await tarea(); setMensaje(r?.mensaje ?? bien); return true; } catch (e) { setError((e as Error).message); return false; } finally { setOcupado(false); }
  };
  return { ocupado, error, mensaje, hacer };
}

// ---------- Fechas (siempre AAAA-MM-DD, sin horas ni husos) ----------
const f = (o: Intl.DateTimeFormatOptions) => { const x = new Intl.DateTimeFormat('es-AR', { timeZone: 'UTC', ...o }); return (d: string) => x.format(new Date(`${d.slice(0, 10)}T00:00:00Z`)); };
export const diaLargo = f({ weekday: 'long', day: 'numeric', month: 'long' });
export const diaCorto = f({ weekday: 'short', day: 'numeric', month: 'numeric' });
export const diaMes = f({ day: 'numeric', month: 'long' });
export const mesCorto = (d: string) => f({ month: 'short' })(d).replace('.', '');
export const mesLargo = (m: string) => f({ month: 'long', year: 'numeric' })(`${m}-01`);
export const sumarDias = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export const lunesDe = (d: string) => sumarDias(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7));
export const sumarMeses = (m: string, n: number) => { const x = new Date(`${m}-01T00:00:00Z`); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 7); };
export const horaCorta = (h?: string | null) => h?.slice(0, 5) ?? '';
export const momento = (iso: string) => new Date(iso).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short', hour12: false });
export const DIAS = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
export const mayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
