import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb) as (
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

/**
 * scrypt (built into Node, no native add-on) with OWASP's parameters: N=2^17, r=8, p=1.
 * It is deliberately slow and memory-hard (~128 MB per hash), so a leaked table is expensive
 * to brute-force on GPUs. The parameters are stored with the hash, so they can be raised later
 * without breaking existing passwords.
 */
const PARAMS = { N: 2 ** 17, r: 8, p: 1 };
const KEY_LENGTH = 64;
const maxmem = (N: number, r: number) => 128 * N * r * 2;

/** "scrypt$N$r$p$salt$hash" (base64). A random salt per password: equal passwords, different hashes. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const { N, r, p } = PARAMS;
  const key = await scrypt(password, salt, KEY_LENGTH, {
    N,
    r,
    p,
    maxmem: maxmem(N, r),
  });
  return [
    'scrypt',
    N,
    r,
    p,
    salt.toString('base64'),
    key.toString('base64'),
  ].join('$');
}

export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const [scheme, n, r, p, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const N = Number(n);
  const R = Number(r);
  const actual = await scrypt(
    password,
    Buffer.from(salt, 'base64'),
    expected.length,
    {
      N,
      r: R,
      p: Number(p),
      maxmem: maxmem(N, R),
    },
  );
  // Constant-time compare: the time taken does not leak how many leading bytes matched.
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/**
 * A real hash of nothing in particular. Login checks it when the email is unknown, so "no such
 * user" takes as long as "wrong password" and response times do not reveal which emails exist.
 */
export const DUMMY_HASH = hashPassword(randomBytes(16).toString('hex'));
