import { useState } from 'react';
import { pedir, useAccion, useDatos } from '../api.ts';
import { useSesion } from '../sesion.tsx';
import { Boton, Campo, Dialogo, Estado, Resultado, Titulo } from '../ui.tsx';

export function Anuncios() {
  const { ruta, puede } = useSesion();
  const d = useDatos<any[]>(`${ruta}/anuncios`);
  const [nuevo, setNuevo] = useState(false);
  const a = useAccion();
  const edita = puede('anuncios.gestionar');
  return <><Titulo t="Cartas y anuncios">{edita && <Boton tipo="blanco" icono="mas" onClick={() => setNuevo(true)}>Publicar</Boton>}</Titulo><Resultado a={a} />
    {(d.datos === undefined || d.datos.length === 0) && <section className="tarjeta"><Estado d={d} vacio="Todavía no hay cartas ni anuncios." /></section>}
    {d.datos?.map((x) => { const url = `/api${ruta}/archivos/${x.archivo_id}`; return <article key={x.id} className="tarjeta"><div className="fila entre"><div><span className="etiqueta">{x.tipo === 'carta' ? 'Carta' : 'Anuncio'}</span> <span className="chico suave">{new Date(x.creado_en).toLocaleDateString('es-AR', { dateStyle: 'long' })}</span><h2>{x.titulo}</h2></div>
      {edita && <Boton tipo="redondo" icono="cerrar" aria-label={`Quitar ${x.titulo}`} onClick={() => confirm(`¿Quitar "${x.titulo}"?`) && a.hacer(() => pedir('DELETE', `${ruta}/anuncios/${x.id}`).then(d.recargar), 'Quitado')} />}</div>
      {x.cuerpo && <p style={{ whiteSpace: 'pre-line', maxWidth: '65ch' }}>{x.cuerpo}</p>}
      {x.archivo_id && (x.mime.startsWith('image/') ? <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={x.titulo} loading="lazy" style={{ borderRadius: 'var(--radio-chico)' }} /></a> : <a className="boton" href={url} target="_blank" rel="noreferrer">Abrir {x.archivo}</a>)}</article>; })}
    {nuevo && <Dialogo t="Publicar" cerrar={() => setNuevo(false)}><form onSubmit={async (e) => { e.preventDefault(); const f = new FormData(e.currentTarget); if (!(f.get('archivo') as File)?.size) f.delete('archivo'); if (await a.hacer(() => pedir('POST', `${ruta}/anuncios`, f), { texto: 'Publicado', detalle: 'Ya lo puede ver la congregación.' })) { setNuevo(false); d.recargar(); } }}>
      <Campo t="Tipo"><select name="tipo"><option value="anuncio">Anuncio</option><option value="carta">Carta</option></select></Campo><Campo t="Título"><input name="titulo" required maxLength={160} /></Campo><Campo t="Texto"><textarea name="cuerpo" maxLength={10000} /></Campo>
      <Campo t="Archivo" ayuda="Imagen o PDF, hasta 25 MB."><input type="file" name="archivo" accept="image/jpeg,image/png,image/webp,application/pdf" /></Campo><Campo t="Mostrar hasta (opcional)"><input type="date" name="visible_hasta" /></Campo>
      <Resultado a={a} /><Boton type="submit" tipo="fuerte ancho" disabled={a.ocupado}>Publicar</Boton></form></Dialogo>}</>;
}
