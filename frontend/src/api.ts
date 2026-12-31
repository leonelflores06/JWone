import { useCallback, useEffect, useState } from 'react';
import { festejar } from './festejo.tsx';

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

/** Sube un formulario con archivo avisando cuánto va, de 0 a 1. */
export const subir = (ruta: string, cuerpo: FormData, avance: (n: number) => void) => new Promise<void>((ok, mal) => {
  const x = new XMLHttpRequest();
  x.open('POST', `/api${ruta}`);
  x.setRequestHeader('x-jw', '1');
  x.responseType = 'json';
  x.upload.onprogress = (e) => { if (e.lengthComputable) avance(e.loaded / e.total); };
  x.onload = () => {
    if (x.status < 300) return ok();
    if (x.response?.codigo === 'sin_sesion') window.dispatchEvent(new Event('sin-sesion'));
    mal(new ErrorApi(x.response?.error ?? 'Algo falló. Probá de nuevo.', x.status, x.response?.codigo));
  };
  x.onerror = () => mal(new ErrorApi('Se cortó la conexión. Revisá internet y probá de nuevo.', 0));
  x.send(cuerpo);
});
export const peso = (b: number) => (b >= 1048576 ? `${(b / 1048576).toLocaleString('es-AR', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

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

let enCurso = 0;
const marcar = (n: number) => { enCurso += n; document.documentElement.toggleAttribute('data-ocupado', enCurso > 0); };

/** Ejecuta una acción mostrando ocupado y error. Con `bien`, al terminar aparece la confirmación animada. Devuelve true si salió bien. */
export function useAccion() {
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const hacer = async (tarea: () => Promise<any>, bien: string | { texto: string; detalle?: string } = '') => {
    setOcupado(true); marcar(1); setError(''); setMensaje('');
    try {
      const r = await tarea();
      setMensaje(r?.mensaje ?? '');
      if (bien) festejar(typeof bien === 'string' ? { texto: bien } : { ...bien, grande: true });
      return true;
    } catch (e) { setError((e as Error).message); return false; } finally { setOcupado(false); marcar(-1); }
  };
  return { ocupado, error, mensaje, hacer };
}

// ---------- Fechas (siempre AAAA-MM-DD, sin horas ni husos) ----------
const f = (o: Intl.DateTimeFormatOptions) => { const x = new Intl.DateTimeFormat('es-AR', { timeZone: 'UTC', ...o }); return (d: string) => x.format(new Date(`${d.slice(0, 10)}T00:00:00Z`)); };
export const diaLargo = f({ weekday: 'long', day: 'numeric', month: 'long' });
export const diaSemana = f({ weekday: 'long' });
export const diaMes = f({ day: 'numeric', month: 'long' });
export const mesCorto = (d: string) => f({ month: 'short' })(d).replace('.', '');
export const mesLargo = (m: string) => f({ month: 'long', year: 'numeric' })(`${m}-01`);
export const sumarDias = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export const lunesDe = (d: string) => sumarDias(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7));
export const sumarMeses = (m: string, n: number) => { const x = new Date(`${m}-01T00:00:00Z`); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 7); };
export const horaCorta = (h?: string | null) => h?.slice(0, 5) ?? '';
export const momento = (iso: string) => new Date(iso).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short', hour12: false });
export const DIAS = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
export const enLista = (l: string[]) => new Intl.ListFormat('es-AR').format(l);
/** "el 5" o "los días 5, 12 y 19", cuando ya se sabe de qué mes son. */
export const losDias = (fechas: string[]) => `${fechas.length > 1 ? 'los días' : 'el'} ${enLista(fechas.map((x) => String(Number(x.slice(8)))))}`;
export const mayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
