import type { PoolConnection } from 'mysql2/promise';
import { ejecutar, filas } from './bd.ts';

const TIPOS = ['entre_semana', 'fin_de_semana'] as const;
export type TipoReunion = (typeof TIPOS)[number];

/** Si el mes está confirmado como completo, y qué reuniones por delante siguen sin nadie asignado. */
export async function estadoMes(cong: number, mes: string, c?: PoolConnection) {
  const [marcas, pendientes] = await Promise.all([
    filas('SELECT tipo FROM meses_cargados WHERE congregacion_id = ? AND mes = ?', [cong, mes], c),
    filas(`SELECT r.tipo, r.fecha, EXISTS (SELECT 1 FROM asignaciones a JOIN puestos p ON p.id = a.puesto_id AND p.area_id = 2 WHERE a.reunion_id = r.id) AS cargada
      FROM reuniones r WHERE r.congregacion_id = ? AND r.estado = 'programada' AND r.fecha BETWEEN GREATEST(?, fn_hoy(?)) AND LAST_DAY(?) ORDER BY r.fecha`, [cong, `${mes}-01`, cong, `${mes}-01`], c),
  ]);
  const listos = TIPOS.filter((t) => marcas.some((m) => m.tipo === t));
  return { listos, completo: listos.length === TIPOS.length, quedan: pendientes.length, faltan: pendientes.filter((r) => !r.cargada).map((r) => ({ tipo: r.tipo as TipoReunion, fecha: r.fecha as string })) };
}

export const marcarMes = (c: PoolConnection, cong: number, mes: string, tipos: readonly TipoReunion[] = TIPOS) =>
  ejecutar(c, 'INSERT IGNORE INTO meses_cargados (congregacion_id, mes, tipo) VALUES ?', [tipos.map((t) => [cong, mes, t])]);
export const desmarcarMes = (c: PoolConnection, cong: number, mes: string) => ejecutar(c, 'DELETE FROM meses_cargados WHERE congregacion_id = ? AND mes = ?', [cong, mes]);
