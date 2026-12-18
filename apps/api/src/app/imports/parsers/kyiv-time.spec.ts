import { kyivLocalToUtcIso } from './kyiv-time';

describe('kyivLocalToUtcIso', () => {
  it('uses +2 in winter and +3 in summer', () => {
    expect(kyivLocalToUtcIso('15.01.2026 12:00:00')).toBe(
      '2026-01-15T10:00:00.000Z',
    );
    expect(kyivLocalToUtcIso('15.07.2026 12:00:00')).toBe(
      '2026-07-15T09:00:00.000Z',
    );
  });

  it('converts a just-after-midnight purchase to the previous UTC day', () => {
    // 1 November 00:30 in Kyiv is still 31 October in UTC. Month filters work in UTC for now;
    // a user time zone setting for month boundaries is a separate decision (see README).
    expect(kyivLocalToUtcIso('01.11.2026 00:30:00')).toBe(
      '2026-10-31T22:30:00.000Z',
    );
  });

  it('picks the earlier moment for the repeated hour in autumn', () => {
    // 25 Oct 2026: clocks go 04:00 → 03:00, so 03:30 happens twice (at +3, then at +2).
    expect(kyivLocalToUtcIso('25.10.2026 03:30:00')).toBe(
      '2026-10-25T00:30:00.000Z',
    );
    expect(kyivLocalToUtcIso('25.10.2026 04:30:00')).toBe(
      '2026-10-25T02:30:00.000Z',
    );
  });

  it('reads the skipped hour in spring with the winter offset', () => {
    // 29 Mar 2026: clocks go 03:00 → 04:00, 03:30 does not exist on the wall clock.
    expect(kyivLocalToUtcIso('29.03.2026 03:30:00')).toBe(
      '2026-03-29T01:30:00.000Z',
    );
    expect(kyivLocalToUtcIso('29.03.2026 04:30:00')).toBe(
      '2026-03-29T01:30:00.000Z',
    );
  });

  it.each([
    '31.02.2026 10:00:00',
    '2026-01-15 10:00:00',
    '15.01.2026 24:00:00',
    '15.01.2026',
  ])('rejects %j', (raw) => {
    expect(kyivLocalToUtcIso(raw)).toBeUndefined();
  });
});
