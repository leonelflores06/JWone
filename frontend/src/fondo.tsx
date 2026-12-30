import { useEffect, useRef } from 'react';
import { CAJA_JW, JW } from './logo.ts';

/* Fondo: líneas rectas y finas, como el grabado de un papel de valores. Las letras del logo se forman
   solo con líneas un poco más gruesas. Apenas respiran, y ceden un poco alrededor del cursor. */

const CELDA = 4;
/** Dibuja las letras en chico y las suaviza: cuánto se marca cada punto, de 0 a 1. */
function letras(ancho: number, alto: number, escala: number, x: number, y: number) {
  const w = Math.ceil(ancho / CELDA) + 1, h = Math.ceil(alto / CELDA) + 1, l = document.createElement('canvas');
  l.width = w; l.height = h;
  const c = l.getContext('2d', { willReadFrequently: true })!;
  c.setTransform(escala / CELDA, 0, 0, escala / CELDA, x / CELDA, y / CELDA);
  c.fill(new Path2D(JW));
  const p = c.getImageData(0, 0, w, h).data, r = Math.max(1, Math.round((escala * .35) / CELDA));
  let a = Float32Array.from({ length: w * h }, (_, i) => p[i * 4 + 3]! / 255);
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 0], [0, 1]] as const) {
    const b = new Float32Array(w * h);
    for (let i = 0; i < h; i++) for (let k = 0; k < w; k++) {
      let suma = 0;
      for (let n = -r; n <= r; n++) { const u = k + n * dx, v = i + n * dy; if (u >= 0 && u < w && v >= 0 && v < h) suma += a[v * w + u]!; }
      b[i * w + k] = suma / (2 * r + 1);
    }
    a = b;
  }
  return (px: number, py: number) => a[Math.min(h - 1, Math.max(0, Math.round(py / CELDA))) * w + Math.min(w - 1, Math.max(0, Math.round(px / CELDA)))]!;
}

const PASO = 5;
export function Fondo() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const lienzo = ref.current!, c = lienzo.getContext('2d')!, raiz = document.documentElement;
    const quieto = matchMedia('(prefers-reduced-motion: reduce)'), tactil = matchMedia('(hover: none)');
    let ancho = 0, alto = 0, entre = 7, columnas = 0, filas = 0, relieve = new Float32Array(0), color = '', colorLetra = '';
    let cuadro = 0, ultimo = 0, reloj = 0, actividad = performance.now();
    const gota = { x: 0, y: 0, haciaX: 0, haciaY: 0, fuerza: 0, hacia: 0 };
    let ondas: { x: number; y: number; t: number }[] = [];

    const medir = () => {
      const densidad = Math.min(devicePixelRatio || 1, tactil.matches ? 1.5 : 2);
      ancho = lienzo.clientWidth; alto = lienzo.clientHeight; entre = ancho < 700 ? 6 : 7;
      lienzo.width = ancho * densidad; lienzo.height = alto * densidad;
      c.setTransform(densidad, 0, 0, densidad, 0, 0);
      columnas = Math.ceil(ancho / PASO) + 2; filas = Math.ceil(alto / entre) + 4;
      const [ix, iy, fx, fy] = CAJA_JW, escala = Math.min(Math.max(ancho * .56, 340) / (fx - ix), (alto * .78) / (fy - iy));
      const x0 = ancho < 700 ? (ancho - (fx - ix) * escala) / 2 : ancho * .97 - (fx - ix) * escala, y0 = (alto - (fy - iy) * escala) / 2;
      const altura = letras(ancho, alto, escala, x0 - ix * escala, y0 - iy * escala);
      relieve = new Float32Array(columnas * filas);
      for (let f = 0; f < filas; f++) for (let k = 0; k < columnas; k++) relieve[f * columnas + k] = altura(k * PASO, (f - 1) * entre);
    };
    const colores = () => { const e = getComputedStyle(raiz); color = e.getPropertyValue('--linea-fondo').trim(); colorLetra = e.getPropertyValue('--linea-letra').trim(); };

    const dibujar = () => {
      c.clearRect(0, 0, ancho, alto);
      const base = new Path2D(), letra = new Path2D(), radio = 150;
      for (let f = 0; f < filas; f++) {
        const y = (f - 1) * entre;
        let enLetra = false;
        for (let k = 0; k < columnas; k++) {
          const x = k * PASO;
          let yy = y + 1.1 * Math.sin(x * .0032 + y * .004 + reloj * .22);
          const dx = x - gota.x, dy = y - gota.y;
          if (gota.fuerza > .01 && Math.abs(dx) < radio * 2 && Math.abs(dy) < radio * 2) yy += dy * .2 * gota.fuerza * Math.exp(-(dx * dx + dy * dy) / (radio * radio * .5));
          for (const o of ondas) {
            const z = (Math.hypot(x - o.x, y - o.y) - o.t * 260) / 34;
            if (z > -3 && z < 3) yy -= 4 * Math.exp(-z * z) * Math.exp(-o.t * 1.6);
          }
          if (k) base.lineTo(x, yy); else base.moveTo(x, yy);
          const dentro = relieve[f * columnas + k]! > .5;
          if (dentro) { if (enLetra) letra.lineTo(x, yy); else letra.moveTo(x, yy); }
          enLetra = dentro;
        }
      }
      c.lineWidth = .6; c.strokeStyle = color; c.stroke(base);
      c.lineWidth = 1.7; c.strokeStyle = colorLetra; c.stroke(letra);
    };

    const paso = (ahora: number) => {
      cuadro = requestAnimationFrame(paso);
      if (ahora - ultimo < 30) return; // unos 30 cuadros por segundo alcanzan para un movimiento lento
      const dt = Math.min(.06, (ahora - ultimo) / 1000); ultimo = ahora; reloj += dt;
      const s = 1 - Math.exp(-dt * 2.6);
      gota.x += (gota.haciaX - gota.x) * s; gota.y += (gota.haciaY - gota.y) * s; gota.fuerza += (gota.hacia - gota.fuerza) * s;
      ondas = ondas.filter((o) => (o.t += dt) < 3);
      dibujar();
      // En el celular se mueve al tocar o deslizar y después descansa, para no gastar batería.
      if (tactil.matches && ahora - actividad > 2200) parar();
    };
    const parar = () => { cancelAnimationFrame(cuadro); cuadro = 0; };
    const seguir = () => {
      actividad = performance.now();
      if (cuadro || document.hidden || quieto.matches || raiz.dataset.modo === 'simple') return;
      ultimo = performance.now(); cuadro = requestAnimationFrame(paso);
    };
    const rehacer = () => { parar(); medir(); colores(); if (raiz.dataset.modo === 'simple') c.clearRect(0, 0, ancho, alto); else dibujar(); seguir(); };
    const mover = (e: PointerEvent) => { if (e.type === 'pointermove' && e.pointerType === 'touch') return; if (gota.hacia === 0 && gota.fuerza < .05) { gota.x = e.clientX; gota.y = e.clientY; } gota.haciaX = e.clientX; gota.haciaY = e.clientY; gota.hacia = 1; seguir(); };
    const tocar = (e: PointerEvent) => { mover(e); ondas = [...ondas.slice(-1), { x: e.clientX, y: e.clientY, t: 0 }]; };
    const soltar = (e: PointerEvent) => { if (e.pointerType !== 'mouse') gota.hacia = 0; };
    const salir = () => { gota.hacia = 0; };
    const ver = () => (document.hidden ? parar() : seguir());

    rehacer();
    const tema = new MutationObserver(rehacer);
    tema.observe(raiz, { attributes: true, attributeFilter: ['data-tema', 'data-modo'] });
    const fin = new AbortController(), o = { passive: true, signal: fin.signal };
    // La barra del navegador del celular aparece y se esconde al deslizar: eso no cambia el tamaño del lienzo.
    addEventListener('resize', () => { if (lienzo.clientWidth !== ancho || lienzo.clientHeight !== alto) rehacer(); }, o);
    addEventListener('scroll', () => { if (!tactil.matches) seguir(); }, o);
    // Al confirmar algo, la onda sale del centro.
    addEventListener('festejo', () => { ondas = [...ondas.slice(-1), { x: ancho / 2, y: innerHeight / 2, t: 0 }]; seguir(); }, o);
    addEventListener('pointermove', mover, o); addEventListener('pointerdown', tocar, o); addEventListener('pointerup', soltar, o); addEventListener('pointercancel', soltar, o);
    document.addEventListener('pointerleave', salir, o); document.addEventListener('visibilitychange', ver, o); quieto.addEventListener('change', rehacer, o);
    return () => { parar(); tema.disconnect(); fin.abort(); };
  }, []);
  return <canvas ref={ref} className="fondo" aria-hidden="true" />;
}
