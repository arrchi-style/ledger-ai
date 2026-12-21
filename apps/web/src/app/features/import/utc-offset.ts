import { UTC_OFFSET_MINUTES } from '@ledger-ai/shared/models';

/** This device's offset from UTC in minutes, east positive: UTC+8 → 480. */
export function deviceUtcOffset(): number {
  return -new Date().getTimezoneOffset();
}

/** 480 → "UTC+8", -210 → "UTC−3:30". */
export function utcOffsetLabel(minutes: number): string {
  const sign = minutes < 0 ? '−' : '+';
  const abs = Math.abs(minutes);
  const rest = abs % 60;
  return `UTC${sign}${Math.floor(abs / 60)}${rest ? `:${String(rest).padStart(2, '0')}` : ''}`;
}

/** Whole hours across the real range, plus this device's offset if it is not a whole hour. */
export function utcOffsetChoices(device: number): readonly number[] {
  const hours = [];
  for (let m = UTC_OFFSET_MINUTES.min; m <= UTC_OFFSET_MINUTES.max; m += 60)
    hours.push(m);
  return hours.includes(device)
    ? hours
    : [...hours, device].sort((a, b) => a - b);
}
