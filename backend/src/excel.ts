import { Worker } from 'node:worker_threads';
import escribirExcel from 'write-excel-file/node';
import { getOrderOfSiblings, insertElementMarkupAccordingToOrderOfSiblings } from 'write-excel-file/utility';
import { ErrorApp } from './http.ts';

export type Celda = string | number | boolean | Date | null | undefined;
export interface Hoja { sheet: string; data: Celda[][] }

const MAX_BYTES = 2 * 1024 * 1024, MAX_SEGUNDOS = 15;
let leyendo = 0;

/** Lee el Excel en un hilo con memoria y tiempo acotados, para que ningún archivo pueda tirar el servidor. */
export async function abrir(b: Buffer): Promise<Hoja[]> {
  if (b.toString('latin1', 0, 4) !== 'PK\x03\x04') throw new ErrorApp(400, 'El archivo tiene que ser un Excel .xlsx');
  if (b.length > MAX_BYTES) throw new ErrorApp(400, 'El Excel es demasiado grande (máximo 2 MB)');
  if (leyendo >= 3) throw new ErrorApp(503, 'Hay otros archivos cargándose. Probá en un momento.');
  leyendo++;
  try {
    const r = await new Promise<{ hojas?: Hoja[]; grande?: boolean }>((ok) => {
      const hilo = new Worker(new URL('./lector-excel.ts', import.meta.url), { workerData: b, resourceLimits: { maxOldGenerationSizeMb: 200 } });
      const reloj = setTimeout(() => { void hilo.terminate(); ok({ grande: true }); }, MAX_SEGUNDOS * 1000);
      // Con recarga automática (node --watch) el hilo también manda avisos propios de Node: no son la respuesta.
      hilo.on('message', (m) => { if (!Object.keys(m).some((k) => k.startsWith('watch:'))) ok(m); });
      hilo.on('error', (e: any) => ok({ grande: e?.code === 'ERR_WORKER_OUT_OF_MEMORY' }));
      hilo.on('exit', () => { clearTimeout(reloj); ok({}); });
    });
    if (r.grande) throw new ErrorApp(400, 'El Excel es demasiado grande (máximo 5000 filas y 100 columnas)');
    if (!r.hojas) throw new ErrorApp(400, 'No se pudo leer el Excel. Guardalo de nuevo como .xlsx y probá.');
    return r.hojas;
  } finally { leyendo--; }
}

const HOJA = 'xl/worksheets/sheet{id}.xml';
/** Las celdas de `listas` se eligen de una lista desplegable con lo que hay en `opciones`. También admiten escribir otra cosa. */
const desplegables = (opciones: string) => ({ files: { transform: { [HOJA]: { transform: (xml: string, hoja: { listas?: string[] }) => (!hoja.listas?.length ? xml
  : insertElementMarkupAccordingToOrderOfSiblings(xml, `<dataValidations count="1"><dataValidation type="list" allowBlank="1" sqref="${hoja.listas.join(' ')}"><formula1>${opciones}</formula1></dataValidation></dataValidations>`, getOrderOfSiblings(HOJA, 'worksheet')!, 'worksheet')) } } } });
export const crear = (hojas: { sheet: string; data: any[][]; columns?: { width: number }[]; listas?: string[] }[], opciones?: string): Promise<Buffer> =>
  (escribirExcel as any)(hojas, opciones ? { features: [desplegables(opciones)] } : undefined).toBuffer();
export const encabezado = (t: string) => ({ value: t, fontWeight: 'bold', backgroundColor: '#dce7f7' });

/** "Castillo  Darío" y "DARIO CASTILLO" dan la misma clave. */
export const normalizar = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').trim().replace(/\s+/g, ' ');
export const claveNombre = (t: string) => normalizar(t).split(' ').sort().join(' ');

/** Cuántas letras hay que cambiar. Si el largo ya difiere en más de 2 no hace falta calcular. */
export function distancia(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 2) return Infinity;
  let fila = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const nueva = [i];
    for (let j = 1; j <= b.length; j++) nueva[j] = Math.min(fila[j]! + 1, nueva[j - 1]! + 1, fila[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    fila = nueva;
  }
  return fila[b.length]!;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** Fecha en ISO: "02/01", "2/1/2027" o "Sábado 2 de Enero". Sin año, elige el que queda más cerca de hoy. */
export function leerFecha(v: Celda, hoy: string): string | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  if (typeof v === 'number') return v > 40000 && v < 80000 ? new Date(Math.round((v - 25569) * 86_400_000)).toISOString().slice(0, 10) : null;
  const texto = normalizar(String(v ?? '')), largo = /(?:^|\s)(\d{1,2}) (?:de )?([a-z]+)(?: (?:de |del )?(\d{4}))?$/.exec(texto);
  const mes = largo ? MESES.indexOf(largo[2] === 'setiembre' ? 'septiembre' : largo[2]!) + 1 : 0;
  const m = mes ? [texto, largo![1]!, String(mes), largo![3]] : /(?:^|\s)(\d{1,2})\s*[/.-]\s*(\d{1,2})(?:\s*[/.-]\s*(\d{4}|\d{2}))?(?:\s|$)/.exec(String(v ?? ''));
  if (!m) return null;
  const armar = (a: number) => {
    const f = new Date(Date.UTC(a, Number(m[2]) - 1, Number(m[1])));
    return f.getUTCMonth() === Number(m[2]) - 1 && f.getUTCDate() === Number(m[1]) ? f.toISOString().slice(0, 10) : null;
  };
  if (m[3]) return armar(m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]));
  const a = Number(hoy.slice(0, 4));
  const lejos = (f: string) => Math.abs(Date.parse(f) - Date.parse(hoy));
  return [a - 1, a, a + 1].map(armar).filter((f) => f !== null).sort((x, y) => lejos(x) - lejos(y))[0] ?? null;
}

// El guión separa solo después de una inicial ("Mario R.-Cesar C."): hay nombres que llevan guión.
export const nombresDe = (v: Celda) => String(v ?? '').split(/[\n\r/;,]+|(?<=(?:^|\s)\p{L}\.?)\s*-\s*/u).map((x) => x.trim().replace(/\s+/g, ' ').slice(0, 160)).filter((x) => /\p{L}{2}/u.test(x));
