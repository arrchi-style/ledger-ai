import { isDevMode } from '@angular/core';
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
// Not on a dev server: it serves one bundle, so /uk/<page> would load the same app with no route
// for that path, and a link like /verify-email#token=… would end on the sign-in page.
const redirect = isDevMode()
  ? null
  : localeRedirect(
      currentLocale(),
      savedLocale(),
      navigator.languages ?? [navigator.language],
      location.pathname + location.search + location.hash,
    );
if (redirect) location.replace(redirect);
else bootstrapApplication(App, appConfig).catch((err) => console.error(err));
