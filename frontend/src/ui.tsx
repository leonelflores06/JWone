import { type ButtonHTMLAttributes, type ReactNode, useEffect, useLayoutEffect, useRef } from 'react';
import { lunesDe, diaMes, mayuscula, mesLargo, sumarDias, sumarMeses } from './api.ts';
import { CAJA, CAJA_JW, JW, ONE } from './logo.ts';
import { useSesion } from './sesion.tsx';

const TRAZOS: Record<string, string> = {
  menu: 'M4 7h16M4 12h16M4 17h16', cerrar: 'M6 6l12 12M18 6L6 18', campana: 'M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 21h4',
  inicio: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', programa: 'M5 5h14v15H5zM5 9h14M9 3v4M15 3v4M8.5 13h7M8.5 16.5h4', informe: 'M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5',
  mapa: 'M9 5L4 7v13l5-2 6 2 5-2V5l-5 2zM9 5v13M15 7v13', salida: 'M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11zM12 12.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z',
  grupo: 'M9 11a3.2 3.2 0 1 0 0-6.4A3.2 3.2 0 0 0 9 11zM3 19c0-3.3 2.7-5 6-5s6 1.7 6 5M16 5a3 3 0 0 1 0 6M17.5 14.2c2.1.5 3.5 2 3.5 4.8',
  anuncio: 'M4 10v4h3l8 4V6l-8 4zM18.5 9.5a4 4 0 0 1 0 5', excel: 'M5 4h14v16H5zM5 9h14M5 14.500h14M10 4v16', ajustes: 'M5 7h8M17 7h2M5 12h2M11 12h8M5 17h6M15 17h4M15 5v4M9 10v4M13 15v4',
  persona: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 20c0-3.6 3-5.5 7-5.5s7 1.900 7 5.500', historial: 'M12 7v5l3 2M4.500 9A8 8 0 1 1 4 13M4 5v4h4', grafico: 'M5 20V11M12 20V5M19 20v-6',
  sonido: 'M12 15a3.500 3.500 0 0 0 3.500-3.500v-5a3.500 3.500 0 0 0-7 0v5A3.500 3.500 0 0 0 12 15zM5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3', tilde: 'M5 12.500l4.500 4.500L19 7.500', compartir: 'M12 15V4M8 8l4-4 4 4M7 11H5v9h14v-9h-2',
  sol: 'M12 16.500a4.500 4.500 0 1 0 0-9 4.500 4.500 0 0 0 0 9zM12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M5.300 18.700l1.400-1.400M17.300 6.700l1.400-1.400', luna: 'M20 14.500A8.500 8.500 0 0 1 9.500 4a8.500 8.500 0 1 0 10.500 10.500z',
  lapiz: 'M5 19l1-4L16.500 4.500l3 3L9 18zM14 7l3 3', mas: 'M12 5v14M5 12h14', izquierda: 'M14 6l-6 6 6 6', derecha: 'M10 6l6 6-6 6', puerta: 'M10 4H5v16h5M9 12h11M16 8l4 4-4 4', bajar: 'M12 4v11M8 11l4 4 4-4M5 14v6h14v-6', archivo: 'M12 15V4M8 8l4-4 4 4M5 14v6h14v-6', congregacion: 'M4 20V10l8-5 8 5v10zM10 20v-5h4v5',
};
export const Icono = ({ n, clase = '' }: { n: string; clase?: string }) => <svg className={`icono ${clase}`} viewBox="0 0 24 24" aria-hidden="true"><path d={TRAZOS[n]} /></svg>;

/** El logo toma los colores del tema: dorado sobre blanco o sobre negro. En chico van solo las dos letras. */
export function Logo({ nombre = 'JWone', chico = false }: { nombre?: string; chico?: boolean }) {
  const [a, b, c, d] = chico ? CAJA_JW : CAJA, lado = (c - a) * (chico ? 1.2 : 1.36), x = (a + c - lado) / 2, y = (b + d - lado) / 2;
  return <svg className="logo" viewBox={`${x} ${y} ${lado} ${lado}`} role="img" aria-label={nombre}><rect x={x} y={y} width={lado} height={lado} /><path pathLength={1} d={chico ? JW : JW + ONE} /></svg>;
}

export function Boton({ tipo = '', icono, children, ...r }: { tipo?: string; icono?: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...r} className={`boton ${tipo}`}>{icono && <Icono n={icono} />}{children}</button>;
}
export const Campo = ({ t, ayuda, children }: { t: string; ayuda?: string; children: ReactNode }) => <label className="campo">{t}{children}{ayuda && <small>{ayuda}</small>}</label>;
export function Resultado({ a }: { a: { error: string; mensaje: string } }) {
  return <div role="status" style={{ display: 'contents' }}>{a.error ? <p className="aviso mal">{a.error}</p> : a.mensaje ? <p className="aviso bien">{a.mensaje}</p> : null}</div>;
}
export function Estado({ d, vacio, children }: { d: { datos?: any; error?: string; recargar: () => void }; vacio?: ReactNode; children?: ReactNode }) {
  if (d.error) return <div className="aviso mal fila entre"><span>{d.error}</span><Boton tipo="blanco" onClick={d.recargar}>Reintentar</Boton></div>;
  if (d.datos === undefined) return <div className="esqueleto" role="status" aria-label="Cargando"><i /><i /><i /></div>;
  if (vacio && Array.isArray(d.datos) && !d.datos.length) return <p className="suave">{vacio}</p>;
  return <>{children}</>;
}
export const Titulo = ({ t, children, sub }: { t: string; sub?: string; children?: ReactNode }) => <header className="titulo-pagina"><div><h1>{t}</h1>{sub && <p>{sub}</p>}</div>{children && <div className="fila">{children}</div>}</header>;

/** Mide la opción elegida para que el fondo se deslice hasta ella (clase deslizante). */
export function useIndicador<T extends HTMLElement>(elegida: string, cambio: unknown) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const c = ref.current;
    if (!c) return;
    const medir = () => {
      const a = c.querySelector<HTMLElement>(elegida);
      c.style.setProperty('--ia', a ? '1' : '0');
      if (a) for (const [k, v] of [['x', a.offsetLeft], ['y', a.offsetTop], ['w', a.offsetWidth], ['h', a.offsetHeight]] as const) c.style.setProperty(`--i${k}`, `${v}px`);
    };
    medir();
    const a = c.querySelector<HTMLElement>(elegida);
    if (a && c.scrollWidth > c.clientWidth) c.scrollTo({ left: a.offsetLeft - (c.clientWidth - a.offsetWidth) / 2, behavior: c.classList.contains('listo') ? 'smooth' : 'instant' });
    const cuadro = requestAnimationFrame(() => c.classList.add('listo'));
    const tamano = new ResizeObserver(medir);
    for (const x of [c, ...c.children]) tamano.observe(x); // las opciones cambian de ancho cuando termina de cargar la letra
    return () => { cancelAnimationFrame(cuadro); tamano.disconnect(); };
  }, [elegida, cambio]);
  return ref;
}

/** Al cambiar de semana, el contenido entra desde el lado hacia el que se avanzó. */
export function Deslizar({ clave, children }: { clave: string; children: ReactNode }) {
  const antes = useRef({ clave, clase: '' });
  if (antes.current.clave !== clave) antes.current = { clave, clase: clave > antes.current.clave ? 'avanza' : 'vuelve' };
  return <div key={clave} className={`semana ${antes.current.clase}`}>{children}</div>;
}

export function Opciones<T extends string>({ valor, cambiar, opciones, nombre }: { valor: T; cambiar: (v: T) => void; opciones: [T, string][]; nombre: string }) {
  const ref = useIndicador<HTMLDivElement>('[aria-pressed=true]', valor);
  return <div ref={ref} className="opciones deslizante" role="group" aria-label={nombre}>{opciones.map(([v, t]) => <button key={v} type="button" aria-pressed={v === valor} onClick={() => cambiar(v)}>{t}</button>)}</div>;
}
export const Tilde = ({ v, cambiar, children }: { v: boolean; cambiar: (v: boolean) => void; children: ReactNode }) => <label className="tilde"><input type="checkbox" checked={v} onChange={(e) => cambiar(e.target.checked)} /><span>{children}</span></label>;

export function Contador({ t, v, cambiar, max }: { t: string; v: number; cambiar: (n: number) => void; max: number }) {
  const poner = (n: number) => cambiar(Math.max(0, Math.min(max, Number.isFinite(n) ? Math.trunc(n) : 0)));
  return <div className="campo"><span id={`c-${t}`}>{t}</span><div className="contador">
    <Boton aria-label={`Restar en ${t}`} onClick={() => poner(v - 1)}>−</Boton>
    <input inputMode="numeric" aria-labelledby={`c-${t}`} value={v} onFocus={(e) => e.target.select()} onChange={(e) => poner(Number(e.target.value.replace(/\D/g, '')))} />
    <Boton aria-label={`Sumar en ${t}`} onClick={() => poner(v + 1)}>+</Boton></div></div>;
}

export function Dialogo({ t, cerrar, children, clase = '' }: { t: string; cerrar: () => void; children: ReactNode; clase?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const d = ref.current!;
    d.showModal();
    // React lo saca de golpe al cerrar: queda una copia un instante para que se vea salir.
    return () => {
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const copia = d.cloneNode(true) as HTMLDialogElement;
      const campos = d.querySelectorAll<HTMLInputElement>('input:not([type=file]), select, textarea');
      copia.querySelectorAll<HTMLInputElement>('input:not([type=file]), select, textarea').forEach((x, i) => { x.value = campos[i]!.value; });
      copia.classList.add('saliendo');
      copia.inert = true;
      document.body.append(copia);
      setTimeout(() => copia.remove(), 170);
    };
  }, []);
  return <dialog ref={ref} className={`hoja ${clase}`} aria-label={t} onClose={cerrar} onClick={(e) => { if (e.target === ref.current) cerrar(); }}>
    <div className="formulario"><div className="fila entre"><h2>{t}</h2><Boton tipo="redondo" aria-label="Cerrar" icono="cerrar" onClick={cerrar} /></div>{children}</div></dialog>;
}

export function SelectorSemana({ lunes, cambiar }: { lunes: string; cambiar: (l: string) => void }) {
  const { cong } = useSesion();
  const actual = lunesDe(cong!.hoy), fin = sumarDias(lunes, 6);
  const n = Math.round((Date.parse(lunes) - Date.parse(actual)) / 604_800_000);
  return <div className="semana-nav vidrio">
    <Boton tipo="redondo" icono="izquierda" aria-label="Semana anterior" onClick={() => cambiar(sumarDias(lunes, -7))} />
    <div><strong key={lunes}>{lunes.slice(5, 7) === fin.slice(5, 7) ? Number(lunes.slice(8)) : diaMes(lunes)} al {diaMes(fin)}</strong><br />
      {n === 0 ? <span className="chico suave">Esta semana</span> : <button type="button" className="boton sutil" onClick={() => cambiar(actual)}>Volver a esta semana</button>}</div>
    <Boton tipo="redondo" icono="derecha" aria-label="Semana siguiente" onClick={() => cambiar(sumarDias(lunes, 7))} />
  </div>;
}

/** Este mes y los dos que siguen: es lo que hay en el calendario. */
export function ElegirMes({ v, cambiar }: { v: string; cambiar: (m: string) => void }) {
  const { cong } = useSesion();
  return <select style={{ width: 'auto' }} aria-label="Mes" value={v} onChange={(e) => cambiar(e.target.value)}>{[0, 1, 2].map((n) => sumarMeses(cong!.hoy.slice(0, 7), n)).map((m) => <option key={m} value={m}>{mayuscula(mesLargo(m))}</option>)}</select>;
}

export function Elegir({ v, cambiar, lista, vacio = 'Sin elegir', etiqueta }: { v: number | null; cambiar: (n: number | null) => void; lista: { id: number; nombre: string }[]; vacio?: string; etiqueta?: string }) {
  return <select aria-label={etiqueta} value={v ?? ''} onChange={(e) => cambiar(e.target.value ? Number(e.target.value) : null)}><option value="">{vacio}</option>{lista.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select>;
}
