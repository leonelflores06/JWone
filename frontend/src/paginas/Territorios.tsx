import { useState } from 'react';
import { momento, pedir, useAccion, useDatos } from '../api.ts';
import { useSesion } from '../sesion.tsx';
import { Boton, Campo, Dialogo, Estado, Opciones, Resultado, Titulo } from '../ui.tsx';

const TIPOS = { corregir: 'Corregir una dirección', agregar: 'Agregar una dirección', quitar: 'Quitar una dirección', otro: 'Otra cosa' };
type EstadoCambio = 'pendiente' | 'completado' | 'descartado';

export function Territorios() {
  const { ruta, puede } = useSesion();
  const gestiona = puede('territorios.gestionar');
  const t = useDatos<any[]>(`${ruta}/territorios`);
  const [estado, setEstado] = useState<EstadoCambio>('pendiente');
  const cambios = useDatos<any[]>(`${ruta}/territorio-cambios?estado=${estado}`);
  const [editar, setEditar] = useState<any>(null);
  const a = useAccion(), envio = useAccion();
  const [d, setD] = useState({ territorio_id: '', tipo: 'corregir', direccion: '', detalle: '' });
  const resolver = (id: number, e: EstadoCambio) => a.hacer(() => pedir('PUT', `${ruta}/territorio-cambios/${id}`, { estado: e }).then(() => { cambios.recargar(); t.recargar(); }), 'Listo');
  const zonas = Object.groupBy(t.datos ?? [], (x) => x.zona ?? 'Sin zona');
  return <><Titulo t="Territorios">{gestiona && <Boton tipo="blanco extra" icono="mas" onClick={() => setEditar({ nuevo: true })}>Cargar territorios</Boton>}</Titulo>
    <div className="dos">
      <section className="tarjeta"><h2>Avisar un cambio</h2><Estado d={t} vacio={gestiona ? 'Primero cargá los números de territorio.' : 'Todavía no hay territorios cargados.'}>
        <form onSubmit={async (e) => { e.preventDefault(); if (await envio.hacer(() => pedir('POST', `${ruta}/territorio-cambios`, { ...d, territorio_id: Number(d.territorio_id) }), { texto: 'Enviado', detalle: '¡Gracias por avisar!' })) { setD({ ...d, direccion: '', detalle: '' }); cambios.recargar(); t.recargar(); } }}>
          <Campo t="Territorio"><select required value={d.territorio_id} onChange={(e) => setD({ ...d, territorio_id: e.target.value })}><option value="">Elegí el número</option>{t.datos?.map((x) => <option key={x.id} value={x.id}>{x.numero}{x.nombre ? `, ${x.nombre}` : ''}{x.zona ? ` (${x.zona})` : ''}</option>)}</select></Campo>
          <Campo t="Qué hay que hacer"><select value={d.tipo} onChange={(e) => setD({ ...d, tipo: e.target.value })}>{Object.entries(TIPOS).map(([k, x]) => <option key={k} value={k}>{x}</option>)}</select></Campo>
          <Campo t="Dirección"><input required maxLength={200} placeholder="Calle y número" value={d.direccion} onChange={(e) => setD({ ...d, direccion: e.target.value })} /></Campo>
          <Campo t="Detalle (opcional)"><textarea maxLength={500} value={d.detalle} onChange={(e) => setD({ ...d, detalle: e.target.value })} /></Campo>
          <Resultado a={envio} /><Boton type="submit" tipo="fuerte ancho" disabled={envio.ocupado}>Enviar</Boton></form></Estado></section>
      <section className="tarjeta"><h2>{gestiona ? 'Cambios informados' : 'Lo que avisé'}</h2>
        <Opciones nombre="Estado" valor={estado} cambiar={setEstado} opciones={[['pendiente', 'Pendientes'], ['completado', 'Hechos'], ['descartado', 'Descartados']]} />
        <Resultado a={a} /><Estado d={cambios} vacio="No hay nada acá."><ul className="lista">{cambios.datos?.map((x) => <li key={x.id} style={{ flexWrap: 'wrap' }}><div className="crece" style={{ minWidth: '12rem' }}><strong>Territorio {x.numero}: {x.direccion}</strong><br />{TIPOS[x.tipo as keyof typeof TIPOS]}{x.detalle && <p>{x.detalle}</p>}<div className="chico suave">{x.autor}, {momento(x.creado_en)}{x.resuelto_por && `. Resuelto por ${x.resuelto_por}`}</div></div>
          {gestiona && <div className="fila">{estado === 'pendiente' ? <><Boton disabled={a.ocupado} onClick={() => resolver(x.id, 'completado')}>Hecho</Boton><Boton tipo="blanco" disabled={a.ocupado} onClick={() => resolver(x.id, 'descartado')}>Descartar</Boton></> : <Boton tipo="blanco" disabled={a.ocupado} onClick={() => resolver(x.id, 'pendiente')}>Volver a pendiente</Boton>}</div>}</li>)}</ul></Estado></section>
    </div>
    {!!t.datos?.length && <section className="tarjeta extra"><h2>{t.datos.length} territorios</h2>{Object.entries(zonas).map(([z, l]) => <div key={z}><h3>{z}</h3><div className="fila" style={{ gap: '.4rem', marginTop: '.4rem' }}>{l!.map((x) => gestiona
      ? <button key={x.id} className="boton" style={{ minWidth: '3.2rem', padding: '.3rem .6rem' }} title={x.nombre ?? ''} aria-label={`Editar el territorio ${x.numero}`} onClick={() => setEditar(x)}>{x.numero}{x.pendientes > 0 && <span className="etiqueta ojo">{x.pendientes}</span>}</button>
      : <span key={x.id} className="etiqueta">{x.numero}</span>)}</div></div>)}</section>}
    {editar && <Editar x={editar} cerrar={(c) => { setEditar(null); if (c) t.recargar(); }} />}</>;
}

function Editar({ x, cerrar }: { x: any; cerrar: (c: boolean) => void }) {
  const { ruta } = useSesion();
  const a = useAccion();
  const [d, setD] = useState(x.nuevo ? { desde: '1', hasta: '140', zona: '' } : { nombre: x.nombre ?? '', zona: x.zona ?? '' } as any);
  const c = (k: string) => ({ value: d[k], onChange: (e: any) => setD({ ...d, [k]: e.target.value }) });
  const mandar = (m: string, r: string, b: any) => a.hacer(() => pedir(m, `${ruta}/territorios${r}`, b), 'Guardado').then((ok) => ok && cerrar(true));
  return <Dialogo t={x.nuevo ? 'Cargar territorios' : `Territorio ${x.numero}`} cerrar={() => cerrar(false)}><form onSubmit={(e) => { e.preventDefault(); if (x.nuevo) mandar('POST', '', { desde: Number(d.desde), hasta: Number(d.hasta), zona: d.zona }); else mandar('PUT', `/${x.id}`, { ...d, activo: true }); }}>
    {x.nuevo ? <><p className="suave">Se crean todos los números del rango. Hacelo una vez por zona; los que ya existen no se repiten.</p><div className="columnas"><Campo t="Desde el"><input type="number" min={1} required {...c('desde')} /></Campo><Campo t="Hasta el"><input type="number" min={1} required {...c('hasta')} /></Campo></div></> : <Campo t="Nombre o referencia"><input maxLength={120} {...c('nombre')} /></Campo>}
    <Campo t="Zona"><input maxLength={80} {...c('zona')} /></Campo><Resultado a={a} /><Boton type="submit" tipo="fuerte ancho" disabled={a.ocupado}>Guardar</Boton>
    {!x.nuevo && <Boton tipo="peligro" onClick={() => confirm(`¿Quitar el territorio ${x.numero} de la lista?`) && mandar('PUT', `/${x.id}`, { ...d, activo: false })}>Quitar de la lista</Boton>}</form></Dialogo>;
}
