import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { diaLargo, diaMes, diaSemana, enLista, losDias, lunesDe, mayuscula, mesLargo, pedir, sumarDias, useAccion, useDatos } from '../api.ts';
import { dibujarCuadro } from '../cuadro.ts';
import { useSesion } from '../sesion.tsx';
import { Boton, Campo, Dialogo, Elegir, ElegirMes, Estado, Icono, Opciones, Resultado, Tilde, Titulo } from '../ui.tsx';
import { Cargar } from './Importar.tsx';

type Pestana = 'cuadro' | 'autorizados' | 'archivo';

export function Sonido() {
  const { puede } = useSesion();
  const [params, setParams] = useSearchParams();
  const opciones: [Pestana, string][] = [['cuadro', 'Cuadro del mes'], ['autorizados', 'Autorizados'], ...(puede('asignaciones.importar') ? [['archivo', 'Cargar archivo'] as [Pestana, string]] : [])];
  const pestana = opciones.find(([v]) => v === params.get('ver'))?.[0] ?? 'cuadro';
  const ir = (v: Pestana) => setParams(v === 'cuadro' ? {} : { ver: v }, { replace: true });
  return <><Titulo t="Sonido" />
    <Opciones nombre="Qué ver" valor={pestana} cambiar={ir} opciones={opciones} />
    {pestana === 'cuadro' ? <Cuadro autorizar={() => ir('autorizados')} /> : pestana === 'autorizados' ? <Autorizados /> : <Cargar pestana="sonido" />}</>;
}

// ---------- Cuadro del mes ----------
function Cuadro({ autorizar }: { autorizar: () => void }) {
  const { ruta, cong, puede } = useSesion();
  const [mes, setMes] = useState(sumarDias(cong!.hoy, 10).slice(0, 7));
  const [abierto, setAbierto] = useState<'armar' | 'imagen' | { r: any; i: number } | null>(null);
  const ajustes = useDatos(`${ruta}/sonido`), d = useDatos(`${ruta}/sonido/cronograma?mes=${mes}`);
  const a = useAccion();
  const c = d.datos, gestiona = puede('sonido.gestionar');
  const recargar = () => { d.recargar(); ajustes.recargar(); };
  const sinAutorizados: string[] = c?.tareas.filter((t: any) => !t.autorizados).map((t: any) => t.nombre) ?? [];
  const lugares = (c?.reuniones ?? []).flatMap((r: any) => c.tareas.flatMap((t: any, i: number) => (r.tareas[i] ?? []).map((p: any) => ({ ...p, r, t }))));
  const avisos = lugares.filter((l: any) => l.aviso), quedan = c?.reuniones.some((r: any) => !r.pasada);
  const armar = (todo = false) => a.hacer(() => pedir('POST', `${ruta}/sonido/cronograma`, { mes, todo }).then(d.recargar), 'Cuadro armado');
  const automatico = !!ajustes.datos?.automatico;
  return <>
    <Estado d={ajustes}>
      <section className="tarjeta"><fieldset disabled={!gestiona || a.ocupado} className="sin-borde"><Tilde v={automatico} cambiar={(activo) => a.hacer(() => pedir('PUT', `${ruta}/sonido/automatico`, { activo }).then(recargar))}><strong>Armar el sonido automáticamente</strong></Tilde></fieldset>
        {c && <p className="suave">{!automatico ? 'Si lo prendés, arma cada mes apenas estén cargados los dos días de reunión. Apagado, lo armás con el botón o cargás tu archivo.'
          : sinAutorizados.length === c.tareas.length ? 'Falta marcar quiénes están autorizados para cada tarea.'
          : !c.estado.completo ? `Va a armar ${mesLargo(mes)} cuando estén completos los dos días de reunión, para no poner a alguien que ya tenga una parte. ${!c.estado.listos.length ? 'Todavía falta confirmar los dos' : c.estado.listos[0] === 'entre_semana' ? 'Ya está entre semana, falta fin de semana' : 'Ya está fin de semana, falta entre semana'}.`
          : 'Los dos días de reunión están completos. Si alguien de sonido recibe una parte, busca un reemplazo.'}</p>}
        {automatico && c && !c.estado.completo && puede('asignaciones.reunion') && <div className="fila"><Link className="boton" to={`/asignaciones?semana=${lunesDe(c.reuniones.find((r: any) => !r.pasada)?.fecha ?? `${mes}-01`)}`}>Ir a Asignaciones</Link></div>}<Resultado a={a} /></section>
    </Estado>
    <section className="tarjeta">
      <div className="fila entre"><ElegirMes v={mes} cambiar={setMes} />
        {lugares.length > 0 && <div className="fila acciones"><Boton icono="compartir" onClick={() => setAbierto('imagen')}>Compartir</Boton><a className="boton" href={`/api${ruta}/sonido/cronograma.xlsx?mes=${mes}`}><Icono n="bajar" />Excel</a></div>}</div>
      <Estado d={d}>{c && (!c.reuniones.length ? <p className="suave">Ese mes todavía no está en el calendario.</p> : <>
        <div className="tabla"><table className="cuadro"><thead><tr><th>Fecha</th>{c.tareas.map((t: any) => <th key={t.id}>{t.nombre}</th>)}</tr></thead>
          <tbody>{c.reuniones.map((r: any) => <tr key={r.id} className={r.pasada ? 'pasada' : ''}><th scope="row">{mayuscula(diaSemana(r.fecha))} {Number(r.fecha.slice(8))}</th>
            {c.tareas.map((t: any, i: number) => <td key={t.id} data-tarea={t.nombre}>{r.tareas[i] && <button type="button" onClick={() => setAbierto({ r, i })} aria-label={`Cambiar ${t.nombre} del ${diaMes(r.fecha)}`}>
              {r.tareas[i].map((p: any) => <span key={p.lugar} className={p.aviso ? 'ojo' : ''} title={p.nombre}>{p.corto}</span>)}{!r.pasada && r.tareas[i].length < t.cupo && <span className={lugares.length ? 'falta' : 'suave'}>{lugares.length ? 'Falta' : 'Sin asignar'}</span>}</button>}</td>)}</tr>)}</tbody></table></div>
        {avisos.length + c.vacios.length > 0 && <div className="aviso ojo"><strong>Para revisar</strong>{c.vacios.map((v: any) => <div key={`${v.fecha}${v.tarea}`}>{mayuscula(diaMes(v.fecha))}, {v.tarea} sin cubrir: {v.motivo[0].toLowerCase() + v.motivo.slice(1)}.</div>)}{avisos.map((l: any) => <div key={`${l.r.id}-${l.t.id}-${l.lugar}`}>{mayuscula(diaMes(l.r.fecha))}, {l.t.nombre}, {l.nombre}: {l.aviso[0].toLowerCase() + l.aviso.slice(1)}.</div>)}</div>}
        {sinAutorizados.length > 0 && <div className="aviso fila entre"><span>Falta marcar quién puede hacer: {enLista(sinAutorizados)}.</span><Boton tipo="blanco" onClick={autorizar}>Ver autorizados</Boton></div>}
        {quedan && sinAutorizados.length < c.tareas.length && <div className="fila"><Boton tipo="fuerte" disabled={a.ocupado} onClick={() => (c.estado.faltan.length || lugares.some((l: any) => !l.r.pasada) ? setAbierto('armar') : armar())}>{lugares.length ? 'Volver a armar' : 'Armar el mes'}</Boton></div>}
      </>)}</Estado></section>
    {c?.participacion.length > 0 && <section className="tarjeta"><h2>Participación en {mesLargo(mes)}</h2><ul className="participacion">{c.participacion.map((p: any) => <li key={p.id}><span>{p.nombre}</span><span className={`etiqueta ${p.veces ? '' : 'ojo'}`}>{p.veces === 0 ? 'No participa' : p.veces === 1 ? '1 vez' : `${p.veces} veces`}</span></li>)}</ul></section>}
    {abierto === 'armar' && <Armar mes={mes} faltan={c.estado.faltan.map((f: any) => f.fecha)} aMano={lugares.some((l: any) => !l.automatica && !l.r.pasada)} cerrar={() => setAbierto(null)} armar={(todo) => { setAbierto(null); void armar(todo); }} />}
    {abierto === 'imagen' && <Imagen mes={mes} c={c} cerrar={() => setAbierto(null)} />}
    {abierto && typeof abierto === 'object' && <Cambiar r={abierto.r} t={c.tareas[abierto.i]} hay={abierto.r.tareas[abierto.i]} cerrar={(cambio) => { setAbierto(null); if (cambio) d.recargar(); }} />}
  </>;
}

function Armar({ mes, faltan, aMano, cerrar, armar }: { mes: string; faltan: string[]; aMano: boolean; cerrar: () => void; armar: (todo: boolean) => void }) {
  const [todo, setTodo] = useState(false);
  return <Dialogo t={`Armar ${mesLargo(mes)}`} cerrar={cerrar}>
    {faltan.length > 0 && <p className="aviso ojo">Falta cargar las reuniones: {losDias(faltan)}. Si lo armás ahora, puede quedar en sonido alguien que ese día tenga una parte.</p>}
    <p>Se vuelve a repartir lo que falta de este mes. Las reuniones que ya pasaron no cambian.</p>
    {aMano && <Tilde v={todo} cambiar={setTodo}>Cambiar también lo que se cargó a mano</Tilde>}
    <div className="fila"><Boton tipo="fuerte" onClick={() => armar(todo)}>{faltan.length ? 'Armar igual' : 'Armar'}</Boton><Boton onClick={cerrar}>Cancelar</Boton></div></Dialogo>;
}

/** Cambia a mano una tarea de una reunión. Lo cambiado a mano no lo toca el armado automático. */
function Cambiar({ r, t, hay, cerrar }: { r: any; t: any; hay: any[]; cerrar: (cambio: boolean) => void }) {
  const { ruta } = useSesion();
  const d = useDatos(`${ruta}/sonido`);
  const [quienes, setQuienes] = useState<(number | null)[]>(() => Array.from({ length: Math.max(t.cupo, hay.length) }, (_, i) => hay[i]?.id ?? null));
  const a = useAccion();
  const permitidos = new Set<number>(d.datos?.tareas.find((x: any) => x.id === t.id)?.autorizados), quedo = new Set(hay.map((p) => p.id));
  const lista = (d.datos?.personas ?? []).filter((p: any) => permitidos.has(p.id) || quedo.has(p.id));
  return <Dialogo t={t.nombre} cerrar={() => cerrar(false)}><p className="suave">{mayuscula(diaLargo(r.fecha))}</p><Estado d={d}>
    <form onSubmit={async (e) => { e.preventDefault(); if (await a.hacer(() => pedir('PUT', `${ruta}/reuniones/${r.id}/puestos/${t.id}`, { personas: quienes.filter((x) => x !== null) }), 'Cambio guardado')) cerrar(true); }}>
      {quienes.map((q, i) => <Campo key={i} t={quienes.length > 1 ? `Hermano ${i + 1}` : 'Hermano'}><Elegir v={q} lista={lista} cambiar={(n) => setQuienes(quienes.map((x, j) => (j === i ? n : x)))} /></Campo>)}
      <p className="chico suave">Aparecen solo los autorizados para esta tarea.</p>
      <Resultado a={a} /><Boton type="submit" tipo="fuerte ancho" disabled={a.ocupado}>Guardar</Boton></form></Estado></Dialogo>;
}

/** El cuadro como imagen, para mandarlo al grupo. */
function Imagen({ mes, c, cerrar }: { mes: string; c: any; cerrar: () => void }) {
  const { cong } = useSesion();
  const [foto, setFoto] = useState<{ archivo: File; url: string } | null>(null);
  const a = useAccion();
  const nombre = `sonido-${mes}.png`;
  useEffect(() => {
    let url = '', vigente = true;
    void a.hacer(async () => {
      const b = await dibujarCuadro(`Sonido, ${mesLargo(mes)}`, cong!.nombre, c);
      if (vigente) { url = URL.createObjectURL(b); setFoto({ url, archivo: new File([b], nombre, { type: 'image/png' }) }); }
    });
    return () => { vigente = false; URL.revokeObjectURL(url); };
  }, []);
  const datos = foto && { files: [foto.archivo] };
  // Cerrar la ventana de compartir sin elegir nada no es un error.
  const compartir = () => navigator.share(datos!).catch((e) => { if (e.name !== 'AbortError') throw e; });
  return <Dialogo t="Compartir el cuadro" clase="grande" cerrar={cerrar}>
    {foto && <><img className="foto-cuadro" src={foto.url} alt={`Cuadro de sonido de ${mesLargo(mes)}`} />
      <div className="fila">{navigator.canShare?.(datos!) && <Boton tipo="fuerte" icono="compartir" onClick={() => a.hacer(compartir)}>Compartir</Boton>}
        {'ClipboardItem' in window && <Boton onClick={() => a.hacer(() => navigator.clipboard.write([new ClipboardItem({ 'image/png': foto.archivo })]), 'Imagen copiada')}>Copiar</Boton>}
        <a className="boton" href={foto.url} download={nombre}><Icono n="bajar" />Descargar</a></div></>}<Resultado a={a} /></Dialogo>;
}

// ---------- Autorizados ----------
function Autorizados() {
  const { ruta, puede } = useSesion();
  const d = useDatos(`${ruta}/sonido`);
  const [tarea, setTarea] = useState('');
  const [busca, setBusca] = useState('');
  const [marcas, setMarcas] = useState<Record<number, Set<number>>>({});
  const a = useAccion();
  useEffect(() => { if (d.datos) setMarcas(Object.fromEntries(d.datos.tareas.map((t: any) => [t.id, new Set(t.autorizados)]))); }, [d.datos]);
  const tareas: any[] = d.datos?.tareas ?? [], t = tareas.find((x) => String(x.id) === tarea) ?? tareas[0];
  const limpio = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const personas: any[] = useMemo(() => (d.datos?.personas ?? []).filter((p: any) => limpio(p.nombre).includes(limpio(busca.trim()))), [d.datos, busca]);
  const gestiona = puede('sonido.gestionar'), si = marcas[t?.id] ?? new Set<number>();
  // Se marca al toque y se guarda atrás; si no se pudo guardar, vuelve a como estaba.
  const marcar = (persona: number, autorizado: boolean) => {
    const poner = (v: boolean) => setMarcas((m) => { const s = new Set(m[t.id]); if (v) s.add(persona); else s.delete(persona); return { ...m, [t.id]: s }; });
    poner(autorizado);
    void a.hacer(() => pedir('PUT', `${ruta}/sonido/autorizados/${t.id}/${persona}`, { autorizado })).then((bien) => { if (!bien) poner(!autorizado); });
  };
  return <Estado d={d}>{!t ? <p className="aviso">No hay tareas de sonido activas.</p> : <section className="tarjeta">
    <Opciones nombre="Tarea" valor={String(t.id)} cambiar={setTarea} opciones={tareas.map((x) => [String(x.id), `${x.nombre} · ${marcas[x.id]?.size ?? 0}`])} />
    <p className="suave">{gestiona ? `Tocá a cada hermano que puede hacer ${t.nombre}.` : `Pueden hacer ${t.nombre}. Los ancianos deciden quiénes.`}</p>
    {d.datos.personas.length > 12 && <input type="search" aria-label="Buscar un hermano" placeholder="Buscar un hermano" value={busca} onChange={(e) => setBusca(e.target.value)} />}
    <Resultado a={a} />
    <div key={t.id} className="autorizados" role="group" aria-label={t.nombre}>{personas.filter((p) => gestiona || si.has(p.id)).map((p) => <button key={p.id} type="button" aria-pressed={si.has(p.id)} disabled={!gestiona} onClick={() => marcar(p.id, !si.has(p.id))}><Icono n={si.has(p.id) ? 'tilde' : 'mas'} />{p.nombre}</button>)}</div>
    {!personas.length && <p className="suave">No hay hermanos con ese nombre.</p>}{t.cupo > 0 && si.size > 0 && si.size < t.cupo * 2 && <p className="aviso ojo">Con {si.size === 1 ? 'un solo autorizado' : `${si.size} autorizados`} va a haber reuniones sin cubrir: nadie repite la misma tarea dos reuniones seguidas.</p>}</section>}</Estado>;
}
