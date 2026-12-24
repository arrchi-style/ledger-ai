import { IMPORT_LINE_ERROR_CODES } from '@ledger-ai/shared/models';
import { apiErrorText, importLineErrorText } from './api-error-text';

describe('importLineErrorText', () => {
  it('has a text for every code', () => {
    for (const code of IMPORT_LINE_ERROR_CODES)
      expect(importLineErrorText({ line: 1, code, reason: '' })).not.toBe('');
  });

  it("says which format's header the first line is not", () => {
    expect(
      importLineErrorText({
        line: 1,
        code: 'not-a-header',
        reason: '',
        params: { format: 'binance-p2p' },
      }),
    ).toBe('the first line is not the header of a Binance P2P order history');
  });

  it('writes the day NBU has no rate for yet in the language, not as YYYY-MM-DD', () => {
    const error = {
      line: 3,
      code: 'nbu-rate-not-published',
      reason: '',
      params: { day: '2026-12-20' },
    } as const;
    expect(importLineErrorText(error, 'en-GB')).toBe(
      'the NBU has not published the rate for 20 Dec 2026 yet, try again later',
    );
    expect(importLineErrorText(error, 'uk')).toContain('2026');
    expect(importLineErrorText(error, 'uk')).not.toContain('2026-12-20');
  });

  it('names the currency NBU does not quote', () => {
    expect(
      importLineErrorText({
        line: 2,
        code: 'nbu-no-rate',
        reason: '',
        params: { currency: 'XAU' },
      }),
    ).toBe('the NBU publishes no rate for XAU');
  });
});

describe('apiErrorText: invalid-request', () => {
  it('names the fields a user knows, each once', () => {
    expect(
      apiErrorText('invalid-request', {
        fields: ['amount.amountMinor', 'amount', 'amount.currency', 'bookedAt'],
      }),
    ).toBe('Check these fields: amount, currency, date.');
  });

  it('leaves out fields no form shows', () => {
    expect(
      apiErrorText('invalid-request', { fields: ['admin', 'password'] }),
    ).toBe('Check these fields: password.');
  });

  it('says the request is off when no field is one a user knows', () => {
    expect(apiErrorText('invalid-request', { fields: ['admin'] })).toBe(
      'Some data in the request is invalid. Reload the page and try again.',
    );
    expect(apiErrorText('invalid-request')).toContain('invalid');
  });
});
