/** How well a header row fits one bank's format: the columns it lacks out of those required. */
export interface HeaderCheck {
  readonly missing: readonly string[];
  readonly required: number;
}

/** Of several language variants of one format, the one the header fits best. */
export function bestCheck(
  header: readonly string[],
  variants: readonly (readonly string[])[],
): HeaderCheck {
  const names = new Set(header.map((h) => h.trim()));
  return variants
    .map((required) => ({
      missing: required.filter((name) => !names.has(name)),
      required: required.length,
    }))
    .reduce((best, c) => (c.missing.length < best.missing.length ? c : best));
}
