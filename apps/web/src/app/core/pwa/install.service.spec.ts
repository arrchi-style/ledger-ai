import { TestBed } from '@angular/core/testing';
import {
  type BeforeInstallPromptEvent,
  InstallService,
} from './install.service';

/** What Chromium fires when the app can be installed; `choice` is the user's answer. */
function offer(choice: 'accepted' | 'dismissed' = 'accepted') {
  const event = new Event('beforeinstallprompt', {
    cancelable: true,
  }) as BeforeInstallPromptEvent;
  const prompt = vi.fn(async () => undefined);
  Object.defineProperties(event, {
    prompt: { value: prompt },
    userChoice: { value: Promise.resolve({ outcome: choice }) },
  });
  window.dispatchEvent(event);
  return { event, prompt };
}

describe('InstallService', () => {
  const nav = navigator as Navigator & { standalone?: boolean };
  const originalMatchMedia = globalThis.matchMedia;

  function standalone(value: boolean | undefined) {
    Object.defineProperty(nav, 'standalone', { value, configurable: true });
  }

  function displayMode(standaloneMode: boolean) {
    globalThis.matchMedia = ((q: string) => ({
      matches: standaloneMode && q === '(display-mode: standalone)',
    })) as unknown as typeof matchMedia;
  }

  afterEach(() => {
    standalone(undefined);
    globalThis.matchMedia = originalMatchMedia;
  });

  const create = () => TestBed.inject(InstallService);

  it('offers nothing in a browser that cannot install', () => {
    expect(create().way()).toBeNull();
  });

  it('offers the browser dialog once it is available, keeping its own infobar away', () => {
    const service = create();
    const { event } = offer();
    expect(event.defaultPrevented).toBe(true);
    expect(service.way()).toBe('prompt');
  });

  it('opens the dialog from the button; accepted, the button goes', async () => {
    const service = create();
    const { prompt } = offer('accepted');
    await service.install();
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(service.way()).toBeNull();
  });

  it('declined, the button goes until the browser offers again', async () => {
    const service = create();
    offer('dismissed');
    await service.install();
    expect(service.way()).toBeNull();
    offer();
    expect(service.way()).toBe('prompt');
  });

  it('hides the button once the app is installed some other way', () => {
    const service = create();
    offer();
    window.dispatchEvent(new Event('appinstalled'));
    expect(service.way()).toBeNull();
  });

  it('explains the manual way in iPhone Safari, and nothing once opened from the home screen', () => {
    standalone(false);
    expect(create().way()).toBe('manual');

    TestBed.resetTestingModule();
    standalone(true);
    expect(create().way()).toBeNull();
  });

  it('offers nothing when opened as the installed app', () => {
    displayMode(true);
    const service = create();
    offer();
    expect(service.way()).toBeNull();
  });
});
