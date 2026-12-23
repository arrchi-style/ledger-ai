import type {
  ImportLineErrorCode,
  ImportLineErrorParams,
} from '@ledger-ai/shared/models';
import { lineError } from './line-error';
import type { ImportOptions, Money } from '@ledger-ai/shared/models';
import { binanceTimeToUtcIso } from './binance';
import { parseCsv } from './csv';
import { toMinorRounded } from './decimal';
import { bestCheck, type HeaderCheck } from './header-check';
import type { ParseError } from './parsed-row';

/**
 * Binance P2P order history export → orders. Not transactions: the coin side of every order is
 * already a "P2P Trading" row of the transaction history. What this file adds is the fiat side
 * (how many USD or UAH changed hands), which lets the import find the matching Wise credit or
 * Monobank payment and mark it as an own transfer instead of income or spending.
 *
 * Shape checked with tools/csv-shape.mjs on a real export, 2026-12-19: UTF-8 with BOM, CRLF,
 * 13 columns, Ukrainian headers. Seen: order type "Sell", asset USDT, fiat USD, statuses
 * "Completed" and "System cancelled". "Buy" is assumed by symmetry.
 *
 * The counterparty column is never read: nothing about the other person is stored.
 */
const HEADERS = {
  uk: {
    orderNo: 'Номер ордера',
    type: 'Тип ордеру',
    asset: 'Актив',
    fiat: 'Тип фіатної валюти',
    total: 'Загальна ціна',
    quantity: 'Кількість',
    status: 'Статус',
    createdAt: 'Час створення',
  },
} as const;

type Columns = Record<keyof (typeof HEADERS)['uk'], number>;

export interface P2pOrder {
  readonly line: number;
  readonly orderNo: string;
  /** Buy: the user paid fiat and got coins. Sell: the user gave coins and got fiat. */
  readonly side: 'buy' | 'sell';
  /** Coins, positive: "Кількість". */
  readonly coin: Money;
  /** Fiat that changed hands, positive: "Загальна ціна". */
  readonly fiat: Money;
  /** UTC ISO: when the order was opened. The fiat payment follows within minutes to hours. */
  readonly orderedAt: string;
}

export interface P2pParseResult {
  /** Completed orders only. */
  readonly orders: readonly P2pOrder[];
  /** Orders that never happened (cancelled, expired), by status: no money moved. */
  readonly skipped: number;
  readonly errors: readonly ParseError[];
}

const COMPLETED = 'Completed';

function findColumns(header: readonly string[]): Columns | undefined {
  const names = header.map((h) => h.trim());
  for (const spec of Object.values(HEADERS)) {
    const columns = Object.fromEntries(
      Object.entries(spec).map(([key, name]) => [key, names.indexOf(name)]),
    ) as Columns;
    if (Object.values(columns).every((i) => i !== -1)) return columns;
  }
  return undefined;
}

/** Which P2P order history columns the header lacks. */
export function checkBinanceP2pHeader(header: readonly string[]): HeaderCheck {
  return bestCheck(
    header,
    Object.values(HEADERS).map((spec) => Object.values(spec)),
  );
}

/** Times are in the zone picked at export, like the transaction history: see binance.ts. */
export function parseBinanceP2pCsv(
  text: string,
  { utcOffsetMinutes = 0 }: ImportOptions = {},
): P2pParseResult {
  const [header, ...records] = parseCsv(text);
  if (!header)
    return {
      orders: [],
      skipped: 0,
      errors: [lineError(1, 'empty-file')],
    };
  const c = findColumns(header.fields);
  if (!c)
    return {
      orders: [],
      skipped: 0,
      errors: [
        lineError(header.line, 'not-a-header', { format: 'binance-p2p' }),
      ],
    };

  const orders: P2pOrder[] = [];
  const errors: ParseError[] = [];
  const seen = new Set<string>();
  let skipped = 0;

  for (const { line, fields } of records) {
    const fail = (code: ImportLineErrorCode, params?: ImportLineErrorParams) =>
      errors.push(lineError(line, code, params));
    if (fields.length !== header.fields.length) {
      fail('column-count', {
        expected: header.fields.length,
        got: fields.length,
      });
      continue;
    }
    if (fields[c.status].trim() !== COMPLETED) {
      skipped++;
      continue;
    }
    const orderNo = fields[c.orderNo].trim();
    if (!/^\d{6,30}$/.test(orderNo)) {
      fail('invalid-order-number');
      continue;
    }
    if (seen.has(orderNo)) {
      fail('duplicate-order-number');
      continue;
    }
    const type = fields[c.type].trim().toLowerCase();
    if (type !== 'buy' && type !== 'sell') {
      fail('unsupported-order-type');
      continue;
    }
    const asset = fields[c.asset].trim();
    if (!/^[A-Z0-9]{2,10}$/.test(asset)) {
      fail('invalid-asset');
      continue;
    }
    const fiat = fields[c.fiat].trim();
    if (!/^[A-Z]{3}$/.test(fiat)) {
      fail('invalid-fiat-currency');
      continue;
    }
    const total = toMinorRounded(fields[c.total]);
    const quantity = toMinorRounded(fields[c.quantity]);
    if (!total || total < 0 || !quantity || quantity < 0) {
      fail('invalid-amount');
      continue;
    }
    const orderedAt = binanceTimeToUtcIso(
      fields[c.createdAt],
      utcOffsetMinutes,
    );
    if (!orderedAt) {
      fail('invalid-date');
      continue;
    }
    seen.add(orderNo);
    orders.push({
      line,
      orderNo,
      side: type,
      coin: { amountMinor: quantity, currency: asset },
      fiat: { amountMinor: total, currency: fiat },
      orderedAt,
    });
  }
  return { orders, skipped, errors };
}
