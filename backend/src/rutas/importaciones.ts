import { createHash } from 'node:crypto';
import { type Request, Router } from 'express';
import { z } from 'zod';
import { ejecutar, escribir, type Fila, filas, una } from '../bd.ts';
import { abrir, claveNombre, normalizar } from '../excel.ts';
import { lunesDe, mesValido, sumarDias } from '../fechas.ts';
import { AREA_PERMISO, ErrorApp, exigir, id, noExiste, subir, validar } from '../http.ts';
import { buscarPuesto, crearBuscadorPersonas, DEMASIADAS, DISCURSANTE, type FilaPrevia, interpretarAsignaciones, textoCelda } from '../interprete.ts';
import { estadoMes, marcarMes, type TipoReunion } from '../meses.ts';
import { A_CARGO, armarPlantilla, esFinal, sinNumero } from '../plantilla.ts';
import { sonidoAutomatico } from './sonido.ts';

export const importaciones = Router();
const PERMISO = { asignaciones: 'asignaciones.importar', personas: 'miembros.gestionar' } as const;

/** Cada cuadro lo hace un hermano distinto: lo que se sube en una pestaña no toca lo de las otras. */
const PESTANAS = { entre_semana: 'Entre semana', fin_de_semana: 'Fin de semana', sonido: 'Sonido', otros: 'Acomodadores y limpieza' } as const;
const AREAS: Record<Pestana, number[]> = { entre_semana: [2], fin_de_semana: [2], sonido: [1], otros: [3, 4] };
type Pestana = keyof typeof PESTANAS;
const leerPestana = (req: Request) => (req.query.parte === undefined ? undefined : validar(z.enum(Object.keys(PESTANAS) as Pestana[], 'Pestaña inválida'), req.query.parte));
const pestanaDe = (r: Fila, area: number): Pestana => (area === 2 ? r.tipo : area === 1 ? 'sonido' : 'otros');

/** Lo que el Excel trae además de los nombres. Sin dato = no se toca; '' o 0 minutos = se vacía. */
interface PartePrevia { reunion_id: number; puesto_id: number | null; titulo?: string | null; minutos?: number | null; canciones?: string | null; quitar_desde?: number | null }
const tipoImportacion = (req: Request) => validar(z.enum(['asignaciones', 'personas']), req.params.tipo);
importaciones.post('/importaciones/:tipo', (req, _res, next) => { exigir(req, PERMISO[tipoImportacion(req)]); next(); }, subir, async (req, res) => {
  const tipo = tipoImportacion(req);
  if (!req.file) throw new ErrorApp(400, 'Elegí un archivo de Excel');
  const cong = req.miembro!.congregacion;
  const hojas = await abrir(req.file.buffer);

  const { hoy } = (await una('SELECT fn_hoy(?) AS hoy', [cong]))!;
  const recordados = await filas(`SELECT f.clave_persona, f.persona_id FROM importacion_filas f JOIN personas p ON p.id = f.persona_id AND p.activa = 1
    WHERE f.id IN (SELECT MAX(x.id) FROM importacion_filas x JOIN importaciones i ON i.id = x.importacion_id
      WHERE i.congregacion_id = ? AND i.estado = 'aplicada' AND x.estado <> 'error' AND x.clave_persona IS NOT NULL GROUP BY x.clave_persona)`, [cong]);
  const buscar = crearBuscadorPersonas(await filas('SELECT id, nombre, membresia_id FROM personas WHERE congregacion_id = ? AND activa = 1', [cong]),
    new Map(recordados.map((f) => [f.clave_persona, f.persona_id])));
  const previas: FilaPrevia[] = [];
  const partes: PartePrevia[] = [];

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
    const puestos = await filas('SELECT id, area_id, seccion, nombre, tipo_reunion FROM puestos WHERE congregacion_id = ? AND activo = 1 ORDER BY area_id, orden, id', [cong]);
    const grupos = await filas('SELECT id, nombre FROM grupos_limpieza WHERE congregacion_id = ? AND activo = 1', [cong]);
    const pestana = leerPestana(req);
    const { crudas, programa, vistos } = interpretarAsignaciones(hojas, hoy, puestos, grupos);
    if (crudas.length + programa.length > 5000) throw new ErrorApp(400, DEMASIADAS);
    const ultima = [...crudas, ...programa].reduce((m, f) => (f.fecha && f.fecha > m ? f.fecha : m), hoy);
    const semanas = Math.min(53, Math.ceil((Date.parse(ultima) - Date.parse(lunesDe(hoy))) / (7 * 86_400_000)) + 1);
    if (semanas > 12) await escribir(req.ctx, (c) => c.query('CALL sp_generar_semanas(?, ?)', [cong, semanas]));
    const reuniones = await filas('SELECT id, tipo, fecha, estado, motivo, tema, canciones FROM reuniones WHERE congregacion_id = ?', [cong]);
    const mismos = (etiqueta: string, tipo: string) => puestos.filter((p) => (p.tipo_reunion === 'ambas' || p.tipo_reunion === tipo) && sinNumero(p.nombre) === etiqueta);
    /** Dónde va un renglón: la reunión y el puesto, o por qué no se puede cargar. */
    const ubicar = (fecha: string | null, titulo?: string, numero?: number, area = 2): { r: Fila; p?: Fila } | string => {
      if (!fecha) return 'No se entiende la fecha';
      const r = reuniones.find((x) => x.fecha === fecha);
      if (!r) {
        const otra = reuniones.filter((x) => lunesDe(x.fecha) === lunesDe(fecha)).map((x) => x.fecha.split('-').reverse().slice(0, 2).join('/'));
        return otra.length ? `Ese día no hay reunión. Esa semana son: ${otra.join(' y ')}` : 'Esa fecha está fuera del calendario';
      }
      if (r.estado === 'cancelada') return `Esa reunión está cancelada${r.motivo ? `: ${r.motivo}` : ''}`;
      const fuera = (area: number) => (pestana && pestanaDe(r, area) !== pestana ? `Esto se carga en la pestaña "${PESTANAS[pestanaDe(r, area)]}"` : undefined);
      if (titulo === undefined) return fuera(area) ?? { r };
      const iguales = numero === undefined ? [] : mismos(titulo, r.tipo);
      const p = iguales.length ? iguales[numero!] : buscarPuesto(titulo, puestos, r.tipo);
      if (!p) return iguales.length ? `Hay más partes que lugares (${iguales.length}). Sumá otro en Días, puestos y grupos` : 'Ese puesto no existe para esa reunión';
      const otra = fuera(p.area_id);
      if (otra) return otra;
      if (!req.miembro!.permisos.has(AREA_PERMISO[p.area_id]!)) return 'No tenés permiso para asignar este puesto';
      return { r, p };
    };
    const lugares = new Map<string, number>(), conDetalle = new Set<string>(), grupoDe = new Map<string, number>();
    const cubiertos = new Map<string, { r: Fila; p: Fila; bloque: boolean }>();
    const clave = (r: Fila, p: Fila) => `${r.id}:${p.id}`;
    const discursantes = new Map<string | null, string>();
    for (const x of crudas) if (x.nombre && !DISCURSANTE.has(normalizar(x.nombre)) && normalizar(buscarPuesto(x.titulo ?? '', puestos, 'fin_de_semana')?.nombre ?? '') === 'discurso publico') discursantes.set(x.fecha, x.nombre);
    for (const f of crudas) {
      const { fecha, titulo, error, numero, ...base } = f;
      let { nombre } = f;
      delete base.nombre;
      const mal = (mensaje: string) => previas.push({ ...base, texto_persona: nombre?.slice(0, 160) ?? null, estado: 'error', mensaje });
      if (error) { mal(error); continue; }
      const u = ubicar(fecha, base.grupo_id ? undefined : titulo!, numero, base.grupo_id ? 4 : 2);
      if (typeof u === 'string') { mal(u); continue; }
      const { r, p } = u;
      if (!p) {
        const otro = grupoDe.get(lunesDe(r.fecha));
        if (otro && otro !== base.grupo_id) { mal('Esa semana ya tiene otro grupo de limpieza en el Excel'); continue; }
        grupoDe.set(lunesDe(r.fecha), base.grupo_id!);
        if (req.miembro!.permisos.has('limpieza.gestionar')) previas.push({ ...base, reunion_id: r.id, estado: 'lista' });
        else mal('No tenés permiso para la limpieza');
        continue;
      }
      if (DISCURSANTE.has(normalizar(nombre!))) {
        nombre = discursantes.get(fecha);
        if (!nombre) { partes.push({ reunion_id: r.id, puesto_id: p.id, titulo: A_CARGO }); cubiertos.set(clave(r, p), { r, p, bloque: false }); continue; }
      }
      const lugar = base.lugar ?? (lugares.get(clave(r, p)) ?? 0) + 1;
      if (lugar > 10) { mal('Demasiados hermanos para el mismo puesto'); continue; }
      lugares.set(clave(r, p), Math.max(lugar, lugares.get(clave(r, p)) ?? 0));
      // Una parte tiene un solo título: vale el primero.
      if (base.detalle && conDetalle.has(clave(r, p))) base.detalle = null;
      if (base.detalle) conDetalle.add(clave(r, p));
      previas.push({ ...base, reunion_id: r.id, puesto_id: p.id, lugar, ...buscar(nombre!) });
    }

    const generales = new Map<number, PartePrevia>();
    for (const f of programa) {
      const u = ubicar(f.fecha, f.etiqueta, f.numero);
      if (typeof u === 'string') {
        if (!f.titulo && !f.minutos && !f.tema && !f.canciones) continue;
        // Si el renglón tenía un hermano, el motivo ya quedó anotado con su nombre.
        if (!previas.some((x) => x.fila === f.fila && x.mensaje === u)) previas.push({ fila: f.fila, texto_fecha: f.texto_fecha, texto_puesto: (f.titulo ?? f.tema ?? f.canciones)?.slice(0, 160) ?? null, estado: 'error', mensaje: u });
        continue;
      }
      if (u.p) {
        if (f.titulo || f.minutos) partes.push({ reunion_id: u.r.id, puesto_id: u.p.id, titulo: f.titulo, minutos: f.minutos });
      } else if (req.miembro!.permisos.has('asignaciones.reunion')) {
        const g: PartePrevia = generales.get(u.r.id) ?? { reunion_id: u.r.id, puesto_id: null };
        // Vaciar lo que ya estaba vacío no es un cambio.
        generales.set(u.r.id, { ...g, titulo: (f.tema || (u.r.tema ? f.tema : null)) ?? g.titulo, canciones: (f.canciones || (u.r.canciones ? f.canciones : null)) ?? g.canciones });
      }
    }
    partes.push(...[...generales.values()].filter((g) => g.titulo != null || g.canciones != null));

    // En los puestos que figuran en el Excel, lo vacío quiere decir que no hay nadie: se quita lo que estaba cargado.
    for (const v of vistos) {
      const r = reuniones.find((x) => x.fecha === v.fecha && x.estado !== 'cancelada');
      if (!r) continue;
      const iguales = v.bloque ? mismos(v.titulo, r.tipo) : [], uno = iguales.length ? undefined : buscarPuesto(v.titulo, puestos, r.tipo);
      for (const p of uno ? [uno] : iguales) {
        if (req.miembro!.permisos.has(AREA_PERMISO[p.area_id]!) && (!pestana || pestanaDe(r, p.area_id) === pestana)) cubiertos.set(clave(r, p), { r, p, bloque: v.bloque });
      }
    }
    const ids = [...new Set([...cubiertos.values()].map((x) => x.r.id)), 0];
    const puestosAntes = Map.groupBy(await filas('SELECT reunion_id, puesto_id, lugar FROM asignaciones WHERE reunion_id IN (?)', [ids]), (a) => `${a.reunion_id}:${a.puesto_id}`);
    const partesAntes = new Map((await filas('SELECT reunion_id, puesto_id, titulo, minutos FROM reunion_partes WHERE reunion_id IN (?)', [ids])).map((x) => [`${x.reunion_id}:${x.puesto_id}`, x]));
    const enExcel = new Set(previas.filter((f) => f.puesto_id && f.estado !== 'error').map((f) => `${f.reunion_id}:${f.puesto_id}:${f.lugar}`));
    const conDatos = Map.groupBy(partes, (x) => `${x.reunion_id}:${x.puesto_id}`);
    for (const [k, { r, p, bloque }] of cubiertos) {
      const base = { reunion_id: r.id, puesto_id: p.id }, antes = partesAntes.get(k), trae = conDatos.get(k) ?? [];
      if (puestosAntes.get(k)?.some((a) => !enExcel.has(`${k}:${a.lugar}`))) partes.push({ ...base, quitar_desde: 1 });
      // Presidente y oraciones no tienen título en el Excel: si alguien les puso uno en la app, se respeta.
      const conTitulo = bloque && p.seccion !== 'general';
      const sinTitulo = antes?.titulo && (conTitulo || antes.titulo === A_CARGO) && !trae.some((x) => x.titulo);
      const sinMinutos = antes?.minutos && conTitulo && !trae.some((x) => x.minutos);
      if (sinTitulo || sinMinutos) partes.push({ ...base, titulo: sinTitulo ? '' : null, minutos: sinMinutos ? 0 : null });
    }
  }
  if (previas.length > 5000) throw new ErrorApp(400, DEMASIADAS);
  if (!previas.length && !partes.length) {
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
    if (partes.length) {
      await ejecutar(c, 'INSERT INTO importacion_partes (importacion_id, reunion_id, puesto_id, titulo, minutos, canciones, quitar_desde) VALUES ?',
        [partes.map((x) => [insertId, x.reunion_id, x.puesto_id, x.titulo ?? null, x.minutos ?? null, x.canciones ?? null, x.quitar_desde ?? null])]);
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

type Linea = { que: 'hermano' | 'titulo' | 'minutos' | 'canciones'; antes: string | null; ahora: string | null; estado: 'nuevo' | 'cambia' | 'vacio' | 'igual'; con_cuenta?: boolean };

/** Qué cambia si se confirma, contra lo que está cargado en este momento. La huella asegura que se aplique lo mismo que se vio. */
async function comparar(importacion: number, c?: any) {
  const bloquear = c ? ' FOR UPDATE' : '';
  const nuevas = await filas(`SELECT f.reunion_id, f.puesto_id, f.lugar, f.grupo_id, f.persona_id, f.clave_persona, f.detalle, COALESCE(p.nombre, f.texto_persona) AS nombre, p.membresia_id IS NOT NULL AS con_cuenta, g.nombre AS grupo
    FROM importacion_filas f LEFT JOIN personas p ON p.id = f.persona_id LEFT JOIN grupos_limpieza g ON g.id = f.grupo_id
    WHERE f.importacion_id = ? AND f.estado <> 'error' AND f.reunion_id IS NOT NULL ORDER BY f.fila, f.id`, [importacion], c);
  const partes = await filas('SELECT reunion_id, puesto_id, titulo, minutos, canciones, quitar_desde FROM importacion_partes WHERE importacion_id = ? ORDER BY id', [importacion], c);
  const ids = [...new Set([...nuevas, ...partes].map((x) => x.reunion_id)), 0];
  const reuniones = await filas(`SELECT r.id, r.tipo, r.fecha, r.tema, r.canciones, r.semana_id FROM reuniones r WHERE r.id IN (?) ORDER BY r.fecha, r.id${bloquear}`, [ids], c);
  const asignados = Map.groupBy(await filas(`SELECT a.reunion_id, a.puesto_id, a.lugar, a.persona_id, p.nombre FROM asignaciones a JOIN personas p ON p.id = a.persona_id WHERE a.reunion_id IN (?) ORDER BY a.lugar${bloquear}`, [ids], c), (a) => `${a.reunion_id}:${a.puesto_id}`);
  const titulos = new Map((await filas(`SELECT reunion_id, puesto_id, titulo, minutos FROM reunion_partes WHERE reunion_id IN (?)${bloquear}`, [ids], c)).map((x) => [`${x.reunion_id}:${x.puesto_id}`, x]));
  const turnos = new Map((await filas(`SELECT t.semana_id, t.grupo_id, g.nombre FROM limpieza_turnos t JOIN grupos_limpieza g ON g.id = t.grupo_id WHERE t.semana_id IN (?)${bloquear}`, [[...reuniones.map((r) => r.semana_id), 0]], c)).map((x) => [x.semana_id, x]));
  const puestos = await filas('SELECT id, area_id, orden, nombre FROM puestos WHERE id IN (?)', [[...new Set([...nuevas, ...partes].flatMap((x) => x.puesto_id ?? [])), 0]], c);
  puestos.sort((a, b) => a.area_id - b.area_id || Number(esFinal(a.nombre)) - Number(esFinal(b.nombre)) || a.orden - b.orden || a.id - b.id);

  const linea = (que: Linea['que'], antes: unknown, ahora: unknown, igual = antes === ahora): Linea => ({
    que, antes: antes ? String(antes) : null, ahora: ahora ? String(ahora) : null,
    estado: igual || (!antes && !ahora) ? 'igual' : !antes ? 'nuevo' : !ahora && que !== 'minutos' ? 'vacio' : 'cambia',
  });
  const cambios: { fecha: string; tipo: string; puesto: string; estado: Linea['estado']; lineas: Linea[] }[] = [];
  const crudo: unknown[] = [], semanasVistas = new Set<number>();
  const agregar = (r: Fila, puesto: string, todas: Linea[]) => {
    const lineas = todas.filter((l) => l.antes || l.ahora);
    if (lineas.length) cambios.push({ fecha: r.fecha, tipo: r.tipo, puesto, estado: (['vacio', 'cambia', 'nuevo'] as const).find((e) => lineas.some((l) => l.estado === e)) ?? 'igual', lineas });
  };
  const filasDe = Map.groupBy(nuevas, (x) => `${x.reunion_id}:${x.puesto_id ?? 0}`), partesDe = Map.groupBy(partes, (x) => `${x.reunion_id}:${x.puesto_id ?? 0}`);
  /** El último dato que trae el Excel; si no trae, queda el que estaba. */
  const queda = (l: Fila[], campo: string, antes: unknown) => { const x = l.filter((y) => y[campo] !== null).at(-1); return x ? x[campo] || null : antes; };
  for (const r of reuniones) {
    const general = partesDe.get(`${r.id}:0`) ?? [], grupo = filasDe.get(`${r.id}:0`)?.at(-1), turno = turnos.get(r.semana_id);
    if (general.length) {
      agregar(r, r.tipo === 'entre_semana' ? 'Lectura semanal' : 'Tema del discurso', [linea('titulo', r.tema, queda(general, 'titulo', r.tema))]);
      agregar(r, 'Canciones', [linea('canciones', r.canciones, queda(general, 'canciones', r.canciones))]);
    }
    if (grupo && !semanasVistas.has(r.semana_id)) agregar(r, 'Limpieza de la semana', [linea('hermano', turno?.nombre, grupo.grupo)]);
    if (grupo) semanasVistas.add(r.semana_id);
    for (const p of puestos) {
      const k = `${r.id}:${p.id}`, suyas = filasDe.get(k) ?? [], datos = partesDe.get(k) ?? [];
      if (!suyas.length && !datos.length) continue;
      const antes = asignados.get(k) ?? [], quitar = datos.some((x) => x.quitar_desde), t = titulos.get(k);
      const titulo = queda(datos, 'titulo', suyas.find((x) => x.detalle)?.detalle ?? t?.titulo);
      // "A cargo del discursante" ocupa el lugar de un nombre: no es ni un título ni un puesto vacío.
      const cargo = [!antes.length && t?.titulo === A_CARGO, titulo === A_CARGO && !suyas.length && (quitar || !antes.length)];
      const lugares = [...new Set([...(cargo.some(Boolean) ? [1] : []), ...[...antes, ...suyas].map((x) => x.lugar as number)])].sort((a, b) => a - b);
      crudo.push([k, t?.titulo, titulo]);
      const hermanos = lugares.map((n) => {
        const a = antes.find((x) => x.lugar === n), b = suyas.filter((x) => x.lugar === n).at(-1) ?? (quitar ? undefined : a);
        crudo.push([k, n, a?.persona_id, b?.persona_id, b?.clave_persona]);
        const [ya, sera] = cargo.map((x) => (x && n === 1 ? A_CARGO : undefined));
        return { ...linea('hermano', a?.nombre ?? ya, b?.nombre ?? sera, a ? a.persona_id === b?.persona_id : !!ya && !!sera && !b), con_cuenta: !!b?.con_cuenta };
      });
      const visible = (v: unknown) => (v === A_CARGO ? null : v);
      agregar(r, p.nombre, [linea('titulo', visible(t?.titulo), visible(titulo)), linea('minutos', t?.minutos, queda(datos, 'minutos', t?.minutos)), ...hermanos]);
    }
  }
  return { cambios, huella: createHash('sha256').update(JSON.stringify([crudo, cambios])).digest('hex').slice(0, 32) };
}

importaciones.get('/importaciones/:id', async (req, res) => {
  const i = await traer(req);
  const lista = await filas(`SELECT f.id, f.fila, f.texto_fecha, r.fecha, f.texto_puesto, COALESCE(pu.nombre, g.nombre) AS puesto, f.texto_persona, f.persona_id, p.nombre AS persona, p.membresia_id IS NOT NULL AS con_cuenta, f.detalle, f.lugar, f.estado, f.mensaje
    FROM importacion_filas f LEFT JOIN reuniones r ON r.id = f.reunion_id LEFT JOIN puestos pu ON pu.id = f.puesto_id LEFT JOIN personas p ON p.id = f.persona_id
    LEFT JOIN ${i.tipo === 'personas' ? 'grupos_predicacion' : 'grupos_limpieza'} g ON g.id = f.grupo_id WHERE f.importacion_id = ? ORDER BY f.fila, f.id`, [i.id]);
  res.json({ ...i, filas: lista, ...(i.tipo === 'asignaciones' && i.estado === 'previa' ? await comparar(i.id) : {}) });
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
  const d = validar(z.object({ huella: z.string().max(64).optional() }), req.body), cong = req.miembro!.congregacion;
  const fechas = await escribir(req.ctx, async (c) => {
    const i = await traer(req, c);
    // Los permisos pudieron cambiar desde que se subió.
    for (const x of i.tipo === 'asignaciones' ? await filas(`SELECT COALESCE(p.area_id, IF(f.grupo_id IS NULL, 2, 4)) AS area FROM importacion_filas f LEFT JOIN puestos p ON p.id = f.puesto_id WHERE f.importacion_id = ? AND f.estado <> 'error'
      UNION SELECT COALESCE(p.area_id, 2) FROM importacion_partes x LEFT JOIN puestos p ON p.id = x.puesto_id WHERE x.importacion_id = ?`, [i.id, i.id], c) : []) exigir(req, AREA_PERMISO[x.area]!);
    // Se aplica lo que se mostró: si alguien cambió algo después de la vista previa, hay que volver a mirarla.
    if (i.estado !== 'previa') throw new ErrorApp(409, 'Esta carga ya se aplicó');
    if (i.tipo === 'asignaciones' && d.huella !== (await comparar(i.id, c)).huella) {
      throw new ErrorApp(409, 'Alguien cambió las asignaciones mientras revisabas. Mirá de nuevo cómo queda y volvé a confirmar.');
    }
    await ejecutar(c, `DELETE a FROM asignaciones a JOIN importacion_partes x ON x.reunion_id = a.reunion_id AND x.puesto_id = a.puesto_id
      WHERE x.importacion_id = ? AND a.lugar >= x.quitar_desde
        AND NOT EXISTS (SELECT 1 FROM importacion_filas f WHERE f.importacion_id = x.importacion_id AND f.estado <> 'error' AND f.reunion_id = a.reunion_id AND f.puesto_id = a.puesto_id AND f.lugar = a.lugar)`, [i.id]);
    await c.query('CALL sp_aplicar_importacion(?, ?)', [req.miembro!.congregacion, i.id]);
    await ejecutar(c, `INSERT INTO reunion_partes (reunion_id, puesto_id, titulo, minutos)
      SELECT x.reunion_id, x.puesto_id, NULLIF(x.titulo, ''), NULLIF(x.minutos, 0) FROM importacion_partes x WHERE x.importacion_id = ? AND x.puesto_id IS NOT NULL AND (x.titulo <> '' OR x.minutos > 0)
      ON DUPLICATE KEY UPDATE titulo = COALESCE(VALUES(titulo), reunion_partes.titulo), minutos = COALESCE(VALUES(minutos), reunion_partes.minutos)`, [i.id]);
    await ejecutar(c, `UPDATE reunion_partes p JOIN importacion_partes x ON x.reunion_id = p.reunion_id AND x.puesto_id = p.puesto_id
      SET p.titulo = IF(x.titulo = '', NULL, p.titulo), p.minutos = IF(x.minutos = 0, NULL, p.minutos) WHERE x.importacion_id = ? AND (x.titulo = '' OR x.minutos = 0)`, [i.id]);
    await ejecutar(c, `UPDATE reuniones r JOIN importacion_partes x ON x.reunion_id = r.id SET r.tema = NULLIF(COALESCE(x.titulo, r.tema), ''), r.canciones = NULLIF(COALESCE(x.canciones, r.canciones), '')
      WHERE x.importacion_id = ? AND x.puesto_id IS NULL`, [i.id]);
    const tocadas = await filas(`SELECT DISTINCT r.fecha, r.tipo, p.area_id FROM reuniones r JOIN (SELECT reunion_id, puesto_id FROM importacion_filas WHERE importacion_id = ? AND estado <> 'error' UNION SELECT reunion_id, puesto_id FROM importacion_partes WHERE importacion_id = ?) x
      ON x.reunion_id = r.id JOIN puestos p ON p.id = x.puesto_id AND p.area_id <> 1`, [i.id, i.id], c);
    // Quien sube el Excel de una reunión entrega el mes completo, salvo que haya quedado alguna fecha sin nadie.
    for (const x of new Set(tocadas.filter((t) => t.area_id === 2).map((t) => `${t.fecha.slice(0, 7)}|${t.tipo}`))) {
      const [mes, tipo] = x.split('|') as [string, TipoReunion], e = await estadoMes(cong, mes, c);
      if (e.quedan && !e.faltan.some((f) => f.tipo === tipo)) await marcarMes(c, cong, mes, [tipo]);
    }
    return tocadas.map((t) => t.fecha as string);
  });
  res.json({ sonido: await sonidoAutomatico(req.ctx, cong, fechas) });
});

importaciones.get('/plantilla-asignaciones', async (req, res) => {
  exigir(req, 'asignaciones.importar');
  const cong = req.miembro!.congregacion;
  const { hoy } = (await una('SELECT fn_hoy(?) AS hoy', [cong]))!;
  const mes = req.query.mes === undefined ? sumarDias(hoy, 10).slice(0, 7) : validar(mesValido, req.query.mes);
  const pestana = leerPestana(req);
  const reuniones = await filas(`SELECT id, tipo, fecha FROM reuniones WHERE congregacion_id = ? AND estado = 'programada' AND (tipo = ? OR ?)
    AND fecha >= GREATEST(fn_lunes(?), ?) AND fecha <= LAST_DAY(?) ORDER BY fecha`, [cong, pestana ?? '', !pestana || !AREAS[pestana].includes(2) ? 1 : 0, hoy, `${mes}-01`, `${mes}-01`]);
  if (!reuniones.length) throw new ErrorApp(404, 'Ese mes todavía no está en el calendario');
  const areas = Object.keys(AREA_PERMISO).map(Number).filter((a) => req.miembro!.permisos.has(AREA_PERMISO[a]!) && (!pestana || AREAS[pestana].includes(a)));
  if (!areas.length) throw new ErrorApp(403, 'No tenés permiso para cargar estas asignaciones');
  const [puestos, personas] = await Promise.all([
    filas('SELECT id, area_id, seccion, nombre, tipo_reunion, cupo FROM puestos WHERE congregacion_id = ? AND activo = 1 AND area_id IN (?) ORDER BY area_id, orden, id', [cong, areas]),
    filas('SELECT DISTINCT nombre FROM personas WHERE congregacion_id = ? AND activa = 1 ORDER BY nombre', [cong]),
  ]);
  const b = await armarPlantilla({ reuniones, puestos, personas: personas.map((p) => p.nombre) });
  const archivo = `${normalizar(pestana ? PESTANAS[pestana] : 'asignaciones').replaceAll(' ', '-')}-${mes}.xlsx`;
  res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${archivo}"` }).send(b);
});
