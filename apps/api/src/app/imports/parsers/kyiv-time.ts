const KYIV = 'Europe/Kyiv';
const LOCAL = /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2}):(\d{2})$/;
const HOUR = 3_600_000;

const kyivParts = new Intl.DateTimeFormat('en-GB', {
  timeZone: KYIV,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/** Kyiv's UTC offset (ms) at an instant: +2 h in winter, +3 h in summer. */
function kyivOffset(epochMs: number): number {
  const p = Object.fromEntries(
    kyivParts
      .formatToParts(epochMs)
      .map(({ type, value }) => [type, Number(value)]),
  );
  return (
    Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - epochMs
  );
}

/**
 * "01.11.2026 00:30:00" (Kyiv wall-clock time, as Monobank prints it) → UTC ISO string.
 *
 * The file has no offset, and a fixed +2 would be wrong half the year: an evening purchase on
 * the last day of a summer month would land in the next month. So the offset comes from the
 * tz database (via Intl) for that exact moment.
 *
 * DST edges: in autumn 03:00–03:59 happens twice; the earlier moment is chosen. In spring
 * 03:00–03:59 never happens; such a time is read with the winter offset. Returns undefined
 * for a malformed or impossible date (31.02).
 */
export function kyivLocalToUtcIso(raw: string): string | undefined {
  const m = LOCAL.exec(raw.trim());
  if (!m) return undefined;
  const [day, month, year, hour, minute, second] = m.slice(1).map(Number);
  // The wall-clock time read as if it were UTC; the real instant is this minus Kyiv's offset.
  const naive = Date.UTC(year, month - 1, day, hour, minute, second);
  const check = new Date(naive);
  if (
    check.getUTCDate() !== day ||
    check.getUTCMonth() !== month - 1 ||
    hour > 23
  )
    return undefined;

  // The offset a day before and after covers both sides of any DST switch.
  const offsets = [
    ...new Set([kyivOffset(naive - 24 * HOUR), kyivOffset(naive + 24 * HOUR)]),
  ];
  const consistent = offsets
    .map((offset) => naive - offset)
    .filter((instant) => naive - kyivOffset(instant) === instant);
  const instant =
    consistent.length > 0
      ? Math.min(...consistent)
      : naive - Math.min(...offsets);
  return new Date(instant).toISOString();
}
