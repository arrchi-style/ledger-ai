import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TimeZoneService } from '../../../core/time-zone/time-zone.service';
import { TimeZoneSetting, zoneChoices } from './time-zone-setting';

describe('zoneChoices', () => {
  it('lists zones west to east with their offset on that day', () => {
    const winter = new Date('2026-12-23T12:00:00Z');
    expect(
      zoneChoices(
        ['Asia/Makassar', 'Europe/Kyiv', 'UTC', 'America/New_York'],
        winter,
      ).map((z) => z.label),
    ).toEqual([
      'UTC-05:00 · America/New York',
      'UTC',
      'UTC+02:00 · Europe/Kyiv',
      'UTC+08:00 · Asia/Makassar',
    ]);
    const summer = new Date('2026-07-01T12:00:00Z');
    expect(zoneChoices(['Europe/Kyiv'], summer)[0].label).toBe(
      'UTC+03:00 · Europe/Kyiv',
    );
  });
});

describe('TimeZoneSetting', () => {
  let backend: HttpTestingController;

  function render() {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    backend = TestBed.inject(HttpTestingController);
    TestBed.inject(TimeZoneService).followAccount('Europe/Kyiv', false);
    const fixture = TestBed.createComponent(TimeZoneSetting);
    fixture.detectChanges();
    return fixture;
  }

  afterEach(() => backend.verify());

  it("shows the account's zone and saves another one when picked", async () => {
    const fixture = render();
    const select: HTMLSelectElement =
      fixture.nativeElement.querySelector('select');
    expect(select.value).toBe('Europe/Kyiv');

    select.value = 'Asia/Makassar';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    const save = backend.expectOne('/api/auth/me');
    expect(save.request.body).toEqual({ timeZone: 'Asia/Makassar' });
    save.flush(null);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(TestBed.inject(TimeZoneService).current()).toBe('Asia/Makassar');
    expect(fixture.nativeElement.textContent).toContain('Saved.');
  });

  it('says so when the zone could not be saved, and keeps the old one', () => {
    const fixture = render();
    const select: HTMLSelectElement =
      fixture.nativeElement.querySelector('select');
    select.value = 'Asia/Makassar';
    select.dispatchEvent(new Event('change'));
    backend
      .expectOne('/api/auth/me')
      .flush(null, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();

    expect(TestBed.inject(TimeZoneService).current()).toBe('Europe/Kyiv');
    expect(fixture.nativeElement.textContent).toContain(
      'Could not save the time zone.',
    );
  });
});
