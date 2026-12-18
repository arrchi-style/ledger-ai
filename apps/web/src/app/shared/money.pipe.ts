import { Pipe, PipeTransform } from '@angular/core';
import { CurrencyCode } from '@ledger-ai/shared/models';

/** A formatter plus an optional code to append (for codes Intl can't format as a currency). */
interface Formatter {
  readonly format: Intl.NumberFormat;
  readonly suffix: string;
}

const formatters = new Map<string, Formatter>();

function formatterFor(currency: CurrencyCode): Formatter {
  let formatter = formatters.get(currency);
  if (!formatter) {
    try {
      // Any ISO 4217 code works here: UAH, USD, IDR...
      formatter = {
        format: new Intl.NumberFormat('uk-UA', { style: 'currency', currency }),
        suffix: '',
      };
    } catch {
      // Not an ISO code (USDT and other crypto tickers): plain number + the code.
      formatter = {
        format: new Intl.NumberFormat('uk-UA', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }),
        suffix: ` ${currency}`,
      };
    }
    formatters.set(currency, formatter);
  }
  return formatter;
}

/** Formats an amount in minor units: `-128450 | money: 'UAH'` → "-1 284,50 грн". */
@Pipe({ name: 'money' })
export class MoneyPipe implements PipeTransform {
  transform(amountMinor: number, currency: CurrencyCode = 'UAH'): string {
    const { format, suffix } = formatterFor(currency);
    return format.format(amountMinor / 100) + suffix;
  }
}
