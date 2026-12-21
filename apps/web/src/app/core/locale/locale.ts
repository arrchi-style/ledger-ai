import { isLocale, type Locale } from '@ledger-ai/shared/models';

// One prebuilt bundle per language: English at the root, Ukrainian under /uk/. Switching the
// language is a page load into the other bundle; these helpers say which one and where.

export const LOCALE_STORAGE_KEY = 'la.locale';

const UK_PREFIX = '/uk';

/**
 * This bundle's language; null without $localize (unit tests). A dev server without localization
 * still reports the source locale, 'en'.
 */
export function currentLocale(): Locale | null {
  const locale =
    typeof $localize === 'undefined' ? undefined : $localize.locale;
  return isLocale(locale) ? locale : null;
}

/** The same page in the bundle of `locale`: `/uk/rules?x=1` ↔ `/rules?x=1`. */
const isUkPath = (path: string) =>
  path === UK_PREFIX || path.startsWith(`${UK_PREFIX}/`);

export function pathIn(locale: Locale, path: string): string {
  const rest = (isUkPath(path) ? path.slice(UK_PREFIX.length) : path) || '/';
  return locale === 'uk' ? `${UK_PREFIX}${rest}` : rest;
}

/** Ukrainian for a browser that lists Ukrainian among its languages, English otherwise. */
export function browserLocale(languages: readonly string[]): Locale {
  return languages.some((l) => /^uk(-|$)/i.test(l)) ? 'uk' : 'en';
}

/**
 * Where to go before the app starts, or null to stay: a language picked earlier wins; without
 * one, the root follows the browser, and a /uk/ link someone opened is respected.
 */
export function localeRedirect(
  current: Locale | null,
  saved: Locale | null,
  languages: readonly string[],
  path: string,
): string | null {
  if (!current) return null;
  // The server answered a page of one language with the other bundle (a missing rewrite): going
  // to the "right" address would load the same bundle again, forever.
  if (isUkPath(path) !== (current === 'uk')) return null;
  const wanted =
    saved ?? (current === 'en' ? browserLocale(languages) : current);
  return wanted === current ? null : pathIn(wanted, path);
}

export function savedLocale(): Locale | null {
  try {
    const value = localStorage.getItem(LOCALE_STORAGE_KEY);
    return isLocale(value) ? value : null;
  } catch {
    return null; // storage blocked: follow the browser
  }
}

export function rememberLocale(locale: Locale): void {
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // storage blocked: the choice lasts for this page only
  }
}
