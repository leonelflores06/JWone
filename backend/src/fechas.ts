import { z } from 'zod';

/** Fechas siempre como AAAA-MM-DD, sin horas ni husos. */
export function sumarDias(f: string, n: number) {
  const d = new Date(`${f}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const lunesDe = (f: string) => sumarDias(f, -((new Date(`${f}T00:00:00Z`).getUTCDay() + 6) % 7));

const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
/** "Martes 05/01/2027": así se escriben en los Excel y así se vuelven a leer. */
export const conDia = (f: string) => `${DIAS[new Date(`${f}T00:00:00Z`).getUTCDay()]} ${f.split('-').reverse().join('/')}`;
export const mesValido = z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/, 'Mes inválido');
