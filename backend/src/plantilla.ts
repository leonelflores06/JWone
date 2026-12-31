import type { Fila } from './bd.ts';
import { crear, encabezado, normalizar } from './excel.ts';
import { conDia } from './fechas.ts';

/** "Seamos mejores maestros 2" y "Seamos mejores maestros 3" son la misma parte: cuántas hay depende de la semana. */
export const sinNumero = (nombre: string) => normalizar(nombre).replace(/ \d+$/, '');
/** Título de una parte que hace quien da el discurso, cuando todavía no se sabe quién es. */
export const A_CARGO = 'A cargo del discursante';
export const esFinal = (nombre: string) => /final|conclusi/i.test(nombre);

const COLOR: Record<string, string> = { general: '#3d3d3d', tesoros: '#2a6078', maestros: '#a06a00', vida: '#9b1c1c' };
const ORDEN = ['tesoros', 'maestros', 'vida'];
const letra = (n: number): string => (n < 26 ? '' : letra(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + (n % 26));

const AYUDA = 'Escribí los títulos y elegí cada nombre de la lista. Lo que quede vacío se toma como que no hay nadie asignado.';

/** Un Excel parecido a los cuadros de siempre, con las fechas puestas y lo demás para completar. */
export function armarPlantilla({ reuniones, puestos, personas }: { reuniones: Fila[]; puestos: Fila[]; personas: string[] }) {
  const celda = (tipo: typeof String | typeof Number = String) => ({ value: undefined, type: tipo, backgroundColor: '#fffaeb', borderStyle: 'thin', borderColor: '#d9cfb4', wrap: true, alignVertical: 'center' });
  const de2 = puestos.filter((p) => p.area_id === 2);
  const para = (lista: Fila[], tipo: string) => lista.filter((p) => p.tipo_reunion === 'ambas' || p.tipo_reunion === tipo);
  const hojas: any[] = [];

  const semana = reuniones.filter((r) => r.tipo === 'entre_semana');
  if (de2.length && semana.length) {
    const suyos = para(de2, 'entre_semana');
    const orden = [
      ...suyos.filter((p) => p.seccion === 'general' && !esFinal(p.nombre)),
      ...ORDEN.flatMap((s) => suyos.filter((p) => p.seccion === s)),
      ...suyos.filter((p) => p.seccion === 'general' && esFinal(p.nombre)),
    ];
    const data: any[][] = [[{ value: AYUDA, type: String, columnSpan: 5, wrap: true, height: 34, alignVertical: 'center' }, null, null, null, null]];
    const listas: string[] = [];
    for (const r of semana) {
      const titulo = (value: string) => ({ value, type: String, fontWeight: 'bold', textColor: '#ffffff', backgroundColor: '#3a3222', alignVertical: 'center', height: 24 });
      data.push([], [conDia(r.fecha), 'Título', 'Minutos', 'Asignado', 'Ayudante o lector'].map(titulo));
      for (const t of ['Lectura semanal', 'Canciones']) data.push([{ value: t, type: String, fontWeight: 'bold' }, celda()]);
      for (const p of orden) {
        data.push([{ value: p.nombre.replace(/ \d+$/, ''), type: String, fontWeight: 'bold', textColor: COLOR[p.seccion], alignVertical: 'center' },
          p.seccion === 'general' ? null : celda(), p.seccion === 'general' ? null : celda(Number),
          celda(), p.cupo > 1 ? celda() : null]);
        listas.push(`D${data.length}:E${data.length}`);
      }
    }
    hojas.push({ sheet: 'Entre semana', data, listas, columns: [{ width: 34 }, { width: 58 }, { width: 10 }, { width: 28 }, { width: 28 }] });
  }

  /** Una fila por reunión y una columna por hermano: un puesto de dos ocupa dos columnas con el mismo título. */
  const tabla = (sheet: string, suyas: Fila[], lista: Fila[], ayuda: string, conTema = false) => {
    if (!suyas.length || !lista.length) return;
    const cols = lista.flatMap((p) => [
      ...Array.from({ length: p.cupo }, () => ({ nombre: p.nombre as string, lista: true })),
      ...(conTema && /discurso/i.test(p.nombre) ? [{ nombre: 'Tema del discurso', lista: false }] : []),
    ]);
    const data = [[{ value: ayuda, type: String, columnSpan: 4, wrap: true, height: 34, alignVertical: 'center' }, null, null, null], ['Fecha', ...cols.map((c) => c.nombre)].map(encabezado),
      ...suyas.map((r) => [{ value: conDia(r.fecha), type: String, fontWeight: 'bold', height: 24, alignVertical: 'center' }, ...cols.map(() => celda())])];
    const listas = cols.flatMap((c, i) => (c.lista ? [`${letra(i + 1)}3:${letra(i + 1)}${suyas.length + 2}`] : []));
    hojas.push({ sheet, data, listas, columns: [{ width: 24 }, ...cols.map(() => ({ width: 25 }))] });
  };
  tabla('Fin de semana', reuniones.filter((r) => r.tipo === 'fin_de_semana'), para(de2, 'fin_de_semana'), `${AYUDA} En la oración final podés escribir Discursante.`, true);
  tabla('Sonido', reuniones, puestos.filter((p) => p.area_id === 1), AYUDA);
  tabla('Acomodadores y limpieza', reuniones, puestos.filter((p) => p.area_id > 2), AYUDA);

  hojas.push({ sheet: 'Hermanos', data: [['Nombre'].map(encabezado), ...personas.map((n) => [{ value: n, type: String }])], columns: [{ width: 34 }] });
  return crear(hojas, `Hermanos!$A$2:$A$${personas.length + 200}`);
}
