import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { diaLargo, mesCorto, horaCorta, mayuscula, mesLargo, pedir, sumarMeses, useAccion, useDatos } from '../api.ts';
import { useSesion } from '../sesion.tsx';
import { Boton, Dialogo, Icono, Resultado, Titulo } from '../ui.tsx';

export function Inicio() {
  const { usuario, cong, ruta, puede, refrescar } = useSesion();
  const mias = useDatos(`${ruta}/mis-asignaciones`);
  const informes = useDatos(`${ruta}/informes/mios`);
  const anuncios = useDatos<any[]>(`${ruta}/anuncios`);
  const cambios = useDatos<any[]>(puede('territorios.gestionar') ? `${ruta}/territorio-cambios` : null);
  const [ampliado, setAmpliado] = useState(false);
  const archivo = useRef<HTMLInputElement>(null);
  const a = useAccion();
  const mes = sumarMeses(cong!.hoy.slice(0, 7), -1);
  const falta = cong!.personaId && informes.datos && !informes.datos.informes.some((i: any) => i.mes === mes);
  const proxima = mias.datos?.reuniones.find((r: any) => r.estado === 'programada' && r.fecha >= cong!.hoy);
  const mapa = cong!.mapa_archivo_id && `/api${ruta}/archivos/${cong!.mapa_archivo_id}`;
  const subir = (f?: File) => { if (!f) return; const d = new FormData(); d.set('archivo', f); a.hacer(() => pedir('PUT', `${ruta}/mapa`, d).then(refrescar), 'Mapa actualizado'); };
  const acceso = (a: string, t: string, i: string, clase = '') => <Link to={a} className={`acceso ${clase}`}><span className="ficha"><Icono n={i} /></span>{t}</Link>;
  return <>
    <Titulo t={`Hola, ${usuario.nombre}`} sub={mayuscula(diaLargo(cong!.hoy))} />
    {proxima && <section className="destacada"><div className="dia" aria-hidden="true"><strong className="numero">{Number(proxima.fecha.slice(8))}</strong><span>{mesCorto(proxima.fecha)}</span></div>
      <div className="texto"><p>Tu próxima asignación</p><h2>{proxima.puesto}{proxima.titulo ? `: ${proxima.titulo}` : ''}</h2><p>{mayuscula(diaLargo(proxima.fecha))}, {horaCorta(proxima.hora)}</p></div><Link to="/asignaciones?ver=mias" className="boton">Ver todas</Link></section>}
    {falta && <div className="tarjeta"><div className="fila entre"><span className="ficha extra"><Icono n="informe" /></span><div style={{ flex: 1, minWidth: '12rem' }}><h2>Falta tu informe de {mesLargo(mes)}</h2><p className="suave">Se entrega hasta el día 5.</p></div><Link to="/informes" className="boton fuerte">Completar</Link></div></div>}
    {(mapa || puede('territorios.gestionar')) && <section className="mapa vidrio" aria-label="Mapa de territorios">
      {mapa ? <button onClick={() => setAmpliado(true)}><img src={mapa} alt="Mapa de los territorios. Tocá para ampliar" /></button> : <div style={{ padding: '1.2rem' }} className="formulario"><h2>Mapa de territorios</h2><p>Subí la foto del mapa y todos la van a ver acá.</p></div>}
      {puede('territorios.gestionar') && <div className="fila extra" style={{ padding: '.5rem .3rem .2rem' }}>
        <input ref={archivo} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { subir(e.target.files?.[0]); e.target.value = ''; }} />
        <Boton tipo="blanco" icono="archivo" disabled={a.ocupado} onClick={() => archivo.current?.click()}>{mapa ? 'Cambiar la foto' : 'Subir la foto'}</Boton><Resultado a={a} /></div>}
    </section>}
    <nav className="accesos" aria-label="Accesos">
      {acceso('/asignaciones', 'Asignaciones', 'programa')}{acceso('/informes', cong!.personaId ? 'Mi informe' : 'Informes', 'informe')}{acceso('/salidas', 'Salidas de predicación', 'salida')}
      {acceso('/territorios', cambios.datos?.length ? `Territorios: ${cambios.datos.length} por resolver` : 'Territorios', 'mapa')}{acceso('/anuncios', 'Cartas y anuncios', 'anuncio')}{acceso('/grupos', 'Grupos de predicación', 'grupo', 'extra')}
      {puede('asignaciones.sonido') && acceso('/sonido', 'Sonido', 'sonido', 'extra')}{puede('asignaciones.importar') && acceso('/importar', 'Cargar Excel', 'excel', 'extra')}{puede('miembros.gestionar') && acceso('/hermanos', 'Hermanos e invitaciones', 'persona', 'extra')}
    </nav>
    {!!anuncios.datos?.length && <section className="tarjeta extra"><div className="fila entre"><h2>Últimos anuncios</h2><Link to="/anuncios" className="boton sutil">Ver todos</Link></div>
      <ul className="lista">{anuncios.datos.slice(0, 3).map((x) => <li key={x.id}><Link className="crece" to="/anuncios">{x.titulo}</Link><span className="chico suave">{new Date(x.creado_en).toLocaleDateString('es-AR')}</span></li>)}</ul></section>}
    {ampliado && mapa && <Dialogo t="Mapa de territorios" clase="grande" cerrar={() => setAmpliado(false)}><div style={{ overflow: 'auto' }}><img src={mapa} alt="Mapa de los territorios" style={{ minWidth: 'min(1100px, 220%)' }} /></div><a className="boton" href={mapa} target="_blank" rel="noreferrer">Abrir en otra pestaña</a></Dialogo>}
  </>;
}
