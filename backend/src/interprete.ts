import type { Fila } from './bd.ts';
import { type Celda, claveNombre, distancia, leerFecha, nombresDe, normalizar } from './excel.ts';
import { ErrorApp } from './http.ts';
import { sinNumero } from './plantilla.ts';

export interface FilaPrevia {
  fila: number; texto_fecha?: string | null; texto_puesto?: string | null; texto_persona?: string | null; detalle?: string | null;
  clave_persona?: string | null; reunion_id?: number | null; puesto_id?: number | null; lugar?: number | null; grupo_id?: number | null; persona_id?: number | null;
  estado: 'lista' | 'revisar' | 'persona_nueva' | 'error'; mensaje?: string | null;
}

/** Un renglón del Excel antes de saber a qué reunión y a qué puesto corresponde. */
interface Cruda extends Omit<FilaPrevia, 'estado'> {
  fecha: string | null; titulo?: string; nombre?: string; error?: string;
  /** Cuántas partes con el mismo nombre hubo antes en esa reunión. */
  numero?: number;
}
interface Visto { fecha: string | null; titulo: string; bloque: boolean }
interface Programa { fila: number; fecha: string | null; texto_fecha: string; etiqueta?: string; numero?: number; titulo?: string | null; minutos?: number | null; tema?: string | null; canciones?: string | null }

// Cómo suelen llamar a los puestos en las planillas -> nombre con el que nace la congregación.
const ALIAS: Record<string, string> = {
  audio: 'consola', sonido: 'consola', consola: 'sonido', computadora: 'pc', video: 'pc', microfono: 'microfonistas', microfonos: 'microfonistas', microfonista: 'microfonistas',
  acomodador: 'acomodadores', conductor: 'estudio de la atalaya', atalaya: 'estudio de la atalaya', orador: 'discurso publico',
  discursante: 'discurso publico', discurso: 'discurso publico', 'limpieza': 'responsable de limpieza', perlas: 'busquemos perlas escondidas',
  tesoros: 'tesoros de la biblia', presidencia: 'presidente', 'conduccion de la atalaya': 'estudio de la atalaya', 'lectura de la atalaya': 'lector de la atalaya',
  'estudio biblico': 'estudio biblico de la congregacion',
};

export function buscarPuesto(titulo: string, puestos: Fila[], tipo: string) {
  const posibles = puestos.filter((p) => p.tipo_reunion === 'ambas' || p.tipo_reunion === tipo);
  const n = normalizar(titulo);
  if (!n) return;
  const exacto = (x: string) => posibles.find((p) => normalizar(p.nombre) === x);
  const palabras = n.split(' ');
  const parecidos = posibles.filter((p) => { const q = normalizar(p.nombre).split(' '); return palabras.every((w) => q.includes(w)); });
  // Dos pasos: "audio" es "consola", y en las congregaciones que no la separaron, "sonido".
  const alias = ALIAS[n] ?? '';
  return exacto(n) ?? exacto(alias) ?? exacto(ALIAS[alias] ?? '') ?? (parecidos.length === 1 ? parecidos[0] : undefined);
}

/** ¿"Victor F." o "Leonardo" pueden ser este hermano? Cada palabra tiene que estar en su nombre; las sueltas valen como inicial. */
function esAbreviatura(escrito: string[], nombre: string[]) {
  const quedan = [...nombre];
  return [...escrito].sort((a, b) => b.length - a.length).every((t) => {
    const i = quedan.findIndex((q) => (t.length === 1 ? q.startsWith(t) : q === t || (t.length >= 5 && distancia(t, q) <= 1)));
    if (i >= 0) quedan.splice(i, 1);
    return i >= 0;
  });
}

/** Reconoce a cada hermano. Si está cargado dos veces, vale el que tiene cuenta, para que lo vea en su sesión. */
export function crearBuscadorPersonas(personas: Fila[], recordados = new Map<string, number>()) {
  const claves = personas.map((p) => ({ p, k: claveNombre(p.nombre), palabras: normalizar(p.nombre).split(' ') }));
  const elegir = (lista: typeof claves) => (lista.length > 1 && lista.every((x) => x.k === lista[0]!.k) && lista.filter((x) => x.p.membresia_id).length === 1 ? lista.filter((x) => x.p.membresia_id) : lista);
  const buscar = (nombre: string, k: string): Pick<FilaPrevia, 'persona_id' | 'estado' | 'mensaje'> => {
    const iguales = elegir(claves.filter((x) => x.k === k));
    if (iguales.length === 1) return { persona_id: iguales[0]!.p.id, estado: 'lista' };
    if (iguales.length > 1) return { persona_id: iguales[0]!.p.id, estado: 'revisar', mensaje: 'Hay más de un hermano con ese nombre' };
    // Lo que ya se eligió en una carga anterior no se vuelve a preguntar.
    if (recordados.has(k)) return { persona_id: recordados.get(k)!, estado: 'lista' };
    const escrito = normalizar(nombre).split(' ');
    const largo = escrito.some((t) => t.length > 1);
    const posibles = largo ? claves.filter((x) => esAbreviatura(escrito, x.palabras)) : [];
    const unicos = elegir(posibles);
    if (unicos.length === 1) return { persona_id: unicos[0]!.p.id, estado: 'revisar', mensaje: `Lo tomo como ${unicos[0]!.p.nombre}` };
    if (unicos.length > 1) return { persona_id: null, estado: 'persona_nueva', mensaje: `${PUEDE_SER} ${unicos.slice(0, 4).map((x) => x.p.nombre).join(' o ')}` };
    const cerca = claves.map((x) => ({ ...x, d: distancia(k, x.k) })).filter((x) => x.d <= 2 && k.length >= 8).sort((a, b) => a.d - b.d);
    if (cerca.length && (cerca.length === 1 || cerca[0]!.d < cerca[1]!.d)) return { persona_id: cerca[0]!.p.id, estado: 'revisar', mensaje: `Se parece a ${cerca[0]!.p.nombre}` };
    return { persona_id: null, estado: 'persona_nueva', mensaje: escrito.length === 1 || escrito.some((t) => t.length === 1) ? 'No está en la lista: se va a agregar así, sin el nombre completo' : 'No está en la lista: se va a agregar' };
  };
  const hechos = new Map<string, ReturnType<typeof buscar>>();
  return (nombre: string) => {
    const k = claveNombre(nombre);
    if (!hechos.has(k)) hechos.set(k, buscar(nombre, k));
    return { texto_persona: nombre.slice(0, 160), clave_persona: k.slice(0, 160), ...hechos.get(k)! };
  };
}
/** Con este comienzo la pantalla pide elegir antes de confirmar. */
const PUEDE_SER = 'Puede ser';

const COLUMNAS_LISTA: Record<string, string> = {
  puesto: 'puesto', asignacion: 'puesto', parte: 'puesto', nombre: 'persona', hermano: 'persona', persona: 'persona', asignado: 'persona',
  detalle: 'detalle', tema: 'detalle', titulo: 'detalle',
};
const TEMA = new Set(['tema del discurso', 'tema del discurso publico']);
const IGNORADAS = new Set(['dia', 'area', 'hora', 'semana', 'reunion']);
export const textoCelda = (v: Celda) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '').trim());

export const DEMASIADAS = 'El Excel tiene demasiadas asignaciones (máximo 5000)';
export const DISCURSANTE = new Set(['discursante', 'orador', 'el discursante', 'el orador']);
const corto = (v: Celda, n: number) => textoCelda(v).slice(0, n) || null;

/**
 * Entiende tres formas: lista (fecha, puesto, nombre), grilla (una columna por puesto) y programa
 * (un bloque por reunión con un renglón por parte). Admite varias tablas por hoja.
 */
export function interpretarAsignaciones(hojas: { data: Celda[][] }[], hoy: string, puestos: Fila[], grupos: Fila[]) {
  const salida: Cruda[] = [], programa: Programa[] = [];
  /** Los puestos que figuran en el Excel, con o sin nombre: ahí lo vacío quiere decir que no hay nadie. */
  const vistos = new Map<string, Visto>();
  const ver = (v: Visto) => { if (v.fecha) vistos.set(`${v.fecha}|${v.titulo}`, v); };
  const sabidos = new Map<string, boolean>();
  const conocido = (t: string) => {
    if (!sabidos.has(t)) sabidos.set(t, ['entre_semana', 'fin_de_semana'].some((x) => !!buscarPuesto(t, puestos, x)));
    return sabidos.get(t)!;
  };
  for (const h of hojas) {
    let cab: string[] | null = null, encabezados: Celda[] = [], fechaEn = 0;
    let bloque: { fecha: string | null; texto_fecha: string; titulo: number; minutos: number; asignado: number; ayudante: number; van: Map<string, number> } | null = null;
    for (const [i, celdas] of h.data.entries()) {
      if (salida.length + programa.length + vistos.size > 5000) throw new ErrorApp(400, DEMASIADAS);
      const norm = celdas.map((c) => (typeof c === 'string' ? normalizar(c) : ''));
      if (norm.includes('fecha') || (norm.includes('dia') && norm.some((t) => t !== 'dia' && conocido(t)))) {
        cab = norm; encabezados = celdas; bloque = null;
        fechaEn = cab.includes('fecha') ? cab.indexOf('fecha') : cab.indexOf('dia');
        const lista = cab.some((x) => COLUMNAS_LISTA[x] === 'puesto') && cab.some((x) => COLUMNAS_LISTA[x] === 'persona');
        if (!lista) for (const [j, t] of cab.entries()) {
          if (t && t !== 'fecha' && t !== 'grupo' && !TEMA.has(t) && !IGNORADAS.has(t) && !conocido(t)) {
            salida.push({ fila: i + 1, fecha: hoy, texto_puesto: textoCelda(celdas[j]).slice(0, 160), error: 'No hay ningún puesto con ese nombre' });
          }
        }
        continue;
      }
      if (norm.includes('asignado') && norm.includes('titulo')) {
        cab = null;
        bloque = {
          fecha: leerFecha(celdas[0], hoy), texto_fecha: textoCelda(celdas[0]).slice(0, 60), titulo: norm.indexOf('titulo'), minutos: norm.indexOf('minutos'),
          asignado: norm.indexOf('asignado'), ayudante: norm.findIndex((x) => x.startsWith('ayudante')), van: new Map(),
        };
        continue;
      }
      if (bloque) {
        const etiqueta = textoCelda(celdas[0]), t = sinNumero(etiqueta), titulo = corto(celdas[bloque.titulo], 200);
        const base = { fila: i + 1, fecha: bloque.fecha, texto_fecha: bloque.texto_fecha };
        if (t === 'lectura semanal') { programa.push({ ...base, tema: titulo ?? '' }); continue; }
        if (t === 'canciones') { programa.push({ ...base, canciones: titulo?.slice(0, 60) ?? '' }); continue; }
        if (t && (conocido(etiqueta) || puestos.some((p) => sinNumero(p.nombre) === t))) ver({ fecha: bloque.fecha, titulo: t, bloque: true });
        const quien = nombresDe(celdas[bloque.asignado]), ayuda = bloque.ayudante < 0 ? [] : nombresDe(celdas[bloque.ayudante]);
        if (!etiqueta && !quien.length && !ayuda.length) continue;
        if (!titulo && !quien.length && !ayuda.length) continue;
        const numero = bloque.van.get(t) ?? 0;
        bloque.van.set(t, numero + 1);
        const min = Number(textoCelda(celdas[bloque.minutos]).match(/\d+/)?.[0]);
        programa.push({ ...base, etiqueta: t, numero, titulo, minutos: min >= 1 && min <= 240 ? min : null });
        const fila = { ...base, titulo: t, numero, texto_puesto: etiqueta.slice(0, 160) || null, detalle: titulo };
        // El ayudante es siempre el segundo, aunque todavía no esté puesto el primero.
        for (const [n, nombre] of [...quien, ...ayuda].entries()) salida.push({ ...fila, nombre, lugar: n < quien.length ? n + 1 : Math.max(2, quien.length + 1) + n - quien.length });
        continue;
      }
      if (!cab || !celdas.some((c) => textoCelda(c))) continue;
      const cFecha = celdas[fechaEn];
      if (!textoCelda(cFecha)) continue;
      const base = { fila: i + 1, fecha: leerFecha(cFecha, hoy), texto_fecha: textoCelda(cFecha).slice(0, 60) };
      const de = (que: string) => celdas[cab!.findIndex((x) => COLUMNAS_LISTA[x] === que)];
      const colPuesto = cab.findIndex((x) => COLUMNAS_LISTA[x] === 'puesto');
      if (colPuesto >= 0 && cab.some((x) => COLUMNAS_LISTA[x] === 'persona')) {
        const titulo = textoCelda(celdas[colPuesto]);
        for (const nombre of nombresDe(de('persona'))) salida.push({ ...base, titulo, texto_puesto: titulo.slice(0, 160), nombre, detalle: textoCelda(de('detalle')).slice(0, 200) || null });
        continue;
      }
      for (const [j, t] of cab.entries()) {
        if (!t || t === 'fecha' || IGNORADAS.has(t)) continue;
        const v = celdas[j];
        if (TEMA.has(t)) { programa.push({ ...base, tema: corto(v, 200) ?? '' }); continue; }
        if (t !== 'grupo' && conocido(t)) ver({ fecha: base.fecha, titulo: t, bloque: false });
        if (!textoCelda(v)) continue;
        if (t === 'grupo') {
          const n = normalizar(textoCelda(v));
          const g = grupos.find((x) => normalizar(x.nombre) === n || normalizar(x.nombre) === `grupo ${n}`);
          salida.push({ ...base, texto_puesto: `Limpieza: ${textoCelda(v)}`.slice(0, 160), grupo_id: g?.id ?? null, ...(g ? {} : { error: 'No existe ese grupo de limpieza' }) });
        } else {
          for (const nombre of nombresDe(v)) salida.push({ ...base, titulo: t, texto_puesto: textoCelda(encabezados[j]).slice(0, 160), nombre });
        }
      }
    }
  }
  return { crudas: salida, programa, vistos: [...vistos.values()] };
}
