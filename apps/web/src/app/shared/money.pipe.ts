import { Pipe, PipeTransform } from '@angular/core';
import { CurrencyCode } from '@ledger-ai/shared/models';
import { intlLocale } from './intl-locale';

/** A formatter plus an optional code to append (for codes Intl can't format as a currency). */
interface Formatter {
  readonly format: Intl.NumberFormat;
  readonly suffix: string;
}

const formatters = new Map<string, Formatter>();

function formatterFor(locale: string, currency: CurrencyCode): Formatter {
  const key = `${locale} ${currency}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    try {
      // Any ISO 4217 code works here: UAH, USD, IDR...
      formatter = {
        format: new Intl.NumberFormat(locale, {
          style: 'currency',
          currency,
          // Dollars are what the ₴ / $ toggle shows: "$" in both languages, where the plain
          // symbol would be "US$" (en-GB) or "USD" (uk). Other dollars keep their code.
          currencyDisplay: currency === 'USD' ? 'narrowSymbol' : 'symbol',
        }),
        suffix: '',
      };
    } catch {
      // Not an ISO code (USDT and other crypto tickers): plain number + the code.
      formatter = {
        format: new Intl.NumberFormat(locale, {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }),
        suffix: ` ${currency}`,
      };
    }
    formatters.set(key, formatter);
  }
  return formatter;
}

/**
 * Formats an amount in minor units in this build's language:
 * `-128450 | money: 'UAH'` → "-1 284,50 грн" (uk), "-UAH 1,284.50" (en).
 */
@Pipe({ name: 'money' })
export class MoneyPipe implements PipeTransform {
  private readonly locale = intlLocale();

  transform(amountMinor: number, currency: CurrencyCode = 'UAH'): string {
    const { format, suffix } = formatterFor(this.locale, currency);
    return format.format(amountMinor / 100) + suffix;
  }
}
