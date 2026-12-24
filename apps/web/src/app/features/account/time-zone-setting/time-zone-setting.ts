import { Component, inject, signal } from '@angular/core';
import { DEFAULT_TIME_ZONE } from '@ledger-ai/shared/models';
import {
  browserTimeZone,
  TimeZoneService,
} from '../../../core/time-zone/time-zone.service';

export interface ZoneChoice {
  readonly id: string;
  /** "UTC+08:00 · Asia/Makassar": the offset first, so the list reads west to east. */
  readonly label: string;
  readonly offsetMinutes: number;
}

/** "GMT+08:00" → 480; "GMT" → 0. */
function offsetMinutesOf(longOffset: string): number {
  const m = /([+-])(\d{2}):(\d{2})/.exec(longOffset);
  if (!m) return 0;
  const minutes = Number(m[2]) * 60 + Number(m[3]);
  return m[1] === '-' ? -minutes : minutes;
}

/** 480 → "UTC+08:00", -300 → "UTC-05:00": the same in every browser (some write "GMT"). */
function utcOffsetText(minutes: number): string {
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `UTC${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/**
 * Every zone the browser knows, with today's offset, west to east. Offsets are today's: Kyiv
 * shows +02:00 in winter and +03:00 in summer, and the months follow the real rules either way.
 */
export function zoneChoices(
  ids: readonly string[],
  now = new Date(),
): ZoneChoice[] {
  return ids
    .map((id) => {
      const longOffset =
        new Intl.DateTimeFormat('en', {
          timeZone: id,
          timeZoneName: 'longOffset',
        })
          .formatToParts(now)
          .find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
      const offsetMinutes = offsetMinutesOf(longOffset);
      const label =
        id === 'UTC'
          ? 'UTC'
          : `${utcOffsetText(offsetMinutes)} · ${id.replace(/_/g, ' ')}`;
      return { id, offsetMinutes, label };
    })
    .sort(
      (a, b) => a.offsetMinutes - b.offsetMinutes || a.id.localeCompare(b.id),
    );
}

/** The browser's list, plus UTC and the zones in use if the list leaves them out. */
function knownZones(current: string): string[] {
  const listed =
    typeof Intl.supportedValuesOf === 'function'
      ? Intl.supportedValuesOf('timeZone')
      : [];
  return [
    ...new Set([...listed, DEFAULT_TIME_ZONE, browserTimeZone(), current]),
  ];
}

type SaveState = 'idle' | 'saving' | 'saved' | 'failed';

/** The zone where months begin in the summaries, saved in the account. */
@Component({
  selector: 'la-time-zone-setting',
  templateUrl: './time-zone-setting.html',
  styleUrl: './time-zone-setting.scss',
})
export class TimeZoneSetting {
  private readonly timeZone = inject(TimeZoneService);

  protected readonly current = this.timeZone.current;
  protected readonly choices = zoneChoices(knownZones(this.current()));
  protected readonly device = browserTimeZone();
  protected readonly state = signal<SaveState>('idle');

  protected pick(zone: string): void {
    if (zone === this.current()) return;
    this.state.set('saving');
    this.timeZone.save(zone).subscribe({
      next: () => this.state.set('saved'),
      error: () => this.state.set('failed'),
    });
  }
}
