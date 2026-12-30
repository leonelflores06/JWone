import { type RefObject, useLayoutEffect } from 'react';

/* Vidrio líquido: los bordes doblan lo que hay detrás, como una lente. Solo Chrome y Edge aceptan
   un filtro propio sobre el fondo; en los demás, y en el celular para que deslizar sea fluido, queda el desenfoque común del CSS. */
const PUEDE = matchMedia('(hover: hover)').matches && !!(navigator as any).userAgentData?.brands?.some((b: { brand: string }) => b.brand === 'Chromium');
const SVG = 'http://www.w3.org/2000/svg';
let numero = 0;

/** Imagen que dice hacia dónde se dobla la luz en cada punto: rojo es horizontal, verde vertical. */
function mapa(w: number, h: number, r: number, bisel: number) {
  const l = document.createElement('canvas'); l.width = w; l.height = h;
  const c = l.getContext('2d')!, img = c.createImageData(w, h), p = img.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const px = x + .5 - w / 2, py = y + .5 - h / 2, qx = Math.abs(px) - (w / 2 - r), qy = Math.abs(py) - (h / 2 - r);
    const esquina = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)), d = -(esquina + Math.min(Math.max(qx, qy), 0) - r);
    let nx = 0, ny = 0;
    if (qx > 0 && qy > 0) { nx = (qx / esquina) * Math.sign(px); ny = (qy / esquina) * Math.sign(py); } else if (qx > qy) nx = Math.sign(px); else ny = Math.sign(py);
    const f = d < bisel ? (1 - Math.max(d, 0) / bisel) ** 2 : 0, i = (y * w + x) * 4;
    p[i] = 128 - 127 * nx * f; p[i + 1] = 128 - 127 * ny * f; p[i + 2] = 128; p[i + 3] = 255;
  }
  c.putImageData(img, 0, 0);
  return l.toDataURL();
}

export function useLiquido(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const e = ref.current;
    if (!e || !PUEDE) return;
    const id = `liquido-${++numero}`, svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('aria-hidden', 'true'); svg.style.cssText = 'position:absolute;width:0;height:0';
    document.body.append(svg);
    let medida = '';
    const armar = () => {
      const w = Math.round(e.offsetWidth), h = Math.round(e.offsetHeight);
      if (!w || !h || medida === `${w}x${h}`) return;
      medida = `${w}x${h}`;
      const r = Math.min(h / 2, parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0, w / 2);
      svg.innerHTML = `<filter id="${id}" x="0" y="0" width="${w}" height="${h}" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
        <feImage href="${mapa(w, h, r, Math.min(22, h / 2))}" x="0" y="0" width="${w}" height="${h}" result="m"/><feGaussianBlur in="SourceGraphic" stdDeviation="4.5" result="b"/>
        <feDisplacementMap in="b" in2="m" scale="58" xChannelSelector="R" yChannelSelector="G"/></filter>`;
      e.style.setProperty('--liquido', `url(#${id}) saturate(150%)`);
    };
    armar();
    const t = new ResizeObserver(armar); t.observe(e);
    return () => { t.disconnect(); svg.remove(); e.style.removeProperty('--liquido'); };
  }, [ref]);
}
