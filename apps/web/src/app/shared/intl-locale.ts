import { inject, LOCALE_ID } from '@angular/core';

/**
 * The locale for Intl formatters: this build's language. Plain English (and en-US, Angular's
 * default when nothing is localized) formats dates the British way: "20 Dec 2026".
 */
export function intlLocale(localeId: string = inject(LOCALE_ID)): string {
  return localeId === 'en' || localeId === 'en-US' ? 'en-GB' : localeId;
}
