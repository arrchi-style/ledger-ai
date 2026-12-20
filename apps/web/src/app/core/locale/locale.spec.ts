import { browserLocale, localeRedirect, pathIn } from './locale';

describe('pathIn', () => {
  it('moves a page between the two bundles, keeping the query', () => {
    expect(pathIn('uk', '/rules?x=1')).toBe('/uk/rules?x=1');
    expect(pathIn('en', '/uk/rules?x=1')).toBe('/rules?x=1');
    expect(pathIn('uk', '/')).toBe('/uk/');
    expect(pathIn('en', '/uk')).toBe('/');
    expect(pathIn('uk', '/uk/import')).toBe('/uk/import');
  });

  it('does not take a page that only starts with "uk" for the Ukrainian bundle', () => {
    expect(pathIn('uk', '/ukraine')).toBe('/uk/ukraine');
  });
});

describe('browserLocale', () => {
  it('picks Ukrainian when the browser lists it anywhere', () => {
    expect(browserLocale(['en-US', 'uk-UA'])).toBe('uk');
    expect(browserLocale(['uk'])).toBe('uk');
    expect(browserLocale(['en-GB', 'pl'])).toBe('en');
    expect(browserLocale([])).toBe('en');
  });
});

describe('localeRedirect', () => {
  it('sends a Ukrainian browser from the root to /uk/ on the first visit', () => {
    expect(localeRedirect('en', null, ['uk-UA'], '/transactions')).toBe(
      '/uk/transactions',
    );
    expect(localeRedirect('en', null, ['en-US'], '/transactions')).toBeNull();
  });

  it('keeps the language picked before, whatever the browser says', () => {
    expect(localeRedirect('en', 'en', ['uk-UA'], '/')).toBeNull();
    expect(localeRedirect('uk', 'en', ['uk-UA'], '/uk/rules')).toBe('/rules');
  });

  it('respects a /uk/ link without a saved choice', () => {
    expect(localeRedirect('uk', null, ['en-US'], '/uk/rules')).toBeNull();
  });

  it('never loops when the server answers /uk/ with the English bundle', () => {
    expect(localeRedirect('en', 'uk', ['uk-UA'], '/uk/rules')).toBeNull();
  });

  it('does nothing when the app runs without localization', () => {
    expect(localeRedirect(null, 'uk', ['uk-UA'], '/')).toBeNull();
  });
});
