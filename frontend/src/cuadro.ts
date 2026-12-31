import { diaSemana, mayuscula } from './api.ts';

const COLOR = { fondo: '#ffffff', banda: '#1b1a17', oro: '#dcbb6c', titulo: '#1b1a17', texto: '#262420', suave: '#615c52', par: '#f8f3e8', linea: '#e4dcc8' };
const ALTO = 52, MARGEN = 32, AIRE = 22, LETRA = '"Onest Variable", "Segoe UI", sans-serif';

/** Dibuja el cuadro del mes como imagen, siempre en claro para que se lea bien en el grupo. */
export async function dibujarCuadro(titulo: string, congregacion: string, c: { tareas: any[]; reuniones: any[] }): Promise<Blob> {
  const cabeza = ['Fecha', ...c.tareas.map((t) => t.nombre as string)];
  const filas = c.reuniones.map((r) => [`${mayuscula(diaSemana(r.fecha))} ${r.fecha.slice(8)}`, ...r.tareas.map((x: any[] | null) => x?.map((p) => p.corto).join(' y ') || '—')] as string[]);
  const lienzo = document.createElement('canvas'), g = lienzo.getContext('2d')!;
  const letra = (peso: number, tam: number) => { g.font = `${peso} ${tam}px ${LETRA}`; };
  await document.fonts.load(`600 20px ${LETRA}`).catch(() => {});
  letra(700, 20);
  const anchos = cabeza.map((t, i) => Math.ceil(Math.max(...[t, ...filas.map((f) => f[i]!)].map((x) => g.measureText(x).width))) + AIRE * 2);
  letra(700, 34);
  const ancho = Math.max(anchos.reduce((a, b) => a + b, 0), Math.ceil(g.measureText(mayuscula(titulo)).width)), sobra = (ancho - anchos.reduce((a, b) => a + b, 0)) / anchos.length;
  const arriba = MARGEN + 92, alto = arriba + ALTO * (filas.length + 1) + MARGEN;
  lienzo.width = (ancho + MARGEN * 2) * 2; lienzo.height = alto * 2;
  g.scale(2, 2);
  g.fillStyle = COLOR.fondo; g.fillRect(0, 0, ancho + MARGEN * 2, alto);
  g.textBaseline = 'middle';
  letra(700, 34); g.fillStyle = COLOR.titulo; g.fillText(mayuscula(titulo), MARGEN, MARGEN + 20);
  letra(500, 19); g.fillStyle = COLOR.suave; g.fillText(congregacion, MARGEN, MARGEN + 56, ancho);
  g.save();
  g.beginPath(); g.roundRect(MARGEN, arriba, ancho, ALTO * (filas.length + 1), 16); g.clip();
  [cabeza, ...filas].forEach((f, n) => {
    const y = arriba + n * ALTO;
    g.fillStyle = n === 0 ? COLOR.banda : n % 2 ? COLOR.fondo : COLOR.par; g.fillRect(MARGEN, y, ancho, ALTO);
    let x = MARGEN;
    f.forEach((t, i) => { letra(n === 0 || i === 0 ? 700 : 500, 20); g.fillStyle = n === 0 ? COLOR.oro : COLOR.texto; g.fillText(t, x + AIRE, y + ALTO / 2 + 1); x += anchos[i]! + sobra; });
  });
  g.restore();
  g.strokeStyle = COLOR.linea; g.beginPath(); g.roundRect(MARGEN, arriba, ancho, ALTO * (filas.length + 1), 16); g.stroke();
  return new Promise((ok, mal) => lienzo.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo armar la imagen'))), 'image/png'));
}
