import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derivar = promisify(scrypt);

/** Salt aleatorio por cuenta y derivación scrypt; nunca conservar la clave recibida. */
export async function protegerClave(clave: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const hash = await derivar(clave, salt, 64) as Buffer;
  return `scrypt$${salt}$${hash.toString('hex')}`;
}

export async function verificarClave(clave: string, valor: string): Promise<boolean> {
  const [algoritmo, salt, hash, extra] = valor.split('$');
  if (algoritmo !== 'scrypt' || extra !== undefined || !/^[a-f0-9]{32}$/.test(salt ?? '') || !/^[a-f0-9]{128}$/.test(hash ?? '')) return false;
  const calculado = await derivar(clave, salt, 64) as Buffer;
  return timingSafeEqual(calculado, Buffer.from(hash, 'hex'));
}
