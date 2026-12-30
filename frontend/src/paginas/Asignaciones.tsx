import { Fragment, useState } from 'react';
import { useSearchParams } from 'react-router';
import { diaLargo, horaCorta, lunesDe, mayuscula, pedir, sumarDias, useAccion, useDatos } from '../api.ts';
import { useSesion } from '../sesion.tsx';
import { Boton, Campo, Deslizar, Dialogo, Elegir, Estado, Opciones, Resultado, SelectorSemana, Titulo } from '../ui.tsx';

type Vista = 'reunion' | 'sonido' | 'acomodadores' | 'limpieza' | 'mias';
const AREA: Record<string, number> = { sonido: 1, reunion: 2, acomodadores: 3, limpieza: 4 };
const PERMISO: Record<number, string> = { 1: 'asignaciones.sonido', 2: 'asignaciones.reunion', 3: 'asignaciones.acomodadores', 4: 'limpieza.gestionar' };
const SECCIONES: [string, string][] = [['tesoros', 'Tesoros de la Biblia'], ['maestros', 'Seamos mejores maestros'], ['vida', 'Nuestra vida cristiana']];
export const TIPO_SEMANA = { normal: 'Semana normal', visita: 'Visita del superintendente', asamblea: 'Asamblea', sin_reunion: 'Sin reuniones' };

export function Asignaciones() {
  const { cong, ruta, puede } = useSesion();
  const [params, setParams] = useSearchParams();
  const vista = (params.get('ver') as Vista) || 'reunion';
  const lunes = params.get('semana') ?? lunesDe(cong!.hoy);
  const poner = (c: Record<string, string>) => setParams({ ver: vista, semana: lunes, ...c }, { replace: true });
  const d = useDatos(vista === 'mias' ? null : `${ruta}/semanas/${lunes}`);
  const [editar, setEditar] = useState<any>(null);
  const area = AREA[vista];
  const edita = !!area && puede(PERMISO[area]!);
  return <>
    <Titulo t="Asignaciones">{puede('reuniones.gestionar') && d.datos?.id && <Boton tipo="blanco extra" icono="ajustes" onClick={() => setEditar({ que: 'semana' })}>Cambiar la semana</Boton>}</Titulo>
    <Opciones nombre="Qué ver" valor={vista} cambiar={(v) => poner({ ver: v })} opciones={[['reunion', 'Reunión'], ['sonido', 'Sonido'], ['acomodadores', 'Acomodadores'], ['limpieza', 'Limpieza'], ['mias', 'Las mías']]} />
    {vista === 'mias' ? <Mias /> : <>
      <SelectorSemana lunes={lunes} cambiar={(l) => poner({ semana: l })} />
      <Deslizar clave={lunes}><Estado d={d}>{d.datos && (d.datos.id === null ? <p className="aviso">Esta semana todavía no está en el calendario. Se cargan 12 semanas por adelantado.</p> : <>
        {d.datos.tipo !== 'normal' && <p className="aviso ojo"><strong>{TIPO_SEMANA[d.datos.tipo as keyof typeof TIPO_SEMANA]}</strong>{d.datos.nota ? `: ${d.datos.nota}` : ''}</p>}
        {vista === 'limpieza' && <section className="tarjeta"><div className="fila entre"><div><p className="suave">Limpia esta semana</p><h2>{d.datos.limpieza_grupo ?? 'Nadie: no hay reuniones'}</h2></div>{edita && <Boton icono="lapiz" onClick={() => setEditar({ que: 'limpieza' })}>Cambiar</Boton>}</div>
          {!!d.datos.limpieza_manual && <p className="chico suave">Elegido a mano. Las semanas siguientes continúan la rotación desde este grupo.</p>}</section>}
        <div className={vista === 'reunion' ? 'formulario' : 'dos'}>{d.datos.reuniones.map((r: any) => <Reunion key={r.id} r={r} area={area!} edita={edita} editar={setEditar} />)}</div>
      </>)}</Estado></Deslizar></>}
    {editar && <Editar e={editar} semana={d.datos} cerrar={(cambio) => { setEditar(null); if (cambio) d.recargar(); }} />}
  </>;
}

function Reunion({ r, area, edita, editar }: { r: any; area: number; edita: boolean; editar: (e: any) => void }) {
  const { puede, cong } = useSesion();
  const puestos = r.puestos.filter((p: any) => p.area_id === area);
  const linea = (p: any) => <div key={p.id} className={`puesto ${p.hora ? '' : 'sin-hora'}`}>
    {p.hora && <span className="hora suave numero">{horaCorta(p.hora)}</span>}
    <span>{p.titulo ?? p.nombre}{p.minutos ? <span className="suave"> ({p.minutos} min)</span> : null}{p.titulo && p.titulo !== p.nombre && <span className="chico suave"><br />{p.nombre}</span>}</span>
    <span className="quien">{p.personas.length ? p.personas.map((x: any, i: number) => <Fragment key={x.id}>{i > 0 && (area === 2 ? ' / ' : ', ')}{x.id === cong!.personaId ? <mark>{x.nombre} (vos)</mark> : x.nombre}</Fragment>) : <span className="vacio">Sin asignar</span>}</span>
    {edita && r.estado === 'programada' ? <Boton tipo="redondo editar" icono="lapiz" aria-label={`Asignar ${p.nombre}`} onClick={() => editar({ que: 'puesto', r, p })} /> : <span />}
  </div>;
  const generales = puestos.filter((p: any) => p.seccion === 'general');
  const esFinal = (p: any) => /final|conclusi/i.test(p.nombre);
  return <section className="tarjeta">
    <div className="fila entre"><div><h2>{mayuscula(diaLargo(r.fecha))}, {horaCorta(r.hora)}</h2><p className="suave">{r.tipo === 'entre_semana' ? 'Reunión de entre semana' : 'Reunión pública y La Atalaya'}</p></div>
      <div className="fila">{r.estado === 'programada' && r.fecha < cong!.hoy && <span className="etiqueta">Ya pasó</span>}{r.estado === 'cancelada' && <span className="etiqueta mal">No hay reunión{r.motivo ? `: ${r.motivo}` : ''}</span>}{puede('reuniones.gestionar') && <Boton tipo="redondo extra" icono="ajustes" aria-label="Cambiar día u hora de esta reunión" onClick={() => editar({ que: 'reunion', r })} />}</div></div>
    {r.estado === 'programada' && <>
      {area === 2 && (r.tema || r.canciones || edita) && <div className="fila entre"><p>{r.tema && <strong>{r.tema}</strong>}{r.tema && r.canciones && ', '}{r.canciones && `canciones ${r.canciones}`}{!r.tema && !r.canciones && <span className="suave">Sin lectura ni canciones cargadas</span>}</p>{edita && <Boton tipo="redondo" icono="lapiz" aria-label="Cambiar lectura y canciones" onClick={() => editar({ que: 'tema', r })} />}</div>}
      <div>{generales.filter((p: any) => !esFinal(p)).map(linea)}</div>
      {SECCIONES.map(([s, t]) => { const l = puestos.filter((p: any) => p.seccion === s); return l.length > 0 && <div key={s} className={`seccion ${s}`}><h3>{t}</h3>{l.map(linea)}</div>; })}
      <div>{generales.filter(esFinal).map(linea)}</div>
      {area === 1 && r.veMateriales && <Boton icono="archivo" onClick={() => editar({ que: 'material', r })}>Material y anotaciones{r.materiales ? ` (${r.materiales})` : ''}</Boton>}
    </>}
  </section>;
}

function Mias() {
  const { ruta, cong } = useSesion();
  const d = useDatos(`${ruta}/mis-asignaciones`);
  const [material, setMaterial] = useState<any>(null);
  const reunion = (a: any) => <li key={a.id}><div className="crece"><strong>{a.puesto}{a.titulo ? `: ${a.titulo}` : ''}</strong>{a.area_id === 2 && a.lugar > 1 && ' (ayudante)'}<br /><span className="suave">{mayuscula(diaLargo(a.fecha))}, {horaCorta(a.hora)}</span></div>
    {a.estado === 'cancelada' ? <span className="etiqueta mal">Cancelada</span> : a.area_id === 1 && <Boton icono="archivo" onClick={() => setMaterial({ id: a.reunion_id, fecha: a.fecha })}>Material</Boton>}</li>;
  const salida = (s: any) => <li key={`s${s.id}`}><div className="crece"><strong>Conducir la salida: {s.punto_encuentro}</strong><br /><span className="suave">{mayuscula(diaLargo(s.fecha))}, {horaCorta(s.hora)}</span></div></li>;
  const lista = (sirve: (x: any) => boolean) => [...d.datos.reuniones.filter(sirve).map(reunion), ...d.datos.salidas.filter(sirve).map(salida)];
  const vienen = d.datos ? lista((x) => x.fecha >= cong!.hoy) : [], pasaron = d.datos ? lista((x) => x.fecha < cong!.hoy) : [];
  return <><section className="tarjeta"><Estado d={d}>{vienen.length ? <ul className="lista">{vienen}</ul> : <p>No tenés asignaciones por delante.</p>}</Estado></section>
    {pasaron.length > 0 && <section className="tarjeta"><h2>Ya pasaron esta semana</h2><ul className="lista">{pasaron}</ul></section>}
    {material && <Dialogo t={`Material del ${diaLargo(material.fecha)}`} cerrar={() => setMaterial(null)}><Material r={material} /></Dialogo>}</>;
}

function Material({ r }: { r: any }) {
  const { ruta, puede } = useSesion();
  const d = useDatos<any[]>(`${ruta}/reuniones/${r.id}/materiales`);
  const a = useAccion();
  return <>
    <Estado d={d} vacio="Todavía no hay archivos ni anotaciones."><ul className="lista">{d.datos?.map((m) => <li key={m.id}><div className="crece"><strong>{m.titulo}</strong>{m.nota && <p style={{ whiteSpace: 'pre-line' }}>{m.nota}</p>}{m.archivo_id && <a href={`/api${ruta}/archivos/${m.archivo_id}`} target="_blank" rel="noreferrer">{m.archivo}</a>}<div className="chico suave">{m.autor}</div></div>
      {puede('materiales.gestionar') && <Boton tipo="redondo" icono="cerrar" aria-label={`Quitar ${m.titulo}`} onClick={() => confirm(`¿Quitar "${m.titulo}"?`) && a.hacer(() => pedir('DELETE', `${ruta}/materiales/${m.id}`).then(d.recargar))} />}</li>)}</ul></Estado>
    {puede('materiales.gestionar') && <form onSubmit={async (e) => { e.preventDefault(); const f = e.currentTarget; const x = new FormData(f); if (!(x.get('archivo') as File)?.size) x.delete('archivo'); if (await a.hacer(() => pedir('POST', `${ruta}/reuniones/${r.id}/materiales`, x), 'Agregado')) { f.reset(); d.recargar(); } }}>
      <h3>Agregar</h3><Campo t="Título"><input name="titulo" required maxLength={160} /></Campo><Campo t="Anotación"><textarea name="nota" maxLength={5000} /></Campo><Campo t="Archivo" ayuda="Imagen, PDF, video, audio u Office. Hasta 25 MB."><input type="file" name="archivo" /></Campo>
      <Boton type="submit" tipo="fuerte" disabled={a.ocupado}>Agregar</Boton></form>}<Resultado a={a} /></>;
}

function Editar({ e, semana, cerrar }: { e: any; semana: any; cerrar: (cambio: boolean) => void }) {
  if (e.que === 'puesto') return <EditarPuesto r={e.r} p={e.p} cerrar={cerrar} />;
  if (e.que === 'material') return <Dialogo t={`Material del ${diaLargo(e.r.fecha)}`} cerrar={() => cerrar(true)}><Material r={e.r} /></Dialogo>;
  return <EditarDatos e={e} semana={semana} cerrar={cerrar} />;
}

function EditarPuesto({ r, p, cerrar }: { r: any; p: any; cerrar: (c: boolean) => void }) {
  const { ruta, cong } = useSesion();
  const personas = useDatos<any[]>(`${ruta}/personas`);
  const [quienes, setQuienes] = useState<(number | null)[]>(() => Array.from({ length: Math.max(p.cupo, p.personas.length) }, (_, i) => p.personas[i]?.id ?? null));
  const [parte, setParte] = useState({ titulo: p.titulo ?? '', hora: horaCorta(p.hora), minutos: p.minutos ? String(p.minutos) : '' });
  const a = useAccion();
  const lista = [...(personas.datos ?? []), ...p.personas.filter((x: any) => personas.datos && !personas.datos.some((y) => y.id === x.id))];
  const nombreLugar = (i: number) => (p.area_id === 2 ? (i === 0 ? 'Hermano' : /estudio b/i.test(p.nombre) ? 'Lector' : 'Ayudante') : quienes.length > 1 ? `Hermano ${i + 1}` : 'Hermano');
  return <Dialogo t={p.nombre} cerrar={() => cerrar(false)}>{r.fecha < cong!.hoy ? <p className="aviso ojo">Esta reunión ya pasó: fue el {diaLargo(r.fecha)}. Si querés asignar la próxima, cambiá de semana.</p> : <p className="suave">{mayuscula(diaLargo(r.fecha))}</p>}<Estado d={personas}>
    <form onSubmit={async (e) => { e.preventDefault(); if (await a.hacer(() => pedir('PUT', `${ruta}/reuniones/${r.id}/puestos/${p.id}`, { personas: quienes.filter((x) => x !== null), titulo: parte.titulo, hora: parte.hora || null, minutos: Number(parte.minutos) || null }))) cerrar(true); }}>
      {quienes.map((q, i) => <Campo key={i} t={nombreLugar(i)}><Elegir v={q} lista={lista} cambiar={(n) => setQuienes(quienes.map((x, j) => (j === i ? n : x)))} /></Campo>)}
      {quienes.length < 10 && <Boton icono="mas" onClick={() => setQuienes([...quienes, null])}>Sumar otro</Boton>}
      {p.area_id === 2 && <><Campo t="Título de la parte"><input maxLength={200} value={parte.titulo} onChange={(e) => setParte({ ...parte, titulo: e.target.value })} /></Campo>
        <div className="columnas"><Campo t="Hora"><input type="time" value={parte.hora} onChange={(e) => setParte({ ...parte, hora: e.target.value })} /></Campo><Campo t="Minutos"><input type="number" min={1} max={240} value={parte.minutos} onChange={(e) => setParte({ ...parte, minutos: e.target.value })} /></Campo></div></>}
      <Resultado a={a} /><Boton type="submit" tipo="fuerte ancho" disabled={a.ocupado}>Guardar</Boton></form></Estado></Dialogo>;
}

function EditarDatos({ e, semana, cerrar }: { e: any; semana: any; cerrar: (c: boolean) => void }) {
  const { ruta } = useSesion();
  const cfg = useDatos(e.que === 'limpieza' ? `${ruta}/configuracion` : null);
  const r = e.r;
  const [d, setD] = useState<any>(e.que === 'semana' ? { tipo: semana.tipo, nota: semana.nota ?? '' } : e.que === 'limpieza' ? { grupo_id: semana.limpieza_manual ? semana.limpieza_grupo_id : null }
    : e.que === 'tema' ? { tema: r.tema ?? '', canciones: r.canciones ?? '' } : { fecha: r.fecha, hora: horaCorta(r.hora), estado: r.estado, motivo: r.motivo ?? '' });
  const a = useAccion();
  const c = (k: string) => ({ value: d[k], onChange: (x: any) => setD({ ...d, [k]: x.target.value }) });
  const titulo = { semana: 'Cambiar la semana', limpieza: 'Grupo de limpieza', tema: 'Lectura y canciones', reunion: 'Cambiar esta reunión' }[e.que as string]!;
  const destino = { semana: `semanas/${semana.id}`, limpieza: `semanas/${semana.id}/limpieza`, tema: `reuniones/${r?.id}`, reunion: `reuniones/${r?.id}` }[e.que as string];
  return <Dialogo t={titulo} cerrar={() => cerrar(false)}><form onSubmit={async (x) => { x.preventDefault(); if (await a.hacer(() => pedir('PUT', `${ruta}/${destino}`, d))) cerrar(true); }}>
    {e.que === 'semana' && <><Campo t="Tipo de semana" ayuda="Con asamblea o sin reuniones se cancelan las dos y la limpieza pasa a la semana siguiente."><select {...c('tipo')}>{Object.entries(TIPO_SEMANA).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Campo><Campo t="Nota"><input maxLength={255} {...c('nota')} /></Campo></>}
    {e.que === 'limpieza' && <Estado d={cfg}><Campo t="Grupo"><Elegir v={d.grupo_id} cambiar={(n) => setD({ grupo_id: n })} vacio="Seguir la rotación automática" lista={cfg.datos?.grupos_limpieza.filter((g: any) => g.activo) ?? []} /></Campo></Estado>}
    {e.que === 'tema' && <><Campo t={r.tipo === 'entre_semana' ? 'Lectura semanal' : 'Tema del discurso público'}><input maxLength={200} {...c('tema')} /></Campo><Campo t="Canciones"><input maxLength={60} placeholder="119, 60 y 135" {...c('canciones')} /></Campo></>}
    {e.que === 'reunion' && <><div className="columnas"><Campo t="Día"><input type="date" required min={semana.fecha_inicio} max={sumarDias(semana.fecha_inicio, 6)} {...c('fecha')} /></Campo><Campo t="Hora"><input type="time" required {...c('hora')} /></Campo></div>
      <Campo t="Estado"><select {...c('estado')}><option value="programada">Se hace</option><option value="cancelada">No se hace</option></select></Campo>{d.estado === 'cancelada' && <Campo t="Motivo"><input maxLength={255} {...c('motivo')} /></Campo>}</>}
    <Resultado a={a} /><Boton type="submit" tipo="fuerte ancho" disabled={a.ocupado}>Guardar</Boton></form></Dialogo>;
}
