import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { DIAS, momento, pedir, useAccion, useDatos } from '../api.ts';
import { guardar } from '../guardado.ts';
import { invitacionPendiente, useSesion } from '../sesion.tsx';
import { BotonTema } from '../tema.tsx';
import { Boton, Campo, Icono, Logo, Resultado, Tilde } from '../ui.tsx';

function Puerta({ t, children, pie }: { t: string; children: ReactNode; pie?: ReactNode }) {
  const { publico } = useSesion();
  return <main className="puerta">
    <BotonTema />
    <Logo />
    <div className="caja vidrio"><h1>{t}</h1>{children}</div>
    {pie}
    <Link to="/privacidad" className="boton sutil">Privacidad</Link>
    {publico.sinCorreo && <p className="aviso ojo chico">Todavía no se envían correos, así que las cuentas nuevas no se pueden confirmar. Falta configurarlo en el servidor.</p>}
    {publico.correosPrueba && <p className="aviso ojo chico">Modo de prueba: los correos no se envían. <Link to="/correos-prueba" className="boton sutil">Ver los correos</Link></p>}
  </main>;
}
const enviar = (f: () => void) => (e: FormEvent) => { e.preventDefault(); f(); };

function BotonGoogle({ hacer }: { hacer: (credencial: string) => void }) {
  const { publico } = useSesion();
  const ref = useRef<HTMLDivElement>(null);
  const accion = useRef(hacer); accion.current = hacer;
  useEffect(() => {
    if (!publico.googleClientId) return;
    const listo = () => {
      const g = (window as any).google.accounts.id;
      g.initialize({ client_id: publico.googleClientId, callback: (r: any) => accion.current(r.credential) });
      if (ref.current) g.renderButton(ref.current, { theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', locale: 'es', width: Math.min(400, ref.current.clientWidth) });
    };
    if ((window as any).google?.accounts) return listo();
    const s = Object.assign(document.createElement('script'), { src: 'https://accounts.google.com/gsi/client', async: true, onload: listo });
    document.head.append(s);
  }, [publico.googleClientId]);
  return publico.googleClientId ? <><div ref={ref} style={{ minHeight: 44, display: 'grid', justifyContent: 'center' }} /><div className="separador">o con tu correo</div></> : null;
}

export function Entrar() {
  const { refrescar } = useSesion();
  const [d, setD] = useState({ correo: '', clave: '' });
  const a = useAccion();
  return <Puerta t="Entrar">
    {invitacionPendiente() && <p className="aviso">Entrá o creá tu cuenta para usar tu invitación.</p>}
    <BotonGoogle hacer={(credencial) => a.hacer(() => pedir('POST', '/google', { credencial }).then(refrescar))} />
    <form onSubmit={enviar(() => a.hacer(() => pedir('POST', '/entrar', d).then(refrescar)))}>
      <Campo t="Correo"><input type="email" autoComplete="username" required value={d.correo} onChange={(e) => setD({ ...d, correo: e.target.value })} /></Campo>
      <Campo t="Clave"><input type="password" autoComplete="current-password" required value={d.clave} onChange={(e) => setD({ ...d, clave: e.target.value })} /></Campo>
      <Resultado a={a} />
      <Boton type="submit" tipo="fuerte ancho" disabled={a.ocupado}>Entrar</Boton>
    </form>
    <div className="fila entre"><Link to="/olvide" className="boton sutil">Olvidé mi clave</Link><Link to="/registro" className="boton sutil">Crear cuenta</Link></div>
  </Puerta>;
}

export function Registro() {
  const { refrescar } = useSesion();
  const [d, setD] = useState({ nombre: '', apellido: '', correo: '', clave: '' });
  const a = useAccion();
  const c = (k: keyof typeof d) => ({ value: d[k], required: true, onChange: (e: any) => setD({ ...d, [k]: e.target.value }) });
  if (a.mensaje) return <Puerta t="Revisá tu correo"><p>Te mandamos un enlace a <strong>{d.correo}</strong>. Tocalo para confirmar tu cuenta y entrar.</p><p className="suave">Si no llega en unos minutos, mirá en correo no deseado.</p><Link to="/entrar" className="boton sutil">Volver a entrar</Link></Puerta>;
  return <Puerta t="Crear cuenta">
    <BotonGoogle hacer={(credencial) => a.hacer(() => pedir('POST', '/google', { credencial }).then(refrescar))} />
    <form onSubmit={enviar(() => a.hacer(() => pedir('POST', '/registro', d)))}>
      <div className="columnas"><Campo t="Nombre"><input autoComplete="given-name" maxLength={80} {...c('nombre')} /></Campo><Campo t="Apellido"><input autoComplete="family-name" maxLength={80} {...c('apellido')} /></Campo></div>
      <Campo t="Correo"><input type="email" autoComplete="username" {...c('correo')} /></Campo>
      <Campo t="Clave" ayuda="Al menos 8 caracteres. Una frase corta es fácil de recordar."><input type="password" autoComplete="new-password" minLength={8} {...c('clave')} /></Campo>
      <Resultado a={a} />
      <Boton type="submit" tipo="fuerte ancho" disabled={a.ocupado}>Crear cuenta</Boton>
    </form>
    <p>¿Ya tenés cuenta? <Link to="/entrar" className="boton sutil">Entrar</Link></p>
  </Puerta>;
}

export function Olvide() {
  const [correo, setCorreo] = useState('');
  const a = useAccion();
  return <Puerta t="Recuperar mi clave"><form onSubmit={enviar(() => a.hacer(() => pedir('POST', '/olvide', { correo })))}>
    <Campo t="Correo de tu cuenta"><input type="email" autoComplete="username" required value={correo} onChange={(e) => setCorreo(e.target.value)} /></Campo>
    <Resultado a={a} /><Boton type="submit" tipo="fuerte ancho" disabled={a.ocupado}>Mandarme el enlace</Boton></form><Link to="/entrar" className="boton sutil">Volver</Link></Puerta>;
}

/** El token viaja después de # para que no quede en registros de servidores. */
const tomarToken = () => { const t = location.hash.slice(1); history.replaceState(null, '', location.pathname); return t; };

export function NuevaClave() {
  const [token] = useState(tomarToken);
  const [clave, setClave] = useState('');
  const a = useAccion();
  return <Puerta t="Elegir clave nueva">{a.mensaje ? <Resultado a={a} /> : <form onSubmit={enviar(() => a.hacer(() => pedir('POST', '/nueva-clave', { token, clave })))}>
    <Campo t="Clave nueva" ayuda="Al menos 8 caracteres."><input type="password" autoComplete="new-password" minLength={8} required value={clave} onChange={(e) => setClave(e.target.value)} /></Campo>
    <Resultado a={a} /><Boton type="submit" tipo="fuerte ancho" disabled={a.ocupado}>Guardar</Boton></form>}<Link to="/entrar" className="boton sutil">Ir a entrar</Link></Puerta>;
}

export function Confirmar() {
  const [token] = useState(tomarToken);
  const [clave, setClave] = useState('');
  const { refrescar } = useSesion();
  const ir = useNavigate();
  const a = useAccion();
  return <Puerta t="Confirmar mi cuenta">{token ? <form onSubmit={enviar(async () => { if (await a.hacer(() => pedir('POST', '/confirmar', { token, clave }).then(refrescar), { texto: 'Cuenta confirmada' })) ir('/'); })}>
    <Campo t="Tu clave" ayuda="La que elegiste al crear la cuenta."><input type="password" autoComplete="current-password" required value={clave} onChange={(e) => setClave(e.target.value)} /></Campo>
    <Resultado a={a} /><Boton type="submit" tipo="fuerte ancho" disabled={a.ocupado}>Confirmar y entrar</Boton></form> : <p>Abrí esta página desde el enlace del correo.</p>}
    <div className="fila entre"><Link to="/olvide" className="boton sutil">Olvidé mi clave</Link><Link to="/entrar" className="boton sutil">Ir a entrar</Link></div></Puerta>;
}

export function SinCongregacion() {
  const { usuario, refrescar } = useSesion();
  return <Puerta t={`Hola, ${usuario.nombre}`} pie={<Boton onClick={() => pedir('POST', '/salir').finally(refrescar)}>Cerrar sesión</Boton>}>
    <p>Para empezar, unite a tu congregación.</p>
    <div className="eleccion">
      <Link to="/unirse"><span className="ficha"><Icono n="grupo" /></span><span><strong>Unirme a una congregación</strong><br /><span className="suave">Con el código o el enlace que te pasaron</span></span></Link>
      <Link to="/crear"><span className="ficha"><Icono n="congregacion" /></span><span><strong>Crear una congregación</strong><br /><span className="suave">Si la tuya todavía no usa la app</span></span></Link>
    </div>
  </Puerta>;
}

export function Unirse() {
  const { codigo: inicial = '' } = useParams();
  const { usuario, refrescar, elegir } = useSesion();
  const [codigo, setCodigo] = useState(inicial);
  const [datos, setDatos] = useState<any>(null);
  const a = useAccion();
  const ir = useNavigate();
  const buscar = (c: string) => a.hacer(async () => { setDatos(await pedir('GET', `/invitaciones/${encodeURIComponent(c || ' ')}`)); });
  useEffect(() => {
    if (inicial && !usuario) { guardar('invitacion', inicial); ir('/', { replace: true }); return; }
    guardar('invitacion', null);
    if (inicial && usuario) buscar(inicial);
  }, []);
  if (!usuario) return <Entrar />;
  return <Puerta t="Unirme a una congregación">
    {datos ? <>
      <p>Vas a unirte a:</p><h2>{datos.nombre}{datos.ciudad ? `, ${datos.ciudad}` : ''}</h2><Resultado a={a} />
      <Boton tipo="fuerte ancho" disabled={a.ocupado} onClick={async () => { if (await a.hacer(async () => { const r = await pedir('POST', '/unirse', { codigo }); await refrescar(); elegir(r.id); }, { texto: '¡Listo, te uniste!', detalle: datos?.nombre })) ir('/'); }}>Unirme</Boton>
      <Boton onClick={() => setDatos(null)}>No es esta</Boton>
    </> : <form onSubmit={enviar(() => buscar(codigo))}>
      <Campo t="Código de invitación" ayuda="Son 10 letras y números. Te lo pasa un anciano."><input className="codigo" autoCapitalize="characters" autoComplete="off" required maxLength={14} value={codigo} onChange={(e) => setCodigo(e.target.value.toUpperCase())} /></Campo>
      <Resultado a={a} /><Boton type="submit" tipo="fuerte ancho" disabled={a.ocupado}>Buscar</Boton></form>}
    <Link to="/" className="boton sutil">Volver</Link>
  </Puerta>;
}

export function Crear() {
  const { usuario, refrescar, elegir } = useSesion();
  const [d, setD] = useState({ unirme: !usuario.adminGeneral, nombre: '', ciudad: '', entre_semana: { dia_semana: 2, hora: '19:30' }, fin_de_semana: { dia_semana: 6, hora: '18:00' } });
  const a = useAccion();
  const ir = useNavigate();
  const dia = (k: 'entre_semana' | 'fin_de_semana', t: string, dias: number[]) => <div className="columnas">
    <Campo t={t}><select value={d[k].dia_semana} onChange={(e) => setD({ ...d, [k]: { ...d[k], dia_semana: Number(e.target.value) } })}>{dias.map((n) => <option key={n} value={n}>{DIAS[n]}</option>)}</select></Campo>
    <Campo t="Hora"><input type="time" required value={d[k].hora} onChange={(e) => setD({ ...d, [k]: { ...d[k], hora: e.target.value } })} /></Campo></div>;
  return <Puerta t="Crear una congregación">
    <form onSubmit={enviar(async () => { if (await a.hacer(async () => { const r = await pedir('POST', '/congregaciones', { ...d, zona_horaria: Intl.DateTimeFormat().resolvedOptions().timeZone }); await refrescar(); elegir(r.id); }, { texto: 'Congregación creada' })) ir('/'); })}>
      <Campo t="Nombre"><input required maxLength={120} value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} /></Campo>
      <Campo t="Ciudad"><input maxLength={120} value={d.ciudad} onChange={(e) => setD({ ...d, ciudad: e.target.value })} /></Campo>
      {dia('entre_semana', 'Reunión de entre semana', [1, 2, 3, 4, 5])}{dia('fin_de_semana', 'Reunión de fin de semana', [6, 7])}
      {usuario.adminGeneral && <Tilde v={d.unirme} cambiar={(unirme) => setD({ ...d, unirme })}>Es mi congregación<br /><span className="suave">Te suma a la lista de hermanos</span></Tilde>}
      <p className="suave chico">{usuario.adminGeneral ? 'Después entrá en Hermanos e invitaciones para sumar a su administrador.' : 'Vas a quedar como administrador.'} Todo esto se puede cambiar después.</p>
      <Resultado a={a} /><Boton type="submit" tipo="fuerte ancho" disabled={a.ocupado}>Crear</Boton>
    </form><Link to="/" className="boton sutil">Volver</Link></Puerta>;
}

export function CorreosPrueba() {
  const d = useDatos<any[]>('/correos-prueba');
  return <main className="pagina" style={{ paddingTop: '1.5rem' }}><section className="tarjeta"><div className="fila entre"><h1>Correos de prueba</h1><Boton onClick={d.recargar}>Actualizar</Boton></div>
    <p className="suave">Como no hay un servidor de correo configurado, los mensajes quedan acá. Tardan unos segundos.</p>
    <ul className="lista">{d.datos?.map((m, i) => <li key={i}><div className="crece"><strong>{m.asunto}</strong><div className="chico suave">Para {m.para}, {momento(m.fecha)}</div><p className="chico" style={{ whiteSpace: 'pre-line' }}>{m.texto.replace(m.enlace, '')}</p></div><a className="boton" href={m.enlace}>Abrir enlace</a></li>)}</ul>
    {d.datos?.length === 0 && <p>Todavía no hay correos.</p>}<Link to="/" className="boton sutil">Volver</Link></section></main>;
}
