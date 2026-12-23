import { DOCUMENT, inject, Injectable } from '@angular/core';

/** The part of Cloudflare's `window.turnstile` this app uses. */
export interface TurnstileApi {
  render(
    container: HTMLElement,
    options: {
      sitekey: string;
      callback: (token: string) => void;
      'expired-callback'?: () => void;
      'error-callback'?: () => void;
      language?: string;
      theme?: 'auto' | 'light' | 'dark';
    },
  ): string;
  reset(widgetId: string): void;
  remove(widgetId: string): void;
}

export const TURNSTILE_SCRIPT =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

/**
 * Adds Cloudflare's script once, and only on a page that shows the widget: nobody else loads a
 * third-party script. Rejects if it cannot load (offline, an ad blocker).
 */
@Injectable({ providedIn: 'root' })
export class TurnstileLoader {
  private readonly document = inject(DOCUMENT);
  private loading?: Promise<TurnstileApi>;

  load(): Promise<TurnstileApi> {
    const win = this.document.defaultView as
      (Window & { turnstile?: TurnstileApi }) | null;
    if (win?.turnstile) return Promise.resolve(win.turnstile);
    this.loading ??= new Promise<TurnstileApi>((resolve, reject) => {
      const script = this.document.createElement('script');
      script.src = TURNSTILE_SCRIPT;
      script.async = true;
      script.onload = () =>
        win?.turnstile
          ? resolve(win.turnstile)
          : reject(new Error('Turnstile did not start'));
      script.onerror = () => reject(new Error('Turnstile did not load'));
      this.document.head.appendChild(script);
    }).catch((e: unknown) => {
      this.loading = undefined; // a later visit to the page tries again
      throw e;
    });
    return this.loading;
  }
}
