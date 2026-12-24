import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { browserTimeZone, TimeZoneService } from './time-zone.service';

describe('TimeZoneService', () => {
  let service: TimeZoneService;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(TimeZoneService);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  it("starts with this device's zone", () => {
    expect(service.current()).toBe(browserTimeZone());
  });

  it("follows the account's zone and saves nothing", () => {
    service.followAccount('Asia/Makassar', true);
    expect(service.current()).toBe('Asia/Makassar');
    backend.expectNone('/api/auth/me');
  });

  it("saves this device's zone, once, for an account that has none", () => {
    service.followAccount(undefined, true);
    const save = backend.expectOne('/api/auth/me');
    expect(save.request.method).toBe('PATCH');
    expect(save.request.body).toEqual({ timeZone: browserTimeZone() });
    save.flush(null);

    service.followAccount(undefined, true); // the next token, before the server's new one
    backend.expectNone('/api/auth/me');
  });

  it('saves nothing for the demo, which is read-only', () => {
    service.followAccount(undefined, false);
    backend.expectNone('/api/auth/me');
    expect(service.current()).toBe(browserTimeZone());
  });

  it('ignores a zone the browser does not know', () => {
    service.followAccount('Mars/Olympus', false);
    expect(service.current()).toBe(browserTimeZone());
  });

  it('uses a picked zone once the server has saved it', () => {
    let done = false;
    service.save('Europe/Kyiv').subscribe(() => (done = true));
    expect(service.current()).toBe(browserTimeZone());
    backend.expectOne('/api/auth/me').flush(null);
    expect(done).toBe(true);
    expect(service.current()).toBe('Europe/Kyiv');
  });
});
