import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import {
  currentLocale,
  localeRedirect,
  savedLocale,
} from './app/core/locale/locale';

// The language picked before (or, on a first visit, the browser's) decides the bundle: switch
// now, before the app starts, so the page never flashes in the other language.
const redirect = localeRedirect(
  currentLocale(),
  savedLocale(),
  navigator.languages ?? [navigator.language],
  location.pathname + location.search + location.hash,
);
if (redirect) location.replace(redirect);
else bootstrapApplication(App, appConfig).catch((err) => console.error(err));
