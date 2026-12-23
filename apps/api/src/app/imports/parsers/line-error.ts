import type {
  ImportFormat,
  ImportLineError,
  ImportLineErrorCode,
  ImportLineErrorParams,
} from '@ledger-ai/shared/models';

const HEADER: Readonly<Record<ImportFormat, string>> = {
  monobank: 'not a Monobank statement header (or an unsupported language)',
  wise: 'not a Wise statement header',
  binance: 'not a Binance transaction history header',
  'binance-p2p': 'not a Binance P2P order history header',
};

/** The English text of a code, for logs and API clients; the web app has its own. */
function reasonOf(code: ImportLineErrorCode, p: ImportLineErrorParams): string {
  switch (code) {
    case 'empty-file':
      return 'empty file';
    case 'not-a-header':
      return p.format ? HEADER[p.format] : 'not a statement header';
    case 'invalid-card-currency':
      return 'invalid card currency';
    case 'column-count':
      return `expected ${p.expected} columns, got ${p.got}`;
    case 'invalid-date':
      return 'invalid date';
    case 'invalid-amount':
      return 'invalid amount';
    case 'invalid-currency':
      return 'invalid currency';
    case 'invalid-balance':
      return 'invalid balance';
    case 'invalid-fee':
      return 'invalid fee';
    case 'invalid-mcc':
      return 'invalid MCC';
    case 'invalid-transfer-id':
      return 'invalid TransferWise ID';
    case 'invalid-order-number':
      return 'invalid order number';
    case 'duplicate-order-number':
      return 'order number repeats an earlier line';
    case 'invalid-coin':
      return 'invalid coin';
    case 'invalid-asset':
      return 'invalid asset';
    case 'invalid-fiat-currency':
      return 'invalid fiat currency';
    case 'unsupported-operation':
      return 'unsupported Binance operation';
    case 'unsupported-order-type':
      return 'unsupported order type';
    case 'amount-too-small':
      return 'amount below 0.01';
    case 'nbu-rate-not-published':
      return `no NBU rate published for ${p.day} yet`;
    case 'nbu-no-rate':
      return `NBU has no rate for ${p.currency}`;
  }
}

/** A line error with its English reason filled in from the code. */
export function lineError(
  line: number,
  code: ImportLineErrorCode,
  params?: ImportLineErrorParams,
): ImportLineError {
  const reason = reasonOf(code, params ?? {});
  return params ? { line, code, reason, params } : { line, code, reason };
}
