// Aplica migraciones nuevas, actualiza rutinas y regenera los triggers de auditoría.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import mysql from 'mysql2/promise';
import { claveApp } from '../src/clave-app.ts';
import { cargarEntorno, raiz } from './entorno.ts';

type Conexion = mysql.Connection;
const huella = (t: string) => createHash('sha256').update(t.replaceAll('\r\n', '\n')).digest('hex');

// Tablas auditadas y las columnas que nunca se copian al historial.
const AUDITADAS: Record<string, string[]> = {
  usuarios: ['password_hash', 'ultimo_acceso_en', 'actualizado_en'],
  usuario_identidades: ['sujeto'],
  usuario_preferencias: [],
  congregaciones: ['desfase_utc_min'],
  congregacion_dias_reunion: [],
  invitaciones: ['codigo'],
  membresias: [],
  membresias_permisos: [],
  roles_permisos: [],
  personas: [],
  grupos_limpieza: [],
  grupos_predicacion: [],
  semanas: [],
  reuniones: [],
  puestos: [],
  reunion_partes: [],
  asignaciones: ['actualizado_en'],
  limpieza_turnos: [],
  puestos_autorizados: [],
  sonido_ajustes: [],
  meses_cargados: [],
  reunion_materiales: [],
  archivos: [],
  importaciones: [],
  informes: ['actualizado_en'],
  zonas: [],
  territorios: [],
  territorio_cambios: [],
  salidas_predicacion: [],
  anuncios: [],
  correo_plantillas: [],
};

function sentencias(sql: string) {
  const salida: string[] = [];
  let fin = ';', actual = '';
  for (const linea of sql.replaceAll('\r\n', '\n').split('\n')) {
    const d = /^DELIMITER\s+(\S+)/.exec(linea);
    if (d) { fin = d[1]!; continue; }
    if (!actual && (/^\s*--/.test(linea) || !linea.trim())) continue;
    actual += linea + '\n';
    if (linea.trimEnd().endsWith(fin)) {
      salida.push(actual.trimEnd().slice(0, -fin.length));
      actual = '';
    }
  }
  if (actual.trim()) throw new Error(`Sentencia sin cerrar: ${actual.slice(0, 80)}`);
  return salida;
}

async function triggersAuditoria(bd: Conexion, base: string) {
  const [cols] = await bd.query<mysql.RowDataPacket[]>(
    `SELECT TABLE_NAME t, COLUMN_NAME c, COLUMN_KEY k FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME, ORDINAL_POSITION`, [base]);
  const sql: string[] = [];
  for (const [tabla, ocultas] of Object.entries(AUDITADAS)) {
    const todas = cols.filter((x) => x.t === tabla);
    if (!todas.length) throw new Error(`Auditoría: no existe la tabla ${tabla}`);
    const visibles = todas.map((x) => x.c as string).filter((c) => !ocultas.includes(c));
    const pk = todas.find((x) => x.c === 'id') ?? todas.find((x) => x.k === 'PRI')!;
    const conCong = tabla === 'congregaciones' ? 'id' : visibles.includes('congregacion_id') ? 'congregacion_id' : null;
    const json = (f: string) => `JSON_OBJECT(${visibles.map((c) => `'${c}', ${f}.\`${c}\``).join(', ')})`;
    const alta = (f: string, accion: string, antes: string, despues: string) =>
      `INSERT INTO auditoria (congregacion_id, usuario_id, origen, accion, tabla, registro_id, antes, despues, ip, peticion)
       VALUES (${conCong ? `${f}.${conCong}` : '@app_congregacion'}, @app_usuario, COALESCE(@app_origen, USER()), '${accion}', '${tabla}',
               ${tabla === 'correo_plantillas' ? 0 : `${f}.${pk.c}`}, ${antes}, ${despues}, @app_ip, @app_peticion);`;
    const crear = (sufijo: string, evento: string, cuerpo: string) => sql.push(
      `DROP TRIGGER IF EXISTS au_${tabla}_${sufijo}`,
      `CREATE TRIGGER au_${tabla}_${sufijo} AFTER ${evento} ON ${tabla} FOR EACH ROW BEGIN ${cuerpo} END`);
    crear('alta', 'INSERT', alta('NEW', 'alta', 'NULL', json('NEW')));
    crear('cambio', 'UPDATE',
      `IF NOT (${visibles.map((c) => `OLD.\`${c}\` <=> NEW.\`${c}\``).join(' AND ')}) THEN
       ${alta('NEW', 'cambio', json('OLD'), json('NEW'))} END IF;`);
    crear('baja', 'DELETE', alta('OLD', 'baja', json('OLD'), 'NULL'));
  }
  for (const evento of ['UPDATE', 'DELETE']) {
    sql.push(`DROP TRIGGER IF EXISTS au_inmutable_${evento.toLowerCase()}`,
      `CREATE TRIGGER au_inmutable_${evento.toLowerCase()} BEFORE ${evento} ON auditoria FOR EACH ROW
       SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La auditoría no se modifica'`);
  }
  return sql;
}

export async function migrar(base = process.env.DB_NOMBRE!) {
  if (!/^\w+$/.test(base)) throw new Error('Nombre de base inválido');
  const { DB_HOST, DB_PUERTO, DB_ADMIN_USUARIO, DB_ADMIN_CLAVE, DB_USUARIO, DB_SSL } = process.env;
  const bd = await mysql.createConnection({
    host: DB_HOST, port: Number(DB_PUERTO), user: DB_ADMIN_USUARIO, password: DB_ADMIN_CLAVE,
    charset: 'utf8mb4_unicode_ci', ...(DB_SSL === 'si' ? { ssl: { rejectUnauthorized: true } } : {}),
  });
  try {
    await bd.query(`CREATE DATABASE IF NOT EXISTS \`${base}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await bd.changeUser({ database: base });
    await bd.query("SET SESSION sql_mode = 'STRICT_TRANS_TABLES,NO_ZERO_DATE,NO_ZERO_IN_DATE,ERROR_FOR_DIVISION_BY_ZERO', time_zone = '+00:00', @app_origen = 'migracion'");
    await bd.query(`CREATE TABLE IF NOT EXISTS migraciones (
      nombre VARCHAR(120) PRIMARY KEY, huella CHAR(64) NOT NULL,
      aplicada_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB`);
    const [filas] = await bd.query<mysql.RowDataPacket[]>('SELECT nombre, huella FROM migraciones');
    const hechas = new Map(filas.map((f) => [f.nombre as string, f.huella as string]));

    const aplicar = async (nombre: string, sql: string[], texto: string) => {
      for (const s of sql) {
        try { await bd.query(s); } catch (e) {
          throw new Error(`${nombre}: ${(e as Error).message}\n${s.slice(0, 300)}`, { cause: e });
        }
      }
      await bd.query('REPLACE INTO migraciones (nombre, huella) VALUES (?, ?)', [nombre, huella(texto)]);
      console.log(`  aplicado ${nombre}`);
    };

    for (const f of readdirSync(join(raiz, 'db/migraciones')).filter((x) => x.endsWith('.sql')).sort()) {
      const texto = readFileSync(join(raiz, 'db/migraciones', f), 'utf8');
      if (!hechas.has(f)) await aplicar(f, sentencias(texto), texto);
      else if (hechas.get(f) !== huella(texto)) {
        throw new Error(`${f} ya se aplicó y después cambió. Creá una migración nueva en lugar de editarla.`);
      }
    }
    for (const f of readdirSync(join(raiz, 'db/rutinas')).filter((x) => x.endsWith('.sql')).sort()) {
      const texto = readFileSync(join(raiz, 'db/rutinas', f), 'utf8');
      if (hechas.get(`rutinas/${f}`) !== huella(texto)) await aplicar(`rutinas/${f}`, sentencias(texto), texto);
    }
    const triggers = await triggersAuditoria(bd, base);
    const texto = triggers.join('\n');
    if (hechas.get('triggers_auditoria') !== huella(texto)) await aplicar('triggers_auditoria', triggers, texto);

    if (DB_USUARIO !== DB_ADMIN_USUARIO) {
      const origen = DB_HOST === '127.0.0.1' ? 'localhost' : '%';
      await bd.query('CREATE USER IF NOT EXISTS ?@? IDENTIFIED BY ?', [DB_USUARIO, origen, claveApp()]);
      await bd.query('ALTER USER ?@? IDENTIFIED BY ?', [DB_USUARIO, origen, claveApp()]); // por si cambió la clave
      await bd.query(`GRANT SELECT, INSERT, UPDATE, DELETE, EXECUTE, CREATE TEMPORARY TABLES ON \`${base}\`.* TO ?@?`, [DB_USUARIO, origen]);
    }
    const [[ev]] = await bd.query<mysql.RowDataPacket[]>('SELECT @@event_scheduler e') as any;
    if (ev.e !== 'ON') console.warn('AVISO: event_scheduler está apagado; no se generarán semanas ni recordatorios.');
  } finally { await bd.end(); }
}

if (import.meta.main) {
  cargarEntorno();
  const { asegurarMysql, cerrarMysql } = await import('./mysql-local.ts');
  const p = await asegurarMysql();
  await migrar();
  console.log('Base de datos al día.');
  if (p) await cerrarMysql();
}
