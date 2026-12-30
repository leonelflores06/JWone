// Carga una congregación de ejemplo con nombres inventados. Solo para probar en local.
import { randomBytes } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { cargarEntorno, raiz } from './entorno.ts';

cargarEntorno();
if (process.env.NODE_ENV === 'production') throw new Error('La demo no se carga en producción');
const { ejecutar, escribir, filas, pool, una } = await import('../src/bd.ts');
const { cifrarClave } = await import('../src/seguridad.ts');

if (await una("SELECT id FROM usuarios WHERE correo = 'admin@demo.test'")) {
  console.log('La demo ya está cargada. La clave está en .env (DEMO_CLAVE).');
} else {
  const clave = process.env.DEMO_CLAVE ?? randomBytes(6).toString('hex');
  if (!process.env.DEMO_CLAVE) appendFileSync(join(raiz, '.env'), `\n# Clave de las cuentas *@demo.test\nDEMO_CLAVE=${clave}\n`);
  const hash = await cifrarClave(clave);
  await escribir({}, async (c) => {
    const alta = async (nombre: string, apellido: string, correo: string) => (await ejecutar(c,
      'INSERT INTO usuarios (nombre, apellido, correo, password_hash, correo_verificado_en) VALUES (?, ?, ?, ?, UTC_TIMESTAMP())', [nombre, apellido, correo, hash])).insertId;
    const admin = await alta('Andrés', 'Molina', 'admin@demo.test');
    await c.query('CALL sp_crear_congregacion(?, ?, ?, ?, ?, 1, @cong)', [admin, 'Demostración', 'Buenos Aires', 'America/Argentina/Buenos_Aires', -180]);
    const cong = (await una('SELECT @cong AS id', [], c))!.id;
    await ejecutar(c, "INSERT INTO invitaciones (congregacion_id, codigo, max_usos, vence_en, creado_por) VALUES (?, 'DEMQ234567', 50, UTC_TIMESTAMP() + INTERVAL 30 DAY, ?)", [cong, admin]);
    for (const [n, a, correo, rol] of [['Ernesto', 'Vidal', 'anciano@demo.test', 2], ['Sergio', 'Ríos', 'siervo@demo.test', 3], ['Marta', 'Campos', 'hermana@demo.test', 5]] as const) {
      const u = await alta(n, a, correo);
      await c.query("CALL sp_unirse_con_codigo(?, 'DEMQ234567', @x)", [u]);
      await ejecutar(c, 'UPDATE membresias SET rol_id = ? WHERE usuario_id = ?', [rol, u]);
    }
    for (const n of ['Bruno Peralta', 'Tomás Rivero', 'Iván Sosa', 'Luis Mena', 'Pablo Arce', 'Julio Ferro', 'Nicolás Lugo', 'Daniel Ibarra', 'Clara Benítez', 'Rosa Nieva', 'Elena Prado', 'Lucía Toledo']) {
      await ejecutar(c, 'INSERT INTO personas (congregacion_id, nombre) VALUES (?, ?)', [cong, n]);
    }
    await ejecutar(c, 'UPDATE personas p SET grupo_predicacion_id = (SELECT MIN(id) FROM grupos_predicacion WHERE congregacion_id = ?) + MOD(p.id, 5) WHERE congregacion_id = ?', [cong, cong]);
    const gente = (await filas('SELECT id FROM personas WHERE congregacion_id = ? ORDER BY id', [cong], c)).map((p) => p.id);
    let i = 0;
    const lugares = await filas(`SELECT r.id AS r, p.id AS p, p.cupo FROM reuniones r JOIN puestos p ON p.congregacion_id = r.congregacion_id AND p.tipo_reunion IN ('ambas', r.tipo)
      WHERE r.congregacion_id = ? AND r.fecha < fn_hoy(?) + INTERVAL 21 DAY ORDER BY r.fecha, p.area_id, p.orden`, [cong, cong], c);
    for (const l of lugares) for (let k = 1; k <= l.cupo; k++) await ejecutar(c, 'INSERT INTO asignaciones (congregacion_id, reunion_id, puesto_id, lugar, persona_id) VALUES (?, ?, ?, ?, ?)', [cong, l.r, l.p, k, gente[i++ % gente.length]]);
    await ejecutar(c, 'INSERT INTO territorios (congregacion_id, numero) VALUES ?', [Array.from({ length: 140 }, (_, n) => [cong, n + 1])]);
    const lunes = (await una('SELECT fn_lunes(fn_hoy(?)) AS l', [cong], c))!.l;
    for (const [d, h, donde] of [[0, '09:00', 'Belgrano y San Juan'], [2, '17:45', 'Plaza Central'], [3, '09:00', 'Mitre y Sarmiento'], [5, '10:00', 'Salón del Reino']] as const) {
      await ejecutar(c, 'INSERT INTO salidas_predicacion (congregacion_id, fecha, hora, punto_encuentro, conductor_id, creado_por) VALUES (?, ? + INTERVAL ? DAY, ?, ?, ?, ?)', [cong, lunes, d, h, donde, gente[d], admin]);
    }
    await ejecutar(c, "INSERT INTO anuncios (congregacion_id, titulo, cuerpo, creado_por) VALUES (?, 'Bienvenidos a la app', 'Este es un anuncio de ejemplo. Los ancianos pueden publicar textos, fotos y PDF.', ?)", [cong, admin]);
  });
  console.log('Demo cargada: admin@demo.test, anciano@demo.test, siervo@demo.test y hermana@demo.test. La clave está en .env (DEMO_CLAVE).');
}
await pool.end();
