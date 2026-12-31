import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { DIAS, diaLargo, horaCorta, momento, pedir, peso, useAccion, useDatos } from '../api.ts';
import { useSesion } from '../sesion.tsx';
import { ponerTema, type Preferencia, usePreferenciaTema } from '../tema.tsx';
import { Boton, Campo, Dialogo, Estado, Opciones, Resultado, Tilde, Titulo } from '../ui.tsx';
import { EditarGrupo } from './Hermanos.tsx';

export function Avisos() {
  const d = useDatos<any[]>('/yo/avisos');
  useEffect(() => { if (d.datos?.some((a) => !a.leida_en)) pedir('POST', '/yo/avisos/leidos').catch(() => {}); }, [d.datos]);
  return <><Titulo t="Avisos" /><section className="tarjeta"><Estado d={d} vacio="No tenés avisos."><ul className="lista">{d.datos?.map((a) => <li key={a.id}><div className="crece"><strong>{a.titulo}</strong> {!a.leida_en && <span className="etiqueta">Nuevo</span>}<p>{a.cuerpo}</p><span className="chico suave">{momento(a.creado_en)}</span></div>{a.enlace && <Link className="boton" to={a.enlace}>Ver</Link>}</li>)}</ul></Estado></section></>;
}

export function Ajustes() {
  const { usuario, cong, refrescar } = useSesion();
  const [d, setD] = useState({ nombre: usuario.nombre, apellido: usuario.apellido, telefono: usuario.telefono ?? '' });
  const [clave, setClave] = useState({ actual: '', clave: '' });
  const datos = useAccion(), pref = useAccion(), cambio = useAccion();
  const sesiones = useDatos<any[]>('/yo/sesiones');
  const tema = usePreferenciaTema();
  const poner = (x: any) => pref.hacer(() => pedir('PATCH', '/yo', x).then(refrescar), 'Guardado');
  return <><Titulo t="Ajustes" sub={`${usuario.correo}. ${cong!.rolNombre}`} /><div className="dos">
    <section className="tarjeta"><h2>Cómo se ve la app</h2>
      <div className="campo">Tema<Opciones<Preferencia> nombre="Tema" valor={tema} cambiar={(p) => ponerTema(p)} opciones={[['claro', 'Claro'], ['oscuro', 'Oscuro'], ['automatico', 'Automático']]} /><small>Automático sigue lo que tenga tu dispositivo.</small></div><Tilde v={!!usuario.modo_simple} cambiar={(modo_simple) => poner({ modo_simple })}><strong>Modo simple</strong><br /><span className="suave">Botones grandes y pocos detalles</span></Tilde>
      <div className="campo">Tamaño de la letra<Opciones nombre="Tamaño de la letra" valor={usuario.tamano_texto} cambiar={(tamano_texto) => poner({ tamano_texto })} opciones={[['normal', 'Normal'], ['grande', 'Grande'], ['muy_grande', 'Muy grande']]} /></div>
      <Tilde v={!!usuario.recibir_correos} cambiar={(recibir_correos) => poner({ recibir_correos })}>Recibir recordatorios por correo</Tilde><Resultado a={pref} /></section>
    <section className="tarjeta"><h2>Mis datos</h2><form onSubmit={(e) => { e.preventDefault(); datos.hacer(() => pedir('PATCH', '/yo', d).then(refrescar), 'Guardado'); }}>
      <div className="columnas"><Campo t="Nombre"><input required maxLength={80} value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} /></Campo><Campo t="Apellido"><input required maxLength={80} value={d.apellido} onChange={(e) => setD({ ...d, apellido: e.target.value })} /></Campo></div>
      <Campo t="Teléfono"><input type="tel" maxLength={30} value={d.telefono} onChange={(e) => setD({ ...d, telefono: e.target.value })} /></Campo><Resultado a={datos} /><Boton type="submit" tipo="fuerte" disabled={datos.ocupado}>Guardar</Boton></form></section>
    <section className="tarjeta"><h2>{usuario.tieneClave ? 'Cambiar mi clave' : 'Agregar una clave'}</h2><form onSubmit={async (e) => { e.preventDefault(); if (await cambio.hacer(() => pedir('PUT', '/yo/clave', clave).then(async (r) => { await refrescar(); return r; }))) { setClave({ actual: '', clave: '' }); sesiones.recargar(); } }}>
      {!!usuario.tieneClave && <Campo t="Clave actual"><input type="password" autoComplete="current-password" required value={clave.actual} onChange={(e) => setClave({ ...clave, actual: e.target.value })} /></Campo>}<Campo t="Clave nueva" ayuda="Al menos 8 caracteres."><input type="password" autoComplete="new-password" minLength={8} required value={clave.clave} onChange={(e) => setClave({ ...clave, clave: e.target.value })} /></Campo>
      <Resultado a={cambio} /><Boton type="submit" disabled={cambio.ocupado}>Cambiar</Boton></form></section>
    <section className="tarjeta extra"><h2>Dispositivos con la sesión abierta</h2><Estado d={sesiones}><ul className="lista">{sesiones.datos?.map((s) => <li key={s.id}><div className="crece">{/iPhone|iPad/.test(s.agente) ? 'iPhone o iPad' : /Android/.test(s.agente) ? 'Android' : /Mac/.test(s.agente) ? 'Mac' : /Windows/.test(s.agente) ? 'Windows' : 'Otro dispositivo'}<div className="chico suave">Último uso: {momento(s.ultimo_uso_en)}</div></div>{s.actual ? <span className="etiqueta bien">Este</span> : <Boton onClick={() => pedir('DELETE', `/yo/sesiones/${s.id}`).then(sesiones.recargar)}>Cerrar</Boton>}</li>)}</ul></Estado></section>
  </div></>;
}

const REUNION = { entre_semana: 'Entre semana', fin_de_semana: 'Fin de semana', ambas: 'Las dos' };
export function Configuracion() {
  const { ruta, puede, refrescar } = useSesion();
  const d = useDatos(`${ruta}/configuracion`);
  const [editar, setEditar] = useState<any>(null);
  const configura = puede('puestos.configurar');
  const cerrar = (c: boolean) => { setEditar(null); if (c) { d.recargar(); refrescar(); } };
  const grupos = (tipo: 'limpieza' | 'predicacion', t: string) => <section className="tarjeta"><div className="fila entre"><h2>{t}</h2><Boton icono="mas" onClick={() => setEditar({ que: tipo, orden: d.datos[`grupos_${tipo}`].length + 1 })}>Agregar</Boton></div><ul className="lista">{d.datos[`grupos_${tipo}`].map((g: any) => <li key={g.id}><span className="crece">{g.nombre} {!g.activo && <span className="etiqueta">Sin uso</span>}</span><Boton tipo="redondo" icono="lapiz" aria-label={`Editar ${g.nombre}`} onClick={() => setEditar({ que: tipo, ...g })} /></li>)}</ul></section>;
  return <><Titulo t="Días, puestos y grupos" /><Estado d={d}>{d.datos && <><div className="dos">
    <section className="tarjeta"><h2>Días de reunión</h2><ul className="lista">{d.datos.dias.map((x: any) => <li key={x.tipo}><div className="crece"><strong>{DIAS[x.dia_semana]} {horaCorta(x.hora)}</strong><div className="suave">{REUNION[x.tipo as keyof typeof REUNION]}</div></div><Boton tipo="redondo" icono="lapiz" aria-label={`Cambiar el día de ${REUNION[x.tipo as keyof typeof REUNION]}`} onClick={() => setEditar({ que: 'dia', ...x })} /></li>)}</ul><p className="chico suave">Mueve las reuniones futuras. Para una sola semana, usá Asignaciones.</p></section>
    {configura && <section className="tarjeta"><h2>Congregación</h2><p><strong>{d.datos.nombre}</strong><br />{d.datos.ciudad}<br /><span className="suave">{d.datos.zona_horaria}</span></p><Boton icono="lapiz" onClick={() => setEditar({ que: 'congregacion' })}>Cambiar</Boton></section>}
    {puede('limpieza.gestionar') && grupos('limpieza', 'Grupos de limpieza')}{puede('miembros.gestionar') && grupos('predicacion', 'Grupos de predicación')}</div>
    {configura && <section className="tarjeta"><div className="fila entre"><h2>Puestos</h2><Boton icono="mas" onClick={() => setEditar({ que: 'puesto', area_id: 1, seccion: 'general', tipo_reunion: 'ambas', cupo: 1, orden: 50 })}>Agregar</Boton></div>{d.datos.areas.map((a: any) => <div key={a.id}><h3>{a.nombre}</h3><ul className="lista" style={{ marginTop: '.5rem' }}>{d.datos.puestos.filter((p: any) => p.area_id === a.id).map((p: any) => <li key={p.id}><div className="crece">{p.nombre} {!p.activo && <span className="etiqueta">Sin uso</span>}<div className="chico suave">{REUNION[p.tipo_reunion as keyof typeof REUNION]}, {p.cupo} {p.cupo === 1 ? 'hermano' : 'hermanos'}</div></div><Boton tipo="redondo" icono="lapiz" aria-label={`Editar ${p.nombre}`} onClick={() => setEditar({ que: 'puesto', ...p })} /></li>)}</ul></div>)}</section>}</>}</Estado>
    {editar && (editar.que === 'limpieza' || editar.que === 'predicacion' ? <EditarGrupo tipo={editar.que} g={editar} cerrar={cerrar} /> : <EditarConfig e={editar} cfg={d.datos} cerrar={cerrar} />)}</>;
}

function EditarConfig({ e, cfg, cerrar }: { e: any; cfg: any; cerrar: (c: boolean) => void }) {
  const { ruta } = useSesion();
  const [d, setD] = useState<any>(e.que === 'dia' ? { dia_semana: e.dia_semana, hora: horaCorta(e.hora) } : e.que === 'congregacion' ? { nombre: cfg.nombre, ciudad: cfg.ciudad ?? '', zona_horaria: cfg.zona_horaria }
    : { area_id: e.area_id, seccion: e.seccion, nombre: e.nombre ?? '', tipo_reunion: e.tipo_reunion, cupo: e.cupo, orden: e.orden, activo: e.id ? !!e.activo : true });
  const a = useAccion();
  const c = (k: string, n = false) => ({ value: d[k], onChange: (x: any) => setD({ ...d, [k]: n ? Number(x.target.value) : x.target.value }) });
  const [m, r, t] = e.que === 'dia' ? ['PUT', `dias/${e.tipo}`, 'Día de reunión'] : e.que === 'congregacion' ? ['PATCH', 'configuracion', 'Congregación'] : e.id ? ['PUT', `puestos/${e.id}`, e.nombre] : ['POST', 'puestos', 'Agregar puesto'];
  return <Dialogo t={t} cerrar={() => cerrar(false)}><form onSubmit={async (x) => { x.preventDefault(); if (await a.hacer(() => pedir(m, `${ruta}/${r}`, d), 'Guardado')) cerrar(true); }}>
    {e.que === 'dia' && <div className="columnas"><Campo t="Día"><select {...c('dia_semana', true)}>{DIAS.slice(1).map((x, i) => <option key={x} value={i + 1}>{x}</option>)}</select></Campo><Campo t="Hora"><input type="time" required {...c('hora')} /></Campo></div>}
    {e.que === 'congregacion' && <><Campo t="Nombre"><input required maxLength={120} {...c('nombre')} /></Campo><Campo t="Ciudad"><input maxLength={120} {...c('ciudad')} /></Campo><Campo t="Zona horaria"><select {...c('zona_horaria')}>{[...new Set([cfg.zona_horaria, ...Intl.supportedValuesOf('timeZone')])].map((z) => <option key={z}>{z}</option>)}</select></Campo></>}
    {e.que === 'puesto' && <><Campo t="Nombre"><input required maxLength={100} {...c('nombre')} /></Campo><div className="columnas"><Campo t="Área"><select {...c('area_id', true)}>{cfg.areas.map((x: any) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></Campo><Campo t="Reunión"><select {...c('tipo_reunion')}>{Object.entries(REUNION).map(([k, x]) => <option key={k} value={k}>{x}</option>)}</select></Campo></div>
      {d.area_id === 2 && <Campo t="Sección del programa"><select {...c('seccion')}><option value="general">General</option><option value="tesoros">Tesoros de la Biblia</option><option value="maestros">Seamos mejores maestros</option><option value="vida">Nuestra vida cristiana</option></select></Campo>}
      <div className="columnas"><Campo t="Cuántos hermanos"><input type="number" min={1} max={10} required {...c('cupo', true)} /></Campo><Campo t="Orden"><input type="number" min={0} max={999} required {...c('orden', true)} /></Campo></div><Tilde v={d.activo} cambiar={(activo) => setD({ ...d, activo })}>En uso</Tilde></>}
    <Resultado a={a} /><Boton type="submit" tipo="fuerte ancho" disabled={a.ocupado}>Guardar</Boton></form></Dialogo>;
}

const METRICAS: Record<string, string> = { miembros_activos: 'Hermanos con cuenta', personas_sin_cuenta: 'Hermanos sin cuenta', usuarios_ultimos_30_dias: 'Entraron en los últimos 30 días', informes_mes_anterior: 'Informes del mes anterior', asignaciones_futuras: 'Asignaciones por venir', cambios_territorio_pendientes: 'Cambios de territorio pendientes' };
export function Metricas() {
  const { ruta } = useSesion();
  const d = useDatos<any[]>(`${ruta}/metricas`);
  const por = Object.groupBy(d.datos ?? [], (x) => x.metrica);
  return <><Titulo t="Métricas" sub="Se calculan solas dos veces por día" />{!d.datos?.length && <section className="tarjeta"><Estado d={d} vacio="Todavía no hay datos. Aparecen después del primer cálculo." /></section>}
    <div className="accesos">{Object.entries(por).map(([k, l]) => <div key={k} className="tarjeta"><p className="suave">{METRICAS[k] ?? k}</p><p className="cifra numero">{l!.at(-1).valor}</p>{l!.length > 1 && <p className="chico suave">Hace {l!.length - 1} días: {l![0].valor}</p>}</div>)}</div></>;
}

const TABLAS: Record<string, string> = { asignaciones: 'Asignaciones', reunion_partes: 'Partes del programa', reuniones: 'Reuniones', semanas: 'Semanas', limpieza_turnos: 'Limpieza', puestos_autorizados: 'Autorizados de sonido', sonido_ajustes: 'Sonido automático', meses_cargados: 'Meses completos', informes: 'Informes', personas: 'Hermanos', membresias: 'Roles y altas', membresias_permisos: 'Permisos', invitaciones: 'Invitaciones', territorios: 'Territorios', territorio_cambios: 'Cambios de territorio', salidas_predicacion: 'Salidas', anuncios: 'Anuncios', reunion_materiales: 'Material de sonido', archivos: 'Archivos', importaciones: 'Cargas de Excel', puestos: 'Puestos', congregaciones: 'Congregación', congregacion_dias_reunion: 'Días de reunión', grupos_limpieza: 'Grupos de limpieza', grupos_predicacion: 'Grupos de predicación' };
const MOVIMIENTO: Record<string, [string, string]> = { subida_iniciada: ['Empezó a subir', ''], subida: ['Subió', 'bien'], subida_fallida: ['No se pudo subir', 'mal'], descarga: ['Descargó', ''], borrado: ['Borró', 'ojo'], borrado_fallido: ['No se pudo borrar de la nube', 'mal'] };
function Movimientos() {
  const { ruta } = useSesion();
  const [antes, setAntes] = useState<number | null>(null);
  const d = useDatos<any[]>(`${ruta}/archivos-movimientos${antes ? `?antes_de=${antes}` : ''}`);
  return <section className="tarjeta"><Estado d={d} vacio="Todavía no hay movimientos de archivos."><ul className="lista">{d.datos?.map((m) => <li key={m.id}><div className="crece"><span className={`etiqueta ${MOVIMIENTO[m.movimiento]![1]}`}>{MOVIMIENTO[m.movimiento]![0]}</span> <strong>{m.nombre}</strong> <span className="suave">({peso(m.tamano)})</span>
    <div className="chico suave">{m.usuario}, {momento(m.creado_en)}. Reunión del {diaLargo(m.reunion)}.</div></div></li>)}</ul></Estado>
    <div className="fila">{antes && <Boton onClick={() => setAntes(null)}>Volver a lo último</Boton>}{d.datos?.length === 50 && <Boton onClick={() => setAntes(d.datos!.at(-1).id)}>Ver anteriores</Boton>}</div></section>;
}

export function Auditoria() {
  const [ver, setVer] = useState('cambios');
  return <><Titulo t="Historial de cambios" sub="Quién hizo qué y cuándo. No se puede modificar." />
    <Opciones nombre="Qué ver" valor={ver} cambiar={setVer} opciones={[['cambios', 'Cambios'], ['archivos', 'Archivos de sonido']]} />{ver === 'archivos' ? <Movimientos /> : <Cambios />}</>;
}
function Cambios() {
  const { ruta } = useSesion();
  const [tabla, setTabla] = useState(''), [antes, setAntes] = useState<number | null>(null);
  const d = useDatos<any[]>(`${ruta}/auditoria?${new URLSearchParams({ ...(tabla && { tabla }), ...(antes && { antes_de: String(antes) }) })}`);
  const valor = (v: any) => (v === null || v === '' ? 'vacío' : String(v));
  const detalle = (a: any) => { const x = a.despues ?? a.antes; return Object.keys(x).filter((k) => !['id', 'congregacion_id', 'creado_en'].includes(k) && (a.accion !== 'cambio' ? x[k] !== null : a.antes[k] !== a.despues[k])).map((k) => <div key={k}><span className="suave">{k.replaceAll('_', ' ')}:</span> {a.accion === 'cambio' ? `${valor(a.antes[k])} → ${valor(a.despues[k])}` : valor(x[k])}</div>); };
  return <><section className="tarjeta"><Campo t="Mostrar"><select value={tabla} onChange={(e) => { setTabla(e.target.value); setAntes(null); }}><option value="">Todo</option>{Object.entries(TABLAS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Campo>
    <Estado d={d} vacio="No hay más cambios."><ul className="lista">{d.datos?.map((a) => <li key={a.id}><details className="crece"><summary><strong>{{ alta: 'Alta', cambio: 'Cambio', baja: 'Baja' }[a.accion as string]}</strong> en {TABLAS[a.tabla] ?? a.tabla} <span className="suave">por {a.usuario ?? (a.origen === 'app' ? 'el sistema' : a.origen === 'evento' ? 'tarea automática' : `base de datos (${a.origen})`)}, {momento(a.creado_en)}</span></summary><div className="chico" style={{ padding: '.5rem 0 0 1rem', overflowWrap: 'anywhere' }}>{detalle(a)}</div></details></li>)}</ul></Estado>
    <div className="fila">{antes && <Boton onClick={() => setAntes(null)}>Volver a lo último</Boton>}{d.datos?.length === 50 && <Boton onClick={() => setAntes(d.datos!.at(-1).id)}>Ver anteriores</Boton>}</div></section></>;
}
