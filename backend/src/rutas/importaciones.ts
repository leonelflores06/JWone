import { type Request, Router } from 'express';
import { z } from 'zod';
import { ejecutar, escribir, type Fila, filas, una } from '../bd.ts';
import { abrir, type Celda, claveNombre, crear, distancia, encabezado, leerFecha, nombresDe, normalizar } from '../excel.ts';
import { ErrorApp, exigir, id, noExiste, subir, validar } from '../http.ts';
import { lunesDe } from './programa.ts';

export const importaciones = Router();
const PERMISO = { asignaciones: 'asignaciones.importar', personas: 'miembros.gestionar' } as const;
const AREA_PERMISO: Record<number, string> = { 1: 'asignaciones.sonido', 2: 'asignaciones.reunion', 3: 'asignaciones.acomodadores', 4: 'limpieza.gestionar' };

interface FilaPrevia {
  fila: number; texto_fecha?: string | null; texto_puesto?: string | null; texto_persona?: string | null; detalle?: string | null;
  clave_persona?: string | null; reunion_id?: number | null; puesto_id?: number | null; lugar?: number | null; grupo_id?: number | null; persona_id?: number | null;
  estado: 'lista' | 'revisar' | 'persona_nueva' | 'error'; mensaje?: string | null;
}

// Cómo suelen llamar a los puestos en las planillas -> nombre con el que nace la congregación.
const ALIAS: Record<string, string> = {
  audio: 'sonido', consola: 'sonido', microfono: 'microfonistas', microfonos: 'microfonistas', microfonista: 'microfonistas',
  acomodador: 'acomodadores', conductor: 'estudio de la atalaya', atalaya: 'estudio de la atalaya', orador: 'discurso publico',
  discursante: 'discurso publico', discurso: 'discurso publico', 'limpieza': 'responsable de limpieza', perlas: 'busquemos perlas escondidas',
  tesoros: 'tesoros de la biblia', 'estudio biblico': 'estudio biblico de la congregacion',
};

function buscarPuesto(titulo: string, puestos: Fila[], tipo: string) {
  const posibles = puestos.filter((p) => p.tipo_reunion === 'ambas' || p.tipo_reunion === tipo);
  const n = normalizar(titulo);
  if (!n) return;
  const exacto = (x: string) => posibles.find((p) => normalizar(p.nombre) === x);
  const palabras = n.split(' ');
  const parecidos = posibles.filter((p) => { const q = normalizar(p.nombre).split(' '); return palabras.every((w) => q.includes(w)); });
  return exacto(n) ?? (ALIAS[n] ? exacto(ALIAS[n]) : undefined) ?? (parecidos.length === 1 ? parecidos[0] : undefined);
}

function crearBuscadorPersonas(personas: Fila[]) {
  const claves = personas.map((p) => ({ p, k: claveNombre(p.nombre) }));
  return (nombre: string): Pick<FilaPrevia, 'texto_persona' | 'clave_persona' | 'persona_id' | 'estado' | 'mensaje'> => {
    const k = claveNombre(nombre);
    const base = { texto_persona: nombre.slice(0, 160), clave_persona: k.slice(0, 160) };
    const iguales = claves.filter((x) => x.k === k);
    if (iguales.length === 1) return { ...base, persona_id: iguales[0]!.p.id, estado: 'lista' };
    if (iguales.length > 1) return { ...base, persona_id: iguales[0]!.p.id, estado: 'revisar', mensaje: 'Hay más de un hermano con ese nombre' };
    const cerca = claves.map((x) => ({ ...x, d: distancia(k, x.k) })).filter((x) => x.d <= 2 && k.length >= 8).sort((a, b) => a.d - b.d);
    if (cerca.length && (cerca.length === 1 || cerca[0]!.d < cerca[1]!.d)) return { ...base, persona_id: cerca[0]!.p.id, estado: 'revisar', mensaje: `Se parece a ${cerca[0]!.p.nombre}` };
    return { ...base, persona_id: null, estado: 'persona_nueva', mensaje: 'No está en la lista: se va a agregar' };
  };
}

const COLUMNAS_LISTA: Record<string, string> = {
  puesto: 'puesto', asignacion: 'puesto', parte: 'puesto', nombre: 'persona', hermano: 'persona', persona: 'persona', asignado: 'persona',
  detalle: 'detalle', tema: 'detalle', titulo: 'detalle',
};
const IGNORADAS = new Set(['dia', 'area', 'hora', 'semana', 'reunion']);
const textoCelda = (v: Celda) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '').trim());

/** Entiende dos formas: lista (fecha, puesto, nombre) y grilla (una columna por puesto). Admite varias tablas por hoja. */
function interpretarAsignaciones(hojas: { data: Celda[][] }[], hoy: string, puestos: Fila[], grupos: Fila[]) {
  const salida: (Omit<FilaPrevia, 'estado'> & { fecha: string | null; titulo?: string; nombre?: string; error?: string })[] = [];
  for (const h of hojas) {
    let cab: string[] | null = null;
    for (const [i, celdas] of h.data.entries()) {
      const norm = celdas.map((c) => (typeof c === 'string' ? normalizar(c) : ''));
      if (norm.includes('fecha')) {
        cab = norm;
        const lista = cab.some((x) => COLUMNAS_LISTA[x] === 'puesto') && cab.some((x) => COLUMNAS_LISTA[x] === 'persona');
        if (!lista) for (const [j, t] of cab.entries()) {
          if (t && t !== 'fecha' && t !== 'grupo' && !IGNORADAS.has(t) && !['entre_semana', 'fin_de_semana'].some((x) => buscarPuesto(t, puestos, x))) {
            salida.push({ fila: i + 1, fecha: hoy, texto_puesto: textoCelda(celdas[j]).slice(0, 160), error: 'No hay ningún puesto con ese nombre' });
          }
        }
        continue;
      }
      if (!cab || !celdas.some((c) => textoCelda(c))) continue;
      const cFecha = celdas[cab.indexOf('fecha')];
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
        if (!textoCelda(v)) continue;
        if (t === 'grupo') {
          const n = normalizar(textoCelda(v));
          const g = grupos.find((x) => normalizar(x.nombre) === n || normalizar(x.nombre) === `grupo ${n}`);
          salida.push({ ...base, texto_puesto: `Limpieza: ${textoCelda(v)}`.slice(0, 160), grupo_id: g?.id ?? null, ...(g ? {} : { error: 'No existe ese grupo de limpieza' }) });
        } else {
          for (const nombre of nombresDe(v)) salida.push({ ...base, titulo: t, texto_puesto: textoCelda(h.data.find((x) => normalizar(textoCelda(x[j])) === t)?.[j] ?? t).slice(0, 160), nombre });
        }
      }
    }
  }
  return salida;
}

const tipoImportacion = (req: Request) => validar(z.enum(['asignaciones', 'personas']), req.params.tipo);
importaciones.post('/importaciones/:tipo', (req, _res, next) => { exigir(req, PERMISO[tipoImportacion(req)]); next(); }, subir, async (req, res) => {
  const tipo = tipoImportacion(req);
  if (!req.file) throw new ErrorApp(400, 'Elegí un archivo de Excel');
  const cong = req.miembro!.congregacion;
  const hojas = await abrir(req.file.buffer);

  const { hoy } = (await una('SELECT fn_hoy(?) AS hoy', [cong]))!;
  const buscar = crearBuscadorPersonas(await filas('SELECT id, nombre FROM personas WHERE congregacion_id = ? AND activa = 1', [cong]));
  const previas: FilaPrevia[] = [];

  if (tipo === 'personas') {
    const grupos = await filas('SELECT id, nombre FROM grupos_predicacion WHERE congregacion_id = ? AND activo = 1', [cong]);
    for (const h of hojas) {
      let cab: { col: number; titulo: string; grupo?: Fila }[] = [];
      let lista: { nombre: number; grupo: number } | null = null;
      for (const [i, celdas] of h.data.entries()) {
        const norm = celdas.map((c) => normalizar(textoCelda(c)));
        const colNombre = norm.findIndex((x) => ['nombre', 'hermano', 'nombre y apellido'].includes(x));
        if (colNombre >= 0) { lista = { nombre: colNombre, grupo: norm.indexOf('grupo') }; continue; }
        const g = norm.map((x, col) => ({ col, titulo: textoCelda(celdas[col]), x })).filter((x) => /^grupo \d+$/.test(x.x));
        if (g.length && !lista) { cab = g.map((x) => ({ ...x, grupo: grupos.find((y) => normalizar(y.nombre) === x.x) })); continue; }
        const agregar = (nombre: string, titulo: string, grupo: Fila | undefined) => previas.push({
          fila: i + 1, texto_puesto: titulo.slice(0, 160) || null, grupo_id: grupo?.id ?? null, ...buscar(nombre),
          ...(titulo && !grupo ? { estado: 'error' as const, mensaje: `No existe ${titulo}` } : {}),
        });
        if (lista) {
          const t = lista.grupo >= 0 ? textoCelda(celdas[lista.grupo]) : '';
          const grupo = grupos.find((y) => [normalizar(t), `grupo ${normalizar(t)}`].includes(normalizar(y.nombre)));
          const nombre = textoCelda(celdas[lista.nombre]).slice(0, 160);
          if (/\p{L}{2}/u.test(nombre)) agregar(nombre, t, grupo);
        } else for (const c of cab) {
          const nombre = textoCelda(celdas[c.col]).slice(0, 160);
          if (/\p{L}{2}/u.test(nombre)) agregar(nombre, c.titulo, c.grupo);
        }
      }
    }
  } else {
    const puestos = await filas('SELECT id, area_id, nombre, tipo_reunion FROM puestos WHERE congregacion_id = ? AND activo = 1', [cong]);
    const grupos = await filas('SELECT id, nombre FROM grupos_limpieza WHERE congregacion_id = ? AND activo = 1', [cong]);
    const crudas = interpretarAsignaciones(hojas, hoy, puestos, grupos);
    const ultima = crudas.reduce((m, f) => (f.fecha && f.fecha > m ? f.fecha : m), hoy);
    const semanas = Math.min(53, Math.ceil((Date.parse(ultima) - Date.parse(lunesDe(hoy))) / (7 * 86_400_000)) + 1);
    if (semanas > 12) await escribir(req.ctx, (c) => c.query('CALL sp_generar_semanas(?, ?)', [cong, semanas]));
    const reuniones = await filas('SELECT id, tipo, fecha, estado, motivo FROM reuniones WHERE congregacion_id = ?', [cong]);
    const lugares = new Map<string, number>();
    for (const f of crudas) {
      const { fecha, titulo, nombre, error, ...base } = f;
      const mal = (mensaje: string) => previas.push({ ...base, texto_persona: nombre?.slice(0, 160) ?? null, estado: 'error', mensaje });
      if (error) { mal(error); continue; }
      if (!fecha) { mal('No se entiende la fecha'); continue; }
      const r = reuniones.find((x) => x.fecha === fecha);
      if (!r) {
        const otra = reuniones.filter((x) => lunesDe(x.fecha) === lunesDe(fecha)).map((x) => x.fecha.split('-').reverse().slice(0, 2).join('/'));
        mal(otra.length ? `Ese día no hay reunión. Esa semana son: ${otra.join(' y ')}` : 'Esa fecha está fuera del calendario'); continue;
      }
      if (r.estado === 'cancelada') { mal(`Esa reunión está cancelada${r.motivo ? `: ${r.motivo}` : ''}`); continue; }
      if (base.grupo_id) {
        if (req.miembro!.permisos.has('limpieza.gestionar')) previas.push({ ...base, reunion_id: r.id, estado: 'lista' });
        else mal('No tenés permiso para la limpieza');
        continue;
      }
      const p = buscarPuesto(titulo!, puestos, r.tipo);
      if (!p) { mal('Ese puesto no existe para esa reunión'); continue; }
      if (!req.miembro!.permisos.has(AREA_PERMISO[p.area_id]!)) { mal('No tenés permiso para asignar este puesto'); continue; }
      const k = `${r.id}:${p.id}`;
      const lugar = (lugares.get(k) ?? 0) + 1;
      if (lugar > 10) { mal('Demasiados hermanos para el mismo puesto'); continue; }
      lugares.set(k, lugar);
      previas.push({ ...base, reunion_id: r.id, puesto_id: p.id, lugar, ...buscar(nombre!) });
    }
  }
  if (previas.length > 5000) throw new ErrorApp(400, 'El Excel tiene demasiadas asignaciones (máximo 5000)');
  if (!previas.length) {
    throw new ErrorApp(400, tipo === 'personas' ? 'No encontré nombres. La planilla necesita una columna "Nombre" o columnas "Grupo 1", "Grupo 2"...'
      : 'No encontré asignaciones. La planilla necesita una columna "Fecha" y una por puesto, o bajá la plantilla.');
  }

  const nombreArchivo = Buffer.from(req.file.originalname, 'latin1').toString('utf8').replace(/[\x00-\x1f]/g, '').slice(-200);
  const nueva = await escribir(req.ctx, async (c) => {
    const { insertId } = await ejecutar(c, 'INSERT INTO importaciones (congregacion_id, tipo, archivo_nombre, creado_por) VALUES (?, ?, ?, ?)', [cong, tipo, nombreArchivo, req.usuario!.id]);
    const valores = previas.map((f) => [insertId, f.fila, f.texto_fecha ?? null, f.texto_puesto ?? null, f.texto_persona ?? null, f.clave_persona ?? null, f.detalle ?? null,
      f.reunion_id ?? null, f.puesto_id ?? null, f.lugar ?? null, f.grupo_id ?? null, f.persona_id ?? null, f.estado, f.mensaje?.slice(0, 255) ?? null]);
    for (let i = 0; i < valores.length; i += 500) {
      await ejecutar(c, `INSERT INTO importacion_filas (importacion_id, fila, texto_fecha, texto_puesto, texto_persona, clave_persona, detalle,
        reunion_id, puesto_id, lugar, grupo_id, persona_id, estado, mensaje) VALUES ?`, [valores.slice(i, i + 500)]);
    }
    return insertId;
  });
  res.status(201).json({ id: nueva });
});

async function traer(req: any, c?: any) {
  const i = await una('SELECT id, tipo, estado, archivo_nombre, creado_por, creado_en FROM importaciones WHERE id = ? AND congregacion_id = ?', [id(req.params.id), req.miembro.congregacion], c);
  if (!i) throw noExiste('La carga');
  exigir(req, PERMISO[i.tipo as keyof typeof PERMISO]);
  // La previa se armó con los permisos de quien la subió: solo esa persona la aplica o la edita.
  if (i.creado_por !== req.usuario.id) throw noExiste('La carga');
  return i;
}

importaciones.get('/importaciones/:id', async (req, res) => {
  const i = await traer(req);
  const lista = await filas(`SELECT f.id, f.fila, f.texto_fecha, r.fecha, f.texto_puesto, COALESCE(pu.nombre, g.nombre) AS puesto, f.texto_persona, f.persona_id, p.nombre AS persona, f.detalle, f.lugar, f.estado, f.mensaje
    FROM importacion_filas f LEFT JOIN reuniones r ON r.id = f.reunion_id LEFT JOIN puestos pu ON pu.id = f.puesto_id LEFT JOIN personas p ON p.id = f.persona_id
    LEFT JOIN ${i.tipo === 'personas' ? 'grupos_predicacion' : 'grupos_limpieza'} g ON g.id = f.grupo_id WHERE f.importacion_id = ? ORDER BY f.fila, f.id`, [i.id]);
  res.json({ ...i, filas: lista });
});

importaciones.put('/importaciones/:id/personas', async (req, res) => {
  // Corrige todas las filas con el mismo nombre de una vez. Sin persona = agregar como nuevo.
  const d = validar(z.object({ texto_persona: z.string().min(1).max(160), persona_id: z.number().int().positive().nullable() }), req.body);
  await escribir(req.ctx, async (c) => {
    const i = await traer(req, c);
    if (i.estado !== 'previa') throw new ErrorApp(409, 'Esta carga ya se aplicó');
    const p = d.persona_id && await una('SELECT id FROM personas WHERE id = ? AND congregacion_id = ? AND activa = 1', [d.persona_id, req.miembro!.congregacion], c);
    if (d.persona_id && !p) throw noExiste('El hermano');
    await ejecutar(c, "UPDATE importacion_filas SET persona_id = ?, estado = ?, mensaje = ? WHERE importacion_id = ? AND estado <> 'error' AND clave_persona = ?",
      [d.persona_id, d.persona_id ? 'lista' : 'persona_nueva', d.persona_id ? null : 'Se va a agregar como hermano nuevo', i.id, claveNombre(d.texto_persona).slice(0, 160)]);
  });
  res.json({});
});

importaciones.post('/importaciones/:id/aplicar', async (req, res) => {
  await escribir(req.ctx, async (c) => {
    const i = await traer(req, c);
    await c.query('CALL sp_aplicar_importacion(?, ?)', [req.miembro!.congregacion, i.id]);
  });
  res.json({});
});

importaciones.get('/plantilla-asignaciones', async (req, res) => {
  exigir(req, 'asignaciones.importar');
  const cong = req.miembro!.congregacion;
  const puestos = await filas('SELECT nombre, tipo_reunion FROM puestos WHERE congregacion_id = ? AND activo = 1 ORDER BY area_id, orden, id', [cong]);
  const reuniones = await filas("SELECT tipo, fecha FROM reuniones WHERE congregacion_id = ? AND estado = 'programada' AND fecha >= fn_hoy(?) ORDER BY fecha LIMIT 20", [cong, cong]);
  const hoja = (sheet: string, tipo: string) => {
    const cols = puestos.filter((p) => p.tipo_reunion === 'ambas' || p.tipo_reunion === tipo).map((p) => p.nombre);
    return { sheet, columns: [{ width: 14 }, ...cols.map(() => ({ width: 26 }))], data: [
      ['Fecha', ...cols].map(encabezado),
      ...reuniones.filter((r) => r.tipo === tipo).map((r) => [{ type: String, value: r.fecha.split('-').reverse().join('/') }, ...cols.map(() => null)]),
    ] };
  };
  const b = await crear([hoja('Entre semana', 'entre_semana'), hoja('Fin de semana', 'fin_de_semana')]);
  res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="asignaciones.xlsx"' }).send(b);
});
