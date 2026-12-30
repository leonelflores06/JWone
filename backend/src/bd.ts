import mysql, { type PoolConnection, type ResultSetHeader, type RowDataPacket } from 'mysql2/promise';
import { config } from './config.ts';

export type Fila = Record<string, any>;
export interface Contexto { usuario?: number | null; congregacion?: number | null; ip?: string | null; peticion?: string | null }

export const pool = mysql.createPool({
  ...config.bd,
  ssl: config.bd.ssl ? { rejectUnauthorized: true } : undefined,
  charset: 'utf8mb4_unicode_ci', timezone: 'Z', dateStrings: ['DATE'], decimalNumbers: true,
  connectionLimit: 10, stringifyObjects: true,
});
pool.pool.on('connection', (c) => {
  c.query("SET SESSION time_zone = '+00:00', sql_mode = 'STRICT_TRANS_TABLES,NO_ZERO_DATE,NO_ZERO_IN_DATE,ERROR_FOR_DIVISION_BY_ZERO'");
  c.query('SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED');
});

type Ejecutor = Pick<PoolConnection, 'query'>;

export async function filas(sql: string, params: unknown[] = [], c: Ejecutor = pool): Promise<Fila[]> {
  return (await c.query<RowDataPacket[]>(sql, params))[0];
}
export async function una(sql: string, params: unknown[] = [], c: Ejecutor = pool): Promise<Fila | undefined> {
  return (await filas(sql, params, c))[0];
}
export async function ejecutar(c: PoolConnection, sql: string, params: unknown[] = []) {
  return (await c.query<ResultSetHeader>(sql, params))[0];
}

/**
 * Toda escritura pasa por acá: es una transacción y deja dicho quién fue para los triggers de auditoría.
 * Si MySQL la cancela por choque con otra (deadlock), se repite: `tarea` no debe tener efectos fuera de la base.
 */
export async function escribir<T>(ctx: Contexto, tarea: (c: PoolConnection) => Promise<T>): Promise<T> {
  for (let intento = 1; ; intento++) {
    try { return await transaccion(ctx, tarea); } catch (e: any) {
      if (e?.code !== 'ER_LOCK_DEADLOCK' || intento === 4) throw e;
      await new Promise((r) => setTimeout(r, Math.random() * 50 * intento));
    }
  }
}

async function transaccion<T>(ctx: Contexto, tarea: (c: PoolConnection) => Promise<T>): Promise<T> {
  const c = await pool.getConnection();
  try {
    await c.query("SET @app_origen = 'app', @app_usuario = ?, @app_congregacion = ?, @app_ip = ?, @app_peticion = ?",
      [ctx.usuario ?? null, ctx.congregacion ?? null, ctx.ip ?? null, ctx.peticion ?? null]);
    await c.beginTransaction();
    const r = await tarea(c);
    await c.commit();
    c.release();
    return r;
  } catch (e) {
    // Si ni el rollback funciona, la conexión no vuelve al pool.
    await c.rollback().then(() => c.release(), () => c.destroy());
    throw e;
  }
}
