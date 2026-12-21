import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SwUpdate, VersionEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { AppUpdateService } from './app-update.service';

function setup(isEnabled: boolean) {
  const versionUpdates = new Subject<VersionEvent>();
  const unrecoverable = new Subject<{
    type: 'UNRECOVERABLE_STATE';
    reason: string;
  }>();
  const checkForUpdate = vi.fn().mockResolvedValue(false);
  const reload = vi.fn();
  const listeners = new Map<string, () => void>();
  let visibilityState: DocumentVisibilityState = 'hidden';
  const document = {
    location: { reload },
    get visibilityState() {
      return visibilityState;
    },
    addEventListener: (type: string, listener: () => void) =>
      listeners.set(type, listener),
  };

  TestBed.configureTestingModule({
    providers: [
      {
        provide: SwUpdate,
        useValue: { isEnabled, versionUpdates, unrecoverable, checkForUpdate },
      },
      { provide: DOCUMENT, useValue: document },
    ],
  });
  const service = TestBed.inject(AppUpdateService);
  const comeBack = () => {
    visibilityState = 'visible';
    listeners.get('visibilitychange')?.();
  };
  return {
    service,
    versionUpdates,
    unrecoverable,
    checkForUpdate,
    reload,
    comeBack,
    listeners,
  };
}

describe('AppUpdateService', () => {
  it('offers a reload once a new version is ready', () => {
    const { service, versionUpdates } = setup(true);
    versionUpdates.next({
      type: 'VERSION_DETECTED',
      version: { hash: 'b' },
    });
    expect(service.updateReady()).toBe(false);

    versionUpdates.next({
      type: 'VERSION_READY',
      currentVersion: { hash: 'a' },
      latestVersion: { hash: 'b' },
    });
    expect(service.updateReady()).toBe(true);
  });

  it('reloads from the network when the cache is broken', () => {
    const { unrecoverable, reload } = setup(true);
    unrecoverable.next({ type: 'UNRECOVERABLE_STATE', reason: 'evicted' });
    expect(reload).toHaveBeenCalled();
  });

  it('checks for a new version when the app comes back to the foreground', () => {
    const { checkForUpdate, comeBack } = setup(true);
    comeBack();
    expect(checkForUpdate).toHaveBeenCalledTimes(1);
  });

  it('stays idle without a service worker', () => {
    const { service, listeners } = setup(false);
    expect(service.updateReady()).toBe(false);
    expect(listeners.size).toBe(0);
  });
});
