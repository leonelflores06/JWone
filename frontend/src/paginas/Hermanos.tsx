import { useState } from 'react';
import { momento, pedir, useAccion, useDatos } from '../api.ts';
import { useSesion } from '../sesion.tsx';
import { Boton, Campo, Dialogo, Elegir, Estado, Opciones, Resultado, Tilde, Titulo } from '../ui.tsx';
import { TIPOS } from './Informes.tsx';

export function Grupos() {
  const { ruta, cong, puede } = useSesion();
  const cfg = useDatos(`${ruta}/configuracion`), p = useDatos<any[]>(`${ruta}/personas`);
  const [editar, setEditar] = useState<any>(null);
  const grupos = cfg.datos?.grupos_predicacion.filter((g: any) => g.activo) ?? [];
  const sin = p.datos?.filter((x) => !grupos.some((g: any) => g.id === x.grupo_predicacion_id)) ?? [];
  const nombre = (id: number) => p.datos?.find((x) => x.id === id)?.nombre;
  const miembro = (x: any) => <li key={x.id} style={{ padding: '.35rem 0' }}>{x.id === cong!.personaId ? <strong>{x.nombre} (vos)</strong> : x.nombre}</li>;
  return <><Titulo t="Grupos de predicación" /><Estado d={cfg}><Estado d={p}>{p.datos && <div className="dos">
    {grupos.map((g: any) => { const l = p.datos!.filter((x) => x.grupo_predicacion_id === g.id && x.id !== g.encargado_id && x.id !== g.auxiliar_id); return <section key={g.id} className="tarjeta"><div className="fila entre"><h2>{g.nombre}</h2><div className="fila"><span className="etiqueta">{p.datos!.filter((x) => x.grupo_predicacion_id === g.id).length} hermanos</span>{puede('miembros.gestionar') && <Boton tipo="redondo" icono="lapiz" aria-label={`Editar ${g.nombre}`} onClick={() => setEditar(g)} />}</div></div>
      {(g.encargado_id || g.auxiliar_id) && <p>{g.encargado_id && <><span className="suave">Encargado:</span> <strong>{nombre(g.encargado_id)}</strong><br /></>}{g.auxiliar_id && <><span className="suave">Auxiliar:</span> <strong>{nombre(g.auxiliar_id)}</strong></>}</p>}
      {l.length > 0 && <ul className="lista">{l.map(miembro)}</ul>}</section>; })}
    {sin.length > 0 && <section className="tarjeta"><h2>Sin grupo</h2><ul className="lista">{sin.map(miembro)}</ul></section>}</div>}</Estado></Estado>
    {editar && <EditarGrupo tipo="predicacion" g={editar} personas={p.datos!} cerrar={(c) => { setEditar(null); if (c) cfg.recargar(); }} />}</>;
}

export function EditarGrupo({ tipo, g, personas, cerrar }: { tipo: 'predicacion' | 'limpieza'; g: any; personas?: any[]; cerrar: (c: boolean) => void }) {
  const { ruta } = useSesion();
  const [d, setD] = useState({ nombre: g.nombre ?? '', orden: g.orden ?? 1, activo: g.activo === undefined ? true : !!g.activo, encargado_id: g.encargado_id ?? null, auxiliar_id: g.auxiliar_id ?? null });
  const a = useAccion();
  return <Dialogo t={g.id ? g.nombre : 'Agregar grupo'} cerrar={() => cerrar(false)}><form onSubmit={async (e) => { e.preventDefault(); if (await a.hacer(() => pedir('PUT', `${ruta}/grupos/${tipo}${g.id ? `/${g.id}` : ''}`, d), 'Grupo guardado')) cerrar(true); }}>
    <div className="columnas"><Campo t="Nombre"><input required maxLength={80} value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} /></Campo><Campo t="Orden"><input type="number" min={0} max={999} value={d.orden} onChange={(e) => setD({ ...d, orden: Number(e.target.value) })} /></Campo></div>
    {personas && <><Campo t="Encargado"><Elegir v={d.encargado_id} lista={personas} cambiar={(encargado_id) => setD({ ...d, encargado_id })} /></Campo><Campo t="Auxiliar"><Elegir v={d.auxiliar_id} lista={personas} cambiar={(auxiliar_id) => setD({ ...d, auxiliar_id })} /></Campo></>}
    <Tilde v={d.activo} cambiar={(activo) => setD({ ...d, activo })}>En uso</Tilde><Resultado a={a} /><Boton type="submit" tipo="fuerte ancho" disabled={a.ocupado}>Guardar</Boton></form></Dialogo>;
}

export function Hermanos() {
  const { ruta, puede } = useSesion();
  const [vista, setVista] = useState<'lista' | 'invitar'>('lista');
  const p = useDatos<any[]>(`${ruta}/personas`), cfg = useDatos(`${ruta}/configuracion`);
  const [buscar, setBuscar] = useState(''), [editar, setEditar] = useState<any>(null);
  const limpio = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const clave = (t: string) => limpio(t).split(/\s+/).sort().join(' ');
  const lista = p.datos?.filter((x) => limpio(x.nombre).includes(limpio(buscar))) ?? [];
  const repetidos = (p.datos ?? []).filter((x) => !x.rol).flatMap((x) => { const y = p.datos!.find((z) => z.rol && clave(z.nombre) === clave(x.nombre)); return y ? [{ x, y }] : []; });
  const a = useAccion();
  return <><Titulo t="Hermanos">{vista === 'lista' && <Boton tipo="blanco" icono="mas" onClick={() => setEditar({})}>Agregar</Boton>}</Titulo>
    <Opciones nombre="Sección" valor={vista} cambiar={setVista} opciones={[['lista', 'Lista'], ['invitar', 'Invitaciones']]} />
    {vista === 'invitar' ? <Invitaciones /> : <>
      {repetidos.map(({ x, y }) => <div key={x.id} className="aviso ojo fila entre"><span><strong>{y.nombre}</strong> ya tiene cuenta y también está cargado sin cuenta.</span><Boton tipo="blanco" disabled={a.ocupado} onClick={() => a.hacer(() => pedir('POST', `${ruta}/personas/vincular`, { sin_cuenta: x.id, con_cuenta: y.id }).then(p.recargar), 'Listo, quedaron unidos')}>Unir</Boton></div>)}<Resultado a={a} />
      <section className="tarjeta"><Campo t="Buscar"><input type="search" value={buscar} onChange={(e) => setBuscar(e.target.value)} /></Campo><Estado d={p}><p className="suave">{lista.length} hermanos, {lista.filter((x) => x.rol).length} con cuenta</p>
        <ul className="lista">{lista.map((x) => <li key={x.id}><div className="crece"><strong>{x.nombre}</strong><div className="chico suave">{[x.rol ? x.rolNombre : 'Sin cuenta', x.tipo_publicador !== 'publicador' && TIPOS[x.tipo_publicador as keyof typeof TIPOS], cfg.datos?.grupos_predicacion.find((g: any) => g.id === x.grupo_predicacion_id)?.nombre, x.modo_simple && 'Modo simple'].filter(Boolean).join(', ')}</div></div><Boton tipo="redondo" icono="lapiz" aria-label={`Editar a ${x.nombre}`} onClick={() => setEditar(x)} /></li>)}</ul></Estado></section></>}
    {editar && cfg.datos && <EditarPersona x={editar} cfg={cfg.datos} todos={p.datos ?? []} cerrar={(c) => { setEditar(null); if (c) p.recargar(); }} admin={puede('roles.asignar')} />}</>;
}

function EditarPersona({ x, cfg, todos, admin, cerrar }: { x: any; cfg: any; todos: any[]; admin: boolean; cerrar: (c: boolean) => void }) {
  const { ruta, refrescar } = useSesion();
  const [d, setD] = useState({ nombre: x.nombre ?? '', tipo_publicador: x.tipo_publicador ?? 'publicador', grupo_limpieza_id: x.grupo_limpieza_id ?? null, grupo_predicacion_id: x.grupo_predicacion_id ?? null });
  const [union, setUnion] = useState<number | null>(null);
  const [simple, setSimple] = useState(!!x.modo_simple);
  const a = useAccion();
  const listo = async (f: () => Promise<any>) => { if (await a.hacer(f, 'Listo')) { refrescar(); cerrar(true); } };
  return <Dialogo t={x.id ? x.nombre : 'Agregar hermano'} cerrar={() => cerrar(false)}>
    {x.correo && <p className="suave">{x.correo}{x.telefono ? `, ${x.telefono}` : ''}<br />Último acceso: {x.ultimo_acceso_en ? momento(x.ultimo_acceso_en) : 'nunca'}</p>}
    <form onSubmit={(e) => { e.preventDefault(); listo(async () => { await pedir(x.id ? 'PUT' : 'POST', `${ruta}/personas${x.id ? `/${x.id}` : ''}`, d); if (x.rol && simple !== !!x.modo_simple) await pedir('PUT', `${ruta}/miembros/${x.membresia_id}/modo-simple`, { activo: simple }); }); }}>
      <Campo t="Nombre y apellido"><input required maxLength={160} value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} /></Campo>
      <Campo t="Informa como"><select value={d.tipo_publicador} onChange={(e) => setD({ ...d, tipo_publicador: e.target.value })}>{Object.entries(TIPOS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Campo>
      <div className="columnas"><Campo t="Grupo de predicación"><Elegir v={d.grupo_predicacion_id} lista={cfg.grupos_predicacion.filter((g: any) => g.activo)} cambiar={(grupo_predicacion_id) => setD({ ...d, grupo_predicacion_id })} /></Campo><Campo t="Grupo de limpieza"><Elegir v={d.grupo_limpieza_id} lista={cfg.grupos_limpieza.filter((g: any) => g.activo)} cambiar={(grupo_limpieza_id) => setD({ ...d, grupo_limpieza_id })} /></Campo></div>
      {x.rol && <Tilde v={simple} cambiar={setSimple}>Usar el modo simple: botones grandes y pocos detalles</Tilde>}
      <Boton type="submit" tipo="fuerte ancho" disabled={a.ocupado}>Guardar</Boton></form><Resultado a={a} />
    {x.id && !x.rol && <><hr /><Campo t="Enlazar con una cuenta" ayuda="Sus asignaciones e informes pasan al hermano que elijas."><Elegir v={union} lista={todos.filter((y) => y.rol)} cambiar={setUnion} /></Campo>
      <div className="fila"><Boton disabled={!union || a.ocupado} onClick={() => listo(() => pedir('POST', `${ruta}/personas/vincular`, { sin_cuenta: x.id, con_cuenta: union }))}>Enlazar</Boton><Boton tipo="peligro" disabled={a.ocupado} onClick={() => confirm(`¿Quitar a ${x.nombre}?`) && listo(() => pedir('DELETE', `${ruta}/personas/${x.id}`))}>Quitar de la lista</Boton></div></>}
    {x.rol && admin && <Rol x={x} listo={listo} ocupado={a.ocupado} />}
    {x.rol && <Boton tipo="peligro" disabled={a.ocupado} onClick={() => confirm(`¿Dar de baja a ${x.nombre}? Deja de ver la congregación.`) && listo(() => pedir('DELETE', `${ruta}/miembros/${x.membresia_id}`))}>Dar de baja</Boton>}</Dialogo>;
}

function Rol({ x, listo, ocupado }: { x: any; listo: (f: () => Promise<any>) => void; ocupado: boolean }) {
  const { ruta } = useSesion();
  const r = useDatos(`${ruta}/roles`);
  const [rol, setRol] = useState(x.rol), [extra, setExtra] = useState<string[]>(x.permisos_extra);
  const elegido = r.datos?.roles.find((y: any) => y.clave === rol);
  return <><hr /><h3>Rol y permisos</h3><Estado d={r}>
    <Campo t="Rol" ayuda={elegido?.descripcion}><select value={rol} onChange={(e) => setRol(e.target.value)}>{r.datos?.roles.map((y: any) => <option key={y.clave} value={y.clave}>{y.nombre}</option>)}</select></Campo>
    <details><summary>Permisos excepcionales{extra.length ? ` (${extra.length})` : ''}</summary>{r.datos?.permisos.filter((p: any) => p.clave !== 'roles.asignar').map((p: any) => { const incluido = elegido?.permisos.includes(p.clave); return <label key={p.clave} className="tilde"><input type="checkbox" disabled={incluido} checked={incluido || extra.includes(p.clave)} onChange={(e) => setExtra(e.target.checked ? [...extra, p.clave] : extra.filter((k) => k !== p.clave))} /><span>{p.nombre}{incluido && <span className="suave"> (ya lo da el rol)</span>}</span></label>; })}</details>
    <Boton disabled={ocupado} onClick={() => listo(() => pedir('PUT', `${ruta}/miembros/${x.membresia_id}/rol`, { rol, permisos: extra }))}>Guardar rol y permisos</Boton></Estado></>;
}

function Invitaciones() {
  const { ruta, cong } = useSesion();
  const d = useDatos<any[]>(`${ruta}/invitaciones`);
  const [f, setF] = useState({ modo: 'varios', correo: '', usos: 100, dias: 7 });
  const [copiado, setCopiado] = useState('');
  const a = useAccion();
  const enlace = (c: string) => `${location.origin}/unirse/${c}`;
  const copiar = async (c: string) => { try { await navigator.clipboard.writeText(`Unite a ${cong!.nombre}: ${enlace(c)}\nCódigo: ${c}`); setCopiado(c); } catch { prompt('Copiá el enlace:', enlace(c)); } };
  return <div className="dos"><section className="tarjeta"><h2>Invitar</h2><form onSubmit={async (e) => { e.preventDefault(); if (await a.hacer(() => pedir('POST', `${ruta}/invitaciones`, f.modo === 'correo' ? { correo: f.correo, dias: f.dias } : { usos: f.usos, dias: f.dias }), f.modo === 'correo' ? 'Invitación enviada' : 'Código creado')) d.recargar(); }}>
    <Campo t="Para quién"><select value={f.modo} onChange={(e) => setF({ ...f, modo: e.target.value })}><option value="varios">Un código para varios hermanos</option><option value="correo">Una persona, por correo</option></select></Campo>
    {f.modo === 'correo' ? <Campo t="Correo" ayuda="Solo va a servir para esa dirección."><input type="email" required value={f.correo} onChange={(e) => setF({ ...f, correo: e.target.value })} /></Campo> : <Campo t="Cuántos pueden usarlo"><input type="number" min={1} max={200} required value={f.usos} onChange={(e) => setF({ ...f, usos: Number(e.target.value) })} /></Campo>}
    <Campo t="Vence en"><select value={f.dias} onChange={(e) => setF({ ...f, dias: Number(e.target.value) })}><option value={1}>1 día</option><option value={7}>7 días</option><option value={30}>30 días</option></select></Campo>
    <Resultado a={a} /><Boton type="submit" tipo="fuerte ancho" disabled={a.ocupado}>Crear invitación</Boton></form><p className="chico suave">Todos entran con el rol Hermano. El administrador puede cambiarlo después.</p></section>
    <section className="tarjeta"><h2>Invitaciones activas</h2><Estado d={d} vacio="No hay invitaciones activas."><ul className="lista">{d.datos?.map((i) => <li key={i.id} style={{ flexWrap: 'wrap' }}><div className="crece"><span className="codigo">{i.codigo}</span><div className="chico suave">{i.correo ?? `${i.usos} de ${i.max_usos} usos`}. Vence {momento(i.vence_en)}</div></div>
      <Boton onClick={() => copiar(i.codigo)}>{copiado === i.codigo ? 'Copiado' : 'Copiar enlace'}</Boton><Boton tipo="peligro" onClick={() => confirm('¿Anular esta invitación?') && a.hacer(() => pedir('DELETE', `${ruta}/invitaciones/${i.id}`).then(d.recargar), 'Invitación anulada')}>Anular</Boton></li>)}</ul></Estado></section></div>;
}
