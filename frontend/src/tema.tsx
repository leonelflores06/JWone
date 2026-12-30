import { type MouseEvent, useSyncExternalStore } from 'react';
import { guardar, leer } from './guardado.ts';
import { Boton, Icono } from './ui.tsx';

export type Preferencia = 'automatico' | 'claro' | 'oscuro';
const sistema = matchMedia('(prefers-color-scheme: dark)');
const oyentes = new Set<() => void>();
const actual = (): Preferencia => { const t = leer('tema'); return t === 'claro' || t === 'oscuro' ? t : 'automatico'; };
const resuelto = () => { const p = actual(); return p === 'automatico' ? (sistema.matches ? 'oscuro' : 'claro') : p; };

function aplicar() {
  const t = resuelto();
  document.documentElement.dataset.tema = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'oscuro' ? '#0c0c0c' : '#f5f5f4');
  document.querySelector('link[rel="icon"]')?.setAttribute('href', `/logo-${t}.svg`);
  for (const f of oyentes) f();
}
sistema.addEventListener('change', aplicar);
aplicar();

/** El tema nuevo se abre en círculo desde donde se tocó. */
export function ponerTema(p: Preferencia, e?: MouseEvent) {
  guardar('tema', p === 'automatico' ? null : p);
  const h = document.documentElement;
  if (h.dataset.tema === resuelto() || !document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return aplicar();
  const x = e?.clientX || innerWidth / 2, y = e?.clientY || 0;
  h.classList.add('cambiando-tema');
  const paso = document.startViewTransition(aplicar);
  paso.ready.then(() => h.animate(
    { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))}px at ${x}px ${y}px)`] },
    { duration: 550, easing: 'cubic-bezier(.22, 1, .36, 1)', pseudoElement: '::view-transition-new(root)' },
  )).catch(() => { /* el navegador saltó la animación; el tema ya cambió */ });
  paso.finished.finally(() => h.classList.remove('cambiando-tema'));
}

const escuchar = (f: () => void) => { oyentes.add(f); return () => { oyentes.delete(f); }; };
export const usePreferenciaTema = () => useSyncExternalStore(escuchar, actual);

export function BotonTema() {
  const t = useSyncExternalStore(escuchar, resuelto);
  return <Boton tipo="redondo tema" aria-label={t === 'oscuro' ? 'Pasar a modo claro' : 'Pasar a modo oscuro'} onClick={(e) => ponerTema(t === 'oscuro' ? 'claro' : 'oscuro', e)}>
    <Icono n="sol" clase="sol" /><Icono n="luna" clase="luna" /></Boton>;
}
