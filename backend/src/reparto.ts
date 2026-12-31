/** Reparte las tareas de sonido de un mes. No toca la base: recibe los datos y devuelve quién va en cada lugar. */
export interface Tarea { id: number; cupo: number; tipo: string; autorizados: number[] }
export interface Fecha {
  id: number; tipo: string;
  /** Las reuniones de al lado del mes solo sirven para no repetir tarea; no suman ni se completan. */
  delMes: boolean;
  /** Tienen una parte ese día: no pueden estar en sonido. */
  ocupados: Set<number>;
  /** Lo que no se toca: tarea -> lugar -> hermano. */
  fijos: Map<number, Map<number, number>>;
  /** Si ya pasó, no se completa. */
  cerrada: boolean;
}
export interface Lugar { reunion: number; tarea: number; lugar: number; persona: number | null }

const VACIO = 1e6, CARGA = 100, REPITE_TAREA = 25, SEGUIDAS = 15, INTENTOS = 24, INTENTOS_SI_FALTA = 200, MAX_MS = 250;

/** Azar repetible: con la misma semilla sale el mismo cronograma. */
function azar(semilla: number) {
  let a = semilla >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * Obligatorio: autorizado, sin otra parte ese día, una sola tarea por reunión y nunca la misma tarea en dos reuniones seguidas.
 * Después busca que trabajen todos, parejo, rotando de tarea y sin ir a dos reuniones seguidas si se puede evitar.
 * Si nadie cumple, el lugar queda vacío para que lo resuelva una persona.
 */
export function repartir(fechas: Fecha[], tareas: Tarea[], semilla = 1): Lugar[] {
  const lugares = fechas.flatMap((f, i) => (!f.delMes || f.cerrada ? [] : tareas.filter((t) => t.tipo === 'ambas' || t.tipo === f.tipo).flatMap((t) =>
    Array.from({ length: t.cupo }, (_, k) => ({ i, t, lugar: k + 1 })).filter((l) => !f.fijos.get(t.id)?.has(l.lugar)))));
  let mejor: { costo: number; quien: (number | null)[] } = { costo: Infinity, quien: lugares.map(() => null) };

  // Corre en el mismo hilo que atiende a todos: pasado ese tiempo se queda con lo mejor que encontró.
  const hasta = performance.now() + MAX_MS;
  for (let intento = 0; lugares.length && (!intento || performance.now() < hasta) && intento < (mejor.costo < VACIO ? INTENTOS : INTENTOS_SI_FALTA); intento++) {
    const r = azar(semilla * 1000 + intento);
    const hace = fechas.map((f) => { const m = new Map<number, Set<number>>(); for (const [t, l] of f.fijos) for (const p of l.values()) m.set(p, (m.get(p) ?? new Set()).add(t)); return m; });
    const carga = new Map<number, number>(), veces = new Map<string, number>();
    const sumar = (mapa: Map<any, number>, k: any, n: number) => mapa.set(k, (mapa.get(k) ?? 0) + n);
    fechas.forEach((f, i) => { if (f.delMes) for (const [p, ts] of hace[i]!) for (const t of ts) { sumar(carga, p, 1); sumar(veces, `${p}:${t}`, 1); } });
    const puede = (i: number, t: number, p: number) => !fechas[i]!.ocupados.has(p) && !hace[i]!.has(p) && !hace[i - 1]?.get(p)?.has(t) && !hace[i + 1]?.get(p)?.has(t);
    // Lo que cuesta sumar uno más: crece con lo que ya trabajó, así el que menos hizo sale primero.
    const costo = (i: number, t: number, p: number) => (2 * (carga.get(p) ?? 0) + 1) * CARGA + (2 * (veces.get(`${p}:${t}`) ?? 0) + 1) * REPITE_TAREA + (Number(!!hace[i - 1]?.has(p)) + Number(!!hace[i + 1]?.has(p))) * SEGUIDAS;
    const poner = (i: number, t: number, p: number) => { hace[i]!.set(p, new Set([t])); sumar(carga, p, 1); sumar(veces, `${p}:${t}`, 1); };
    const sacar = (i: number, t: number, p: number) => { hace[i]!.delete(p); sumar(carga, p, -1); sumar(veces, `${p}:${t}`, -1); };

    const quien: (number | null)[] = lugares.map(() => null);
    const elegir = (n: number, ruido: number) => {
      const { i, t } = lugares[n]!;
      let bueno: number | null = null, menor = Infinity;
      for (const p of t.autorizados) if (puede(i, t.id, p)) { const c = costo(i, t.id, p) + r() * ruido; if (c < menor) { menor = c; bueno = p; } }
      return bueno;
    };
    // Primero lo más difícil de cubrir: las tareas con menos hermanos libres.
    const libres = lugares.map(({ i, t }) => t.autorizados.filter((p) => !fechas[i]!.ocupados.has(p)).length + r());
    const orden = lugares.map((_, n) => n).sort((a, b) => libres[a]! - libres[b]!);
    for (const n of orden) { const p = elegir(n, 60); if (p !== null) { quien[n] = p; poner(lugares[n]!.i, lugares[n]!.t.id, p); } }
    // Y después se saca a cada uno y se prueba si otro conviene más, hasta que no mejore.
    for (let vuelta = 0, mejora = true; mejora && vuelta < 12; vuelta++) {
      mejora = false;
      for (const n of orden) {
        const { i, t } = lugares[n]!, antes = quien[n]!;
        if (antes !== null) sacar(i, t.id, antes);
        const p = elegir(n, 0);
        const cambia = p !== null && (antes === null || costo(i, t.id, p) < costo(i, t.id, antes));
        const queda = cambia ? p : antes;
        if (queda !== null) poner(i, t.id, queda);
        if (cambia) { quien[n] = p; mejora = true; }
      }
    }
    let total = quien.filter((p) => p === null).length * VACIO;
    for (const n of carga.values()) total += n * n * CARGA;
    for (const n of veces.values()) total += n * n * REPITE_TAREA;
    hace.forEach((h, i) => { for (const p of h.keys()) if (hace[i + 1]?.has(p)) total += SEGUIDAS; });
    if (total < mejor.costo) mejor = { costo: total, quien };
  }
  return lugares.map((l, n) => ({ reunion: fechas[l.i]!.id, tarea: l.t.id, lugar: l.lugar, persona: mejor.quien[n]! }));
}
