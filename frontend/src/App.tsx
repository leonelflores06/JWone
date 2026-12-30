import { Component, type ReactNode, useEffect, useRef, useState } from 'react';
import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation } from 'react-router';
import { pedir, useDatos } from './api.ts';
import { Ajustes, Auditoria, Avisos, Configuracion, Metricas } from './paginas/Ajustes.tsx';
import { Anuncios } from './paginas/Anuncios.tsx';
import { Asignaciones } from './paginas/Asignaciones.tsx';
import { Confirmar, CorreosPrueba, Crear, Entrar, NuevaClave, Olvide, Registro, SinCongregacion, Unirse } from './paginas/Entrada.tsx';
import { Congregaciones } from './paginas/Congregaciones.tsx';
import { Grupos, Hermanos } from './paginas/Hermanos.tsx';
import { Importar } from './paginas/Importar.tsx';
import { Informes } from './paginas/Informes.tsx';
import { Inicio } from './paginas/Inicio.tsx';
import { Privacidad } from './paginas/Privacidad.tsx';
import { Salidas } from './paginas/Salidas.tsx';
import { Territorios } from './paginas/Territorios.tsx';
import { useLiquido } from './liquido.ts';
import { invitacionPendiente, useSesion } from './sesion.tsx';
import { BotonTema } from './tema.tsx';
import { Boton, Icono, Logo, useIndicador } from './ui.tsx';

const MENU: [string, string, string, string?][] = [
  ['/', 'Inicio', 'inicio'], ['/asignaciones', 'Asignaciones', 'programa'], ['/informes', 'Informes', 'informe'], ['/territorios', 'Territorios', 'mapa'],
  ['/salidas', 'Salidas de predicación', 'salida'], ['/grupos', 'Grupos de predicación', 'grupo'], ['/anuncios', 'Cartas y anuncios', 'anuncio'],
];
const GESTION: [string, string, string, string][] = [
  ['/hermanos', 'Hermanos e invitaciones', 'persona', 'miembros.gestionar'], ['/importar', 'Cargar Excel', 'excel', 'asignaciones.importar'],
  ['/configuracion', 'Días, puestos y grupos', 'congregacion', 'reuniones.gestionar'], ['/metricas', 'Métricas', 'grafico', 'metricas.ver'], ['/auditoria', 'Historial de cambios', 'historial', 'auditoria.ver'],
];

const PRINCIPALES = [['/', 'Inicio', 'inicio'], ['/asignaciones', 'Asignaciones', 'programa'], ['/informes', 'Informes', 'informe'], ['/territorios', 'Territorios', 'mapa'], ['/salidas', 'Salidas', 'salida']] as const;

/** Si una pantalla falla, el menú sigue funcionando. */
class Contencion extends Component<{ children: ReactNode }, { fallo: boolean }> {
  override state = { fallo: false };
  static getDerivedStateFromError() { return { fallo: true }; }
  override render() {
    return this.state.fallo ? <section className="tarjeta"><h2>Algo falló en esta pantalla</h2><p>Probá de nuevo. Si sigue igual, avisale al administrador.</p><button type="button" className="boton fuerte" onClick={() => location.reload()}>Reintentar</button></section> : this.props.children;
  }
}

function Marco() {
  const { usuario, cong, congregaciones, puede, elegir, refrescar } = useSesion();
  const menu = useRef<HTMLDialogElement>(null);
  const lugar = useLocation();
  const avisos = useDatos<any[]>('/yo/avisos');
  const [sinLeer, setSinLeer] = useState(0);
  useEffect(() => { menu.current?.close(); window.scrollTo(0, 0); avisos.recargar(); }, [lugar.pathname]);
  useEffect(() => { setSinLeer(avisos.datos?.filter((a) => !a.leida_en).length ?? 0); }, [avisos.datos]);
  const enlace = ([a, t, i]: readonly [string, string, string, ...any[]]) => <NavLink key={a} to={a} end={a === '/'} className={({ isActive }) => (isActive ? 'activo' : '')}><Icono n={i} />{t}</NavLink>;
  const arriba = useIndicador<HTMLElement>('.activo', lugar.pathname), abajo = useIndicador<HTMLElement>('.activo', lugar.pathname);
  const barra = useRef<HTMLDivElement>(null);
  useLiquido(barra); useLiquido(abajo);
  const principales = (conIcono: boolean) => PRINCIPALES.map(([a, t, i]) => <NavLink key={a} to={a} end={a === '/'} className={({ isActive }) => (isActive ? 'activo' : '')}>{conIcono ? <><Icono n={i} /><span>{t}</span></> : t}</NavLink>);
  const gestion = GESTION.filter((g) => puede(g[3]));
  return <>
    <div ref={barra} className="barra vidrio">
      <Boton tipo="redondo" icono="menu" aria-label="Abrir el menú" onClick={() => menu.current?.showModal()} />
      <Logo chico />
      <Link to="/" className="marca">{cong!.nombre}</Link>
      <nav ref={arriba} className="enlaces deslizante" aria-label="Secciones">{principales(false)}</nav>
      <BotonTema />
      <Link to="/avisos" className="boton redondo" aria-label={sinLeer ? `Avisos: ${sinLeer} sin leer` : 'Avisos'}><Icono n="campana" />{sinLeer > 0 && <span className="punto">{sinLeer}</span>}</Link>
    </div>
    <dialog ref={menu} className="menu vidrio" aria-label="Menú" onClick={(e) => { if (e.target === menu.current) menu.current.close(); }}>
      <div className="fila entre"><strong>{cong!.nombre}</strong><Boton tipo="redondo" icono="cerrar" aria-label="Cerrar el menú" onClick={() => menu.current?.close()} /></div>
      {congregaciones.length > 1 && <select aria-label="Cambiar de congregación" value={cong!.id} onChange={(e) => elegir(Number(e.target.value))}>{congregaciones.map((c) => <option key={c.id} value={c.id}>{c.nombre}{c.activa ? '' : ' (desactivada)'}</option>)}</select>}
      <nav>{usuario.adminGeneral && enlace(['/congregaciones', 'Todas las congregaciones', 'congregacion'])}{MENU.map(enlace)}{gestion.length > 0 && <h2>Gestión</h2>}{gestion.map(enlace)}<h2>Mi cuenta</h2>{enlace(['/ajustes', 'Ajustes', 'ajustes'])}</nav>
      <Boton tipo="ancho" icono="puerta" style={{ marginTop: '1rem' }} onClick={() => pedir('POST', '/salir').finally(refrescar)}>Cerrar sesión</Boton>
    </dialog>
    <main className="pagina" key={cong!.id}>{!cong!.activa && <p className="aviso ojo" style={{ marginTop: '1rem' }}>Esta congregación está desactivada: sus hermanos no pueden entrar.</p>}<Contencion key={lugar.pathname}><Outlet /></Contencion></main>
    <nav ref={abajo} className="muelle vidrio deslizante" aria-label="Secciones">{principales(true)}</nav>
    <footer className="pie"><Logo /><p>{cong!.nombre}{cong!.ciudad ? `, ${cong!.ciudad}` : ''}<br /><Link to="/privacidad">Privacidad</Link></p></footer>
  </>;
}

export function App() {
  const { usuario, cong, publico, puede } = useSesion();
  const siPuede = (p: string, e: React.ReactNode) => (puede(p) ? e : <Navigate to="/" replace />);
  return <Routes>
    <Route path="/confirmar" element={<Confirmar />} />
    <Route path="/privacidad" element={<Privacidad />} />
    <Route path="/nueva-clave" element={<NuevaClave />} />
    <Route path="/unirse/:codigo?" element={<Unirse />} />
    {publico.correosPrueba && <Route path="/correos-prueba" element={<CorreosPrueba />} />}
    {!usuario ? <>
      <Route path="/registro" element={<Registro />} /><Route path="/olvide" element={<Olvide />} /><Route path="*" element={<Entrar />} />
    </> : <>
      <Route path="/crear" element={<Crear />} />
      {usuario.adminGeneral && <Route path="/congregaciones" element={<Congregaciones />} />}
      {!cong ? <Route path="*" element={invitacionPendiente() ? <Navigate to={`/unirse/${invitacionPendiente()}`} replace /> : usuario.adminGeneral ? <Navigate to="/congregaciones" replace /> : <SinCongregacion />} /> : <Route element={<Marco />}>
        <Route path="/" element={<Inicio />} /><Route path="/asignaciones" element={<Asignaciones />} /><Route path="/informes" element={<Informes />} />
        <Route path="/territorios" element={<Territorios />} /><Route path="/salidas" element={<Salidas />} /><Route path="/grupos" element={<Grupos />} />
        <Route path="/anuncios" element={<Anuncios />} /><Route path="/avisos" element={<Avisos />} /><Route path="/ajustes" element={<Ajustes />} />
        <Route path="/hermanos" element={siPuede('miembros.gestionar', <Hermanos />)} /><Route path="/importar" element={siPuede('asignaciones.importar', <Importar />)} />
        <Route path="/configuracion" element={siPuede('reuniones.gestionar', <Configuracion />)} /><Route path="/metricas" element={siPuede('metricas.ver', <Metricas />)} />
        <Route path="/auditoria" element={siPuede('auditoria.ver', <Auditoria />)} /><Route path="*" element={<Navigate to="/" replace />} />
      </Route>}
    </>}
  </Routes>;
}
