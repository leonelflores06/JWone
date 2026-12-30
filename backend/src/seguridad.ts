import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';

const N = 2 ** 15, R = 8, P = 1, LARGO = 32;

function derivar(clave: string, sal: Buffer, n: number, r: number, p: number) {
  return new Promise<Buffer>((ok, mal) =>
    scrypt(clave.normalize('NFKC'), sal, LARGO, { N: n, r, p, maxmem: 256 * n * r }, (e, k) => (e ? mal(e) : ok(k))));
}

export async function cifrarClave(clave: string) {
  const sal = randomBytes(16);
  const k = await derivar(clave, sal, N, R, P);
  return `scrypt$${N}$${R}$${P}$${sal.toString('base64')}$${k.toString('base64')}`;
}

const SENUELO = `scrypt$${N}$${R}$${P}$${randomBytes(16).toString('base64')}$${randomBytes(LARGO).toString('base64')}`;

/** Sin hash guardado igual hace el cálculo, para que el tiempo no revele si la cuenta existe. */
export async function verificarClave(clave: string, guardado: string | null | undefined) {
  const [, n, r, p, sal, k] = (guardado || SENUELO).split('$');
  const calculada = await derivar(clave, Buffer.from(sal!, 'base64'), Number(n), Number(r), Number(p));
  return timingSafeEqual(calculada, Buffer.from(k!, 'base64')) && !!guardado;
}

export const nuevoToken = () => randomBytes(32).toString('base64url');
export const huella = (t: string | Buffer) => createHash('sha256').update(t).digest('hex');

// Sin 0/O, 1/I/L: se dicta por teléfono sin confusiones.
const LETRAS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const nuevoCodigo = () => Array.from({ length: 10 }, () => LETRAS[randomInt(LETRAS.length)]).join('');
