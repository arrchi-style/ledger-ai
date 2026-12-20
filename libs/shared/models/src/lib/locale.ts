/** The languages of the web app: one prebuilt bundle each, English at the root, Ukrainian at /uk/. */
export const LOCALES = ['en', 'uk'] as const;
export type Locale = (typeof LOCALES)[number];

export const isLocale = (value: unknown): value is Locale =>
  LOCALES.includes(value as Locale);
