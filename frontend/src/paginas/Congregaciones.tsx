import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { pedir, useAccion, useDatos } from '../api.ts';
import { useSesion } from '../sesion.tsx';
import { BotonTema } from '../tema.tsx';
import { Boton, Campo, Estado, Icono, Resultado, Titulo } from '../ui.tsx';

/** Todas las congregaciones. Solo la ve el administrador general. */
export function Congregaciones() {
  const { cong, elegir, refrescar } = useSesion();
  const d = useDatos<any[]>('/admin/congregaciones');
  const [buscar, setBuscar] = useState('');
  const a = useAccion();
  const ir = useNavigate();
  const limpio = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const lista = d.datos?.filter((c) => limpio(`${c.nombre} ${c.ciudad ?? ''}`).includes(limpio(buscar))) ?? [];
  const entrar = (id: number) => a.hacer(async () => { await refrescar(); elegir(id); ir('/'); });
  const activar = (c: any) => (c.activa ? confirm(`¿Desactivar ${c.nombre}? Sus hermanos no van a poder entrar. No se borra nada y podés volver a activarla.`) : true)
    && a.hacer(() => pedir('PUT', `/admin/congregaciones/${c.id}/activa`, { activa: !c.activa }).then(refrescar), c.activa ? `Desactivaste ${c.nombre}` : `Activaste ${c.nombre}`).then(d.recargar);
  return <>
    <div className="barra vidrio">
      {cong ? <Link to="/" className="boton redondo" aria-label={`Volver a ${cong.nombre}`}><Icono n="izquierda" /></Link> : <span />}
      <span className="marca" style={{ flex: 1 }}>Administración general</span><BotonTema />
      <Boton tipo="redondo" icono="puerta" aria-label="Cerrar sesión" onClick={() => pedir('POST', '/salir').finally(refrescar)} />
    </div>
    <main className="pagina"><Titulo t="Congregaciones" sub="Podés entrar y administrar cualquiera"><Link to="/crear" className="boton fuerte"><Icono n="mas" />Crear</Link></Titulo>
      <Resultado a={a} />
      <section className="tarjeta"><Estado d={d} vacio="Todavía no hay congregaciones. Creá la primera.">
        {(d.datos?.length ?? 0) > 5 && <Campo t="Buscar"><input type="search" value={buscar} onChange={(e) => setBuscar(e.target.value)} /></Campo>}
        <ul className="lista">{lista.map((c) => <li key={c.id} style={{ flexWrap: 'wrap' }}>
          <div className="crece" style={{ minWidth: '14rem' }}><strong>{c.nombre}</strong> {!c.activa && <span className="etiqueta">Desactivada</span>}
            <div className="chico suave">{[c.ciudad, `${c.hermanos} ${c.hermanos === 1 ? 'hermano' : 'hermanos'}`, `${c.cuentas} con cuenta`].filter(Boolean).join(', ')}</div>
            <div className="chico suave">{c.administradores ? `Administra: ${c.administradores}` : 'Sin administrador propio'}</div></div>
          <Boton tipo="fuerte" disabled={a.ocupado} aria-label={`Entrar a ${c.nombre}`} onClick={() => entrar(c.id)}>Entrar</Boton>
          <Boton tipo={c.activa ? 'peligro' : ''} disabled={a.ocupado} aria-label={`${c.activa ? 'Desactivar' : 'Activar'} ${c.nombre}`} onClick={() => activar(c)}>{c.activa ? 'Desactivar' : 'Activar'}</Boton></li>)}</ul>
        {!!d.datos?.length && !lista.length && <p className="suave">Ninguna coincide con la búsqueda.</p>}
      </Estado></section></main></>;
}
