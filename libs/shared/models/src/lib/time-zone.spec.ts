import {
  dayKeyIn,
  isTimeZone,
  monthKeyIn,
  monthStart,
  periodRangeIn,
  wallTimeIn,
} from './time-zone';

describe('time zones', () => {
  it('knows real IANA names and refuses anything else', () => {
    expect(isTimeZone('Europe/Kyiv')).toBe(true);
    expect(isTimeZone('Asia/Makassar')).toBe(true);
    expect(isTimeZone('UTC')).toBe(true);
    expect(isTimeZone('Mars/Olympus')).toBe(false);
    expect(isTimeZone('')).toBe(false);
    expect(isTimeZone(42)).toBe(false);
    expect(isTimeZone('A'.repeat(100))).toBe(false);
  });

  it('starts a month at midnight of the 1st in the zone', () => {
    expect(monthStart('2026-12', 'UTC').toISOString()).toBe(
      '2026-12-01T00:00:00.000Z',
    );
    // Bali is UTC+8 all year.
    expect(monthStart('2026-12', 'Asia/Makassar').toISOString()).toBe(
      '2026-11-30T16:00:00.000Z',
    );
    // Kyiv: +2 in winter, +3 in summer.
    expect(monthStart('2026-12', 'Europe/Kyiv').toISOString()).toBe(
      '2026-11-30T22:00:00.000Z',
    );
    expect(monthStart('2026-07', 'Europe/Kyiv').toISOString()).toBe(
      '2026-06-30T21:00:00.000Z',
    );
    // West of UTC the month starts after midnight UTC.
    expect(monthStart('2026-01', 'America/New_York').toISOString()).toBe(
      '2026-01-01T05:00:00.000Z',
    );
  });

  it('gets the month right when DST changes inside it', () => {
    // Kyiv moves to summer time on the last Sunday of March: April starts at +3.
    expect(monthStart('2026-04', 'Europe/Kyiv').toISOString()).toBe(
      '2026-03-31T21:00:00.000Z',
    );
    // …and back on the last Sunday of October: November starts at +2.
    expect(monthStart('2026-11', 'Europe/Kyiv').toISOString()).toBe(
      '2026-10-31T22:00:00.000Z',
    );
  });

  it('spans whole months, the end excluded', () => {
    const { gte, lt } = periodRangeIn(
      { from: '2026-12', to: '2026-12' },
      'Asia/Makassar',
    );
    expect(gte.toISOString()).toBe('2026-11-30T16:00:00.000Z');
    expect(lt.toISOString()).toBe('2026-12-31T16:00:00.000Z');
  });

  it('puts a purchase at 00:30 on the 1st in that month, not the one before', () => {
    // 00:30 in Bali on 1 December is still 30 November in UTC.
    const instant = '2026-11-30T16:30:00.000Z';
    expect(monthKeyIn(instant, 'UTC')).toBe('2026-11');
    expect(monthKeyIn(instant, 'Asia/Makassar')).toBe('2026-12');
    expect(dayKeyIn(instant, 'Asia/Makassar')).toBe('2026-12-01');
  });

  it('finds the instant a zone shows an hour of a day, across DST', () => {
    expect(wallTimeIn('2026-12-24', 12, 'Asia/Makassar').toISOString()).toBe(
      '2026-12-24T04:00:00.000Z',
    );
    // Kyiv moves to +3 on 29 March 2026 at 03:00.
    expect(wallTimeIn('2026-03-28', 12, 'Europe/Kyiv').toISOString()).toBe(
      '2026-03-28T10:00:00.000Z',
    );
    expect(wallTimeIn('2026-03-29', 12, 'Europe/Kyiv').toISOString()).toBe(
      '2026-03-29T09:00:00.000Z',
    );
    expect(
      dayKeyIn(wallTimeIn('2026-03-29', 12, 'Europe/Kyiv'), 'Europe/Kyiv'),
    ).toBe('2026-03-29');
  });
});
