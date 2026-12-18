import { safeReturnUrl } from './login-page';

describe('safeReturnUrl', () => {
  it('keeps a path inside the app', () => {
    expect(safeReturnUrl('/transactions?month=2026-11')).toBe(
      '/transactions?month=2026-11',
    );
  });

  it.each([
    undefined,
    '',
    'https://evil.example',
    '//evil.example',
    'javascript:alert(1)',
  ])('falls back to /transactions for %s (no open redirect)', (url) => {
    expect(safeReturnUrl(url)).toBe('/transactions');
  });
});
