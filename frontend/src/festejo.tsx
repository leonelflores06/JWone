import { useEffect, useRef, useState } from 'react';

/* Confirmación animada: una tilde que se dibuja. Chica para lo de todos los días, grande para lo importante. */
interface Aviso { texto: string; detalle?: string; grande?: boolean }
export const festejar = (aviso: Aviso) => { window.dispatchEvent(new CustomEvent('festejo', { detail: aviso })); };

export function Festejo() {
  const ref = useRef<HTMLDivElement>(null);
  const [a, setA] = useState<(Aviso & { n: number }) | null>(null);
  useEffect(() => {
    const oir = (e: Event) => setA((x) => ({ ...(e as CustomEvent<Aviso>).detail, n: (x?.n ?? 0) + 1 }));
    window.addEventListener('festejo', oir);
    return () => window.removeEventListener('festejo', oir);
  }, []);
  useEffect(() => {
    if (!a) return;
    const e = ref.current!;
    // Como "popover" queda por encima de los diálogos abiertos. Se vuelve a abrir para pasar al frente.
    if (e.matches(':popover-open')) e.hidePopover();
    e.showPopover();
    const espera = (a.grande ? 2000 : 1700) + `${a.texto}${a.detalle ?? ''}`.length * 25;
    const salir = setTimeout(() => e.classList.add('sale'), espera), fin = setTimeout(() => { e.classList.remove('sale'); if (e.matches(':popover-open')) e.hidePopover(); }, espera + 260);
    return () => { clearTimeout(salir); clearTimeout(fin); e.classList.remove('sale'); };
  }, [a]);
  return <div ref={ref} popover="manual" role="status" className={`festejo ${a?.grande ? 'grande' : ''}`}>
    {a && <div key={a.n} className="vidrio"><svg viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="23" pathLength="1" /><path d="M16 27l7 7 14-15" pathLength="1" /></svg><div><strong>{a.texto}</strong>{a.detalle && <p>{a.detalle}</p>}</div></div>}
  </div>;
}
