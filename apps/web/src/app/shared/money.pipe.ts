import { Pipe, PipeTransform } from '@angular/core';
import { CurrencyCode } from '@ledger-ai/shared/models';

const formatters = new Map<string, Intl.NumberFormat>();

function formatterFor(currency: CurrencyCode): Intl.NumberFormat {
  let formatter = formatters.get(currency);
  if (!formatter) {
    // USDT is not an ISO 4217 code, so Intl can't format it as a currency.
    formatter =
      currency === 'USDT'
        ? new Intl.NumberFormat('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : new Intl.NumberFormat('uk-UA', { style: 'currency', currency });
    formatters.set(currency, formatter);
  }
  return formatter;
}

/** Formats an amount in minor units: `-128450 | money: 'UAH'` → "-1 284,50 грн". */
@Pipe({ name: 'money' })
export class MoneyPipe implements PipeTransform {
  transform(amountMinor: number, currency: CurrencyCode = 'UAH'): string {
    const formatted = formatterFor(currency).format(amountMinor / 100);
    return currency === 'USDT' ? `${formatted} USDT` : formatted;
  }
}
