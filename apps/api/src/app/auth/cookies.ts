/** One cookie from a raw Cookie header. Express has no parser installed, and two cookies need none. */
export function readCookie(
  header: string | undefined,
  name: string,
): string | null {
  for (const part of (header ?? '').split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key === name) return decodeURIComponent(value.join('='));
  }
  return null;
}
