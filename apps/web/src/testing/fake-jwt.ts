/** An unsigned JWT with the given lifetime. Only for tests: the client never verifies signatures. */
export function fakeJwt(
  expiresInSeconds = 900,
  claims: Record<string, unknown> = {},
): string {
  const base64url = (value: object) =>
    btoa(JSON.stringify(value))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  const exp = Math.floor(Date.now() / 1000) + expiresInSeconds;
  return `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: 'u1', exp, ...claims })}.signature`;
}
