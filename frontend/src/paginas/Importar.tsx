import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { diaLargo, lunesDe, mayuscula, mesLargo, pedir, sumarDias, useAccion, useDatos } from '../api.ts';
import { useSesion } from '../sesion.tsx';
import { Boton, Campo, ElegirMes, Estado, Icono, Opciones, Resultado, Titulo } from '../ui.tsx';

type Pestana = 'entre_semana' | 'fin_de_semana' | 'sonido' | 'otros' | 'personas';

/** Cada cuadro lo hace un hermano distinto: cada pestaña tiene su Excel y no toca lo de las otras. El de sonido está en su panel. */
export function Importar() {
  const { puede } = useSesion();
  const [params, setParams] = useSearchParams();
  const reunion = puede('asignaciones.reunion'), otros = ['asignaciones.acomodadores', 'limpieza.gestionar'].some(puede);
  const opciones: [Pestana, string][] = [...(reunion ? [['entre_semana', 'Entre semana'], ['fin_de_semana', 'Fin de semana']] : []), ...(otros ? [['otros', 'Acomodadores y limpieza']] : []), ...(puede('miembros.gestionar') ? [['personas', 'Hermanos por grupo']] : [])] as [Pestana, string][];
  const pestana = opciones.find(([v]) => v === params.get('parte'))?.[0] ?? opciones[0]?.[0];
  return <><Titulo t="Cargar desde Excel" />
    {!pestana ? <p className="aviso">No tenés asignaciones a cargo para subir.</p> : <>
      <Opciones nombre="Qué cargar" valor={pestana} cambiar={(v) => setParams({ parte: v }, { replace: true })} opciones={opciones} />
      <Cargar key={pestana} pestana={pestana} /></>}</>;
}

export function Cargar({ pestana }: { pestana: Pestana }) {
  const { ruta, cong } = useSesion();
  const [mes, setMes] = useState(sumarDias(cong!.hoy, 10).slice(0, 7));
  const [id, setId] = useState<number | null>(null);
  const a = useAccion();
  const personas = pestana === 'personas';
  if (id) return <Previa id={id} volver={() => setId(null)} />;
  return <section className="tarjeta">
    {personas ? <p>Una columna por grupo (<strong>Grupo 1</strong>, <strong>Grupo 2</strong>…) con los nombres debajo, o dos columnas: <strong>Nombre</strong> y <strong>Grupo</strong>.</p> : <>
      <h2>1. Bajá la plantilla del mes</h2><p>Viene vacía, con las fechas {pestana === 'otros' || pestana === 'sonido' ? 'y los puestos' : 'y las partes en el orden de la reunión'}.</p>
      <div className="fila"><ElegirMes v={mes} cambiar={setMes} /><a className="boton" href={`/api${ruta}/plantilla-asignaciones?mes=${mes}&parte=${pestana}`}><Icono n="bajar" />Bajar la plantilla</a></div>
      <h2>2. Completala</h2><p>{pestana === 'entre_semana' && 'Escribí los títulos y elegí cada nombre de la lista.'}{pestana === 'fin_de_semana' && 'Elegí cada nombre de la lista y escribí el tema del discurso.'}{(pestana === 'otros' || pestana === 'sonido') && 'Elegí cada nombre de la lista.'} Lo que quede vacío se toma como que no hay nadie asignado.</p>
      <h2>3. Subila acá</h2></>}
    <form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); a.hacer(async () => setId((await pedir('POST', `${ruta}/importaciones/${personas ? 'personas' : `asignaciones?parte=${pestana}`}`, f)).id)); }}>
      <Campo t="Archivo de Excel (.xlsx)" ayuda="Primero vas a ver qué cambia. No se guarda nada hasta que confirmes."><input type="file" name="archivo" required accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" /></Campo>
      <Resultado a={a} /><Boton type="submit" tipo="fuerte" disabled={a.ocupado}>{a.ocupado ? 'Leyendo…' : 'Ver qué cambia'}</Boton></form></section>;
}

const COLOR = { nuevo: 'bien', cambia: 'cambio', vacio: 'mal', igual: '' } as Record<string, string>;
const ESTADO = { nuevo: 'Nuevo', cambia: 'Cambia', vacio: 'Queda vacío', igual: 'Igual' } as Record<string, string>;

/** Lo que había tachado y lo que queda, un dato por renglón. */
const Dato = ({ l }: { l: any }) => {
  const ver = (v: string) => (l.que === 'minutos' ? `${v} min` : v);
  return <div className={l.que === 'hermano' ? 'quien' : 'chico'}>{l.antes && l.estado !== 'igual' && <><del>{ver(l.antes)}</del>{' '}</>}
    {l.ahora ? <>{l.antes && l.estado !== 'igual' && <span aria-hidden="true">→ </span>}<span className={l.estado === 'igual' ? '' : 'fuerte'}>{ver(l.ahora)}</span>{l.con_cuenta && l.estado !== 'igual' && <> <span className="etiqueta">Con cuenta</span></>}</> : <span className="fuerte">→ {l.que === 'hermano' ? 'sin asignar' : 'sin dato'}</span>}</div>;
};

const Cambios = ({ lista }: { lista: any[] }) => <ul className="cambios">{lista.map((c) => <li key={`${c.fecha}${c.puesto}`} className={COLOR[c.estado]}>
  <div><strong>{c.puesto}</strong>{c.estado !== 'igual' && <div className="chico">{ESTADO[c.estado]}</div>}</div><div>{c.lineas.map((l: any, i: number) => <Dato key={i} l={l} />)}</div></li>)}</ul>;

function Previa({ id, volver }: { id: number; volver: () => void }) {
  const { ruta } = useSesion();
  const d = useDatos(`${ruta}/importaciones/${id}`), personas = useDatos<any[]>(`${ruta}/personas`);
  const [hecho, setHecho] = useState<{ sonido?: string[] } | null>(null);
  const a = useAccion();
  const filas: any[] = d.datos?.filas ?? [];
  const de = (e: string) => filas.filter((f) => f.estado === e);
  const errores = de('error'), buenas = filas.length - errores.length;
  const cambios: any[] = d.datos?.cambios ?? [], esPersonas = d.datos?.tipo === 'personas';
  const son = (e: string) => cambios.filter((c) => c.estado === e).length;
  const distintos = cambios.length - son('igual');
  const conCuenta = new Set(filas.filter((f) => f.con_cuenta).map((f) => f.persona_id)).size;
  const dudas = Object.values(Object.groupBy(filas.filter((f) => f.estado === 'revisar' || f.estado === 'persona_nueva'), (f) => f.texto_persona)).map((l) => l![0]!);
  const sinElegir = (f: any) => f.estado === 'persona_nueva' && f.mensaje?.startsWith('Puede ser');
  dudas.sort((x, y) => Number(sinElegir(y)) - Number(sinElegir(x)));
  const faltan = dudas.filter(sinElegir).length;
  const corregir = (texto_persona: string, persona_id: number | null) => a.hacer(() => pedir('PUT', `${ruta}/importaciones/${id}/personas`, { texto_persona, persona_id }).then(d.recargar));
  const confirmar = async () => {
    if (!await a.hacer(async () => setHecho(await pedir('POST', `${ruta}/importaciones/${id}/aplicar`, { huella: d.datos.huella })), { texto: 'Excel cargado' })) d.recargar();
  };
  const botones = <div className="fila"><Boton tipo="fuerte" disabled={a.ocupado || faltan > 0 || !(esPersonas ? buenas : distintos)} onClick={confirmar}>Confirmar</Boton><Boton onClick={volver}>Cancelar</Boton></div>;
  if (hecho) return <section className="tarjeta"><h2>Listo</h2><p>{esPersonas ? `Se cargaron ${buenas} hermanos.` : 'Las asignaciones quedaron como en el Excel.'}{!!hecho.sonido?.length && ` También se armó el sonido de ${hecho.sonido.map(mesLargo).join(' y ')}.`}</p><div className="fila"><Link className="boton fuerte" to={esPersonas ? '/grupos' : `/asignaciones${cambios[0] ? `?semana=${lunesDe(cambios[0].fecha)}` : ''}`}>Ver el resultado</Link>{!!hecho.sonido?.length && <Link className="boton" to="/sonido">Ver el sonido</Link>}<Boton onClick={volver}>Cargar otro archivo</Boton></div></section>;
  return <Estado d={d}>
    <section className="tarjeta"><h2>{d.datos?.archivo_nombre}</h2><div className="fila">{esPersonas ? <><span className="etiqueta bien">{de('lista').length} bien</span>{de('persona_nueva').length > 0 && <span className="etiqueta">{de('persona_nueva').length} nuevos</span>}</> : <>
      {son('nuevo') > 0 && <span className="etiqueta bien">{son('nuevo')} {son('nuevo') === 1 ? 'nuevo' : 'nuevos'}</span>}{son('cambia') > 0 && <span className="etiqueta cambio">{son('cambia')} {son('cambia') === 1 ? 'cambia' : 'cambian'}</span>}{son('vacio') > 0 && <span className="etiqueta mal">{son('vacio')} {son('vacio') === 1 ? 'queda vacío' : 'quedan vacíos'}</span>}{son('igual') > 0 && <span className="etiqueta">{son('igual')} sin cambios</span>}</>}{errores.length > 0 && <span className="etiqueta mal">{errores.length} no se cargan</span>}</div>
      {!esPersonas && distintos === 0 && <p>El Excel no cambia nada de lo que ya está cargado.</p>}{son('vacio') > 0 && <p className="aviso mal">Ojo: en rojo está lo que tenía a alguien, o un título, y va a quedar vacío. Revisalo antes de confirmar.</p>}{conCuenta > 0 && <p className="suave">{conCuenta === 1 ? 'Reconocimos a 1 hermano con cuenta: va' : `Reconocimos a ${conCuenta} hermanos con cuenta: van`} a ver sus asignaciones en "Las mías".</p>}{faltan > 0 && <p className="aviso ojo">Antes de confirmar, elegí quién es: {dudas.filter(sinElegir).map((f) => f.texto_persona).join(', ')}.</p>}
      <Resultado a={a} />{botones}</section>
    {dudas.length > 0 && <section className="tarjeta"><h2>Revisá estos nombres</h2><p className="suave">Elegí a quién corresponde cada uno, o dejalo como hermano nuevo.</p><ul className="lista">{dudas.map((f) => <li key={f.texto_persona} style={{ flexWrap: 'wrap' }}><div className="crece" style={{ minWidth: '11rem' }}><strong>{f.texto_persona}</strong><div className="chico suave">{f.mensaje}</div></div>
      <select style={{ width: '16rem' }} aria-label={`Quién es ${f.texto_persona}`} disabled={a.ocupado} value={sinElegir(f) ? '?' : f.persona_id ?? ''} onChange={(e) => corregir(f.texto_persona, Number(e.target.value) || null)}>{sinElegir(f) && <option value="?" disabled>Elegí quién es</option>}<option value="">Agregar como nuevo</option>{personas.datos?.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></li>)}</ul></section>}
    {errores.length > 0 && <section className="tarjeta"><h2>No se van a cargar</h2><ul className="lista">{Object.values(Object.groupBy(errores, (f) => `${f.texto_fecha}|${f.mensaje}`)).map((l) => <li key={l![0].id}><div className="crece"><strong>{l!.length > 2 ? `${l![0].texto_fecha}: ${l!.length} renglones` : l!.map((f) => `Fila ${f.fila}: ${[f.texto_fecha, f.texto_puesto, f.texto_persona].filter(Boolean).join(', ')}`).join(' · ')}</strong><div className="suave">{l![0].mensaje}</div></div></li>)}</ul></section>}
    {esPersonas ? <section className="tarjeta"><h2>Cómo queda</h2><div className="tabla"><table><thead><tr><th>Grupo</th><th>Hermano</th></tr></thead><tbody>{filas.filter((f) => f.estado !== 'error').map((f) => <tr key={f.id}><td>{f.puesto ?? 'Sin grupo'}</td><td>{f.persona ?? f.texto_persona}</td></tr>)}</tbody></table></div></section>
      : <>{Object.entries(Object.groupBy(cambios, (c) => c.fecha)).map(([fecha, l]) => { const iguales = l!.filter((c) => c.estado === 'igual'), otros = l!.filter((c) => c.estado !== 'igual'); return <section key={fecha} className="tarjeta"><h2>{mayuscula(diaLargo(fecha))}</h2>{otros.length > 0 && <Cambios lista={otros} />}{iguales.length > 0 && <details><summary>{iguales.length} sin cambios</summary><Cambios lista={iguales} /></details>}</section>; })}
        {distintos > 6 && botones}</>}</Estado>;
}
