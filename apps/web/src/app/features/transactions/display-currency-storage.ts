import {
  isDisplayCurrency,
  type DisplayCurrency,
} from '@ledger-ai/shared/models';

/** One device, one choice: like the language, the ₴ / $ toggle is remembered on the device. */
const DISPLAY_CURRENCY_STORAGE_KEY = 'la.display-currency';

export function savedDisplayCurrency(): DisplayCurrency | null {
  try {
    const value = localStorage.getItem(DISPLAY_CURRENCY_STORAGE_KEY);
    return isDisplayCurrency(value) ? value : null;
  } catch {
    return null; // storage blocked: hryvnias, the default
  }
}

export function rememberDisplayCurrency(currency: DisplayCurrency): void {
  try {
    localStorage.setItem(DISPLAY_CURRENCY_STORAGE_KEY, currency);
  } catch {
    // storage blocked: the choice lasts while the page is open
  }
}
