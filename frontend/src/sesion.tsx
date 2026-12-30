import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { pedir } from './api.ts';
import { Logo } from './ui.tsx';
import { guardar, leer } from './guardado.ts';

export interface Congregacion { id: number; nombre: string; ciudad: string | null; activa: number; mapa_archivo_id: number | null; rol: string; rolNombre: string; miembroId: number | null; personaId: number | null; hoy: string; permisos: string[] }
interface Yo { usuario: any | null; congregaciones: Congregacion[] }
interface Sesion extends Yo { publico: { googleClientId: string | null; correosPrueba: boolean; sinCorreo: boolean; maximoMaterialMb: number }; cong: Congregacion | null; ruta: string; puede: (p: string) => boolean; refrescar: () => Promise<void>; elegir: (id: number) => void }

const Contexto = createContext<Sesion>(null as any);
export const useSesion = () => useContext(Contexto);
export const invitacionPendiente = () => leer('invitacion');

export function ProveedorSesion({ children }: { children: ReactNode }) {
  const [yo, setYo] = useState<Yo | null>(null);
  const [publico, setPublico] = useState<Sesion['publico'] | null>(null);
  const [elegida, setElegida] = useState(Number(leer('congregacion')));
  const [error, setError] = useState('');
  const refrescar = useCallback(async () => { setYo(await pedir<Yo>('GET', '/yo').then((r) => ({ usuario: r.usuario, congregaciones: r.congregaciones ?? [] }))); }, []);
  const arrancar = useCallback(() => { setError(''); Promise.all([refrescar(), pedir('GET', '/publico').then(setPublico)]).catch((e) => setError(e.message)); }, [refrescar]);
  useEffect(() => {
    arrancar();
    const salir = () => setYo({ usuario: null, congregaciones: [] });
    window.addEventListener('sin-sesion', salir);
    return () => window.removeEventListener('sin-sesion', salir);
  }, [arrancar]);
  useEffect(() => {
    const h = document.documentElement;
    h.dataset.modo = yo?.usuario?.modo_simple ? 'simple' : 'normal';
    h.dataset.texto = yo?.usuario?.tamano_texto ?? 'normal';
  }, [yo]);
  if (error) return <div className="puerta"><div className="caja vidrio"><h1>No pudimos conectar</h1><p>{error}</p><button className="boton fuerte" onClick={arrancar}>Reintentar</button></div></div>;
  if (!yo || !publico) return <div className="puerta" role="status"><Logo nombre="Cargando" /></div>;
  // El administrador general elige en cuál entrar; los demás van directo a la suya.
  const cong = yo.congregaciones.find((c) => c.id === elegida) ?? (yo.usuario?.adminGeneral ? null : yo.congregaciones[0]) ?? null;
  return <Contexto.Provider value={{ ...yo, publico, cong, ruta: `/c/${cong?.id}`, puede: (p) => !!cong?.permisos.includes(p), refrescar, elegir: (id) => { guardar('congregacion', String(id)); setElegida(id); } }}>{children}</Contexto.Provider>;
}
