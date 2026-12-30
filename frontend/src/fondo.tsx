import { useEffect, useRef } from 'react';
import { CAJA_JW, JW } from './logo.ts';

/* Fondo: líneas doradas finas, como un grabado, donde las letras del logo aparecen en relieve.
   Se mueven despacio, se curvan alrededor del cursor y hacen una onda al tocar. */

const CELDA = 4;
/** Dibuja las letras en chico y las suaviza: cuánto se levanta cada punto, de 0 a 1. */
function letras(ancho: number, alto: number, escala: number, x: number, y: number) {
  const w = Math.ceil(ancho / CELDA) + 1, h = Math.ceil(alto / CELDA) + 1, l = document.createElement('canvas');
  l.width = w; l.height = h;
  const c = l.getContext('2d', { willReadFrequently: true })!;
  c.setTransform(escala / CELDA, 0, 0, escala / CELDA, x / CELDA, y / CELDA);
  c.fill(new Path2D(JW));
  const p = c.getImageData(0, 0, w, h).data, r = Math.max(1, Math.round((escala * 1.1) / CELDA));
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

const PASO = 7;
export function Fondo() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const lienzo = ref.current!, c = lienzo.getContext('2d')!, raiz = document.documentElement;
    const quieto = matchMedia('(prefers-reduced-motion: reduce)'), tactil = matchMedia('(hover: none)');
    let ancho = 0, alto = 0, entre = 11, columnas = 0, filas = 0, relieve = new Float32Array(0), color = '', colorLetra = '';
    let cuadro = 0, ultimo = 0, reloj = 0, actividad = performance.now();
    const gota = { x: 0, y: 0, haciaX: 0, haciaY: 0, fuerza: 0, hacia: 0 };
    let ondas: { x: number; y: number; t: number }[] = [];

    const medir = () => {
      const densidad = Math.min(devicePixelRatio || 1, 2);
      ancho = innerWidth; alto = innerHeight; entre = ancho < 700 ? 9 : 11;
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
      const base = new Path2D(), letra = new Path2D(), radio = 130, alza = entre * 1.5;
      for (let f = 0; f < filas; f++) {
        const y = (f - 1) * entre;
        let enLetra = false, xa = 0, ya = 0;
        for (let k = 0; k < columnas; k++) {
          const x = k * PASO, h = relieve[f * columnas + k]!;
          let yy = y - h * alza + 2 * Math.sin(x * .006 + reloj * .28 + f * .3) + 1.2 * Math.sin(x * .0125 - reloj * .2 + f * .17);
          const dx = x - gota.x, dy = y - gota.y;
          if (gota.fuerza > .01 && Math.abs(dx) < radio * 2 && Math.abs(dy) < radio * 2) yy += dy * .28 * gota.fuerza * Math.exp(-(dx * dx + dy * dy) / (radio * radio * .5));
          for (const o of ondas) {
            const r = Math.hypot(x - o.x, y - o.y), R = o.t * 260, z = (r - R) / 30;
            if (z > -3 && z < 3) yy -= 8 * Math.exp(-z * z) * Math.exp(-o.t * 1.6);
          }
          if (k) base.lineTo(x, yy); else base.moveTo(x, yy);
          if (h > .2) { if (!enLetra) letra.moveTo(k ? xa : x, k ? ya : yy); letra.lineTo(x, yy); enLetra = true; } else enLetra = false;
          xa = x; ya = yy;
        }
      }
      c.lineWidth = .8; c.strokeStyle = color; c.stroke(base);
      c.lineWidth = 1.1; c.strokeStyle = colorLetra; c.stroke(letra);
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
      if (tactil.matches && ahora - actividad > 3500) parar();
    };
    const parar = () => { cancelAnimationFrame(cuadro); cuadro = 0; };
    const seguir = () => {
      actividad = performance.now();
      if (cuadro || document.hidden || quieto.matches || raiz.dataset.modo === 'simple') return;
      ultimo = performance.now(); cuadro = requestAnimationFrame(paso);
    };
    const rehacer = () => { parar(); medir(); colores(); if (raiz.dataset.modo === 'simple') c.clearRect(0, 0, ancho, alto); else dibujar(); seguir(); };
    const mover = (e: PointerEvent) => { if (gota.hacia === 0 && gota.fuerza < .05) { gota.x = e.clientX; gota.y = e.clientY; } gota.haciaX = e.clientX; gota.haciaY = e.clientY; gota.hacia = 1; seguir(); };
    const tocar = (e: PointerEvent) => { mover(e); ondas = [...ondas.slice(-1), { x: e.clientX, y: e.clientY, t: 0 }]; };
    const soltar = (e: PointerEvent) => { if (e.pointerType !== 'mouse') gota.hacia = 0; };
    const salir = () => { gota.hacia = 0; };
    const ver = () => (document.hidden ? parar() : seguir());

    rehacer();
    const tema = new MutationObserver(rehacer);
    tema.observe(raiz, { attributes: true, attributeFilter: ['data-tema', 'data-modo'] });
    const fin = new AbortController(), o = { passive: true, signal: fin.signal };
    addEventListener('resize', rehacer, o); addEventListener('scroll', seguir, o);
    addEventListener('pointermove', mover, o); addEventListener('pointerdown', tocar, o); addEventListener('pointerup', soltar, o); addEventListener('pointercancel', soltar, o);
    document.addEventListener('pointerleave', salir, o); document.addEventListener('visibilitychange', ver, o); quieto.addEventListener('change', rehacer, o);
    return () => { parar(); tema.disconnect(); fin.abort(); };
  }, []);
  return <canvas ref={ref} className="fondo" aria-hidden="true" />;
}
