import {
  BadRequestException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  apiErrorBody,
  applyRules,
  type ImportFormat,
  type ImportOptions,
  type ImportPreview,
  type ImportPreviewRow,
  type ImportResult,
  type ImportSource,
  type ImportWallet,
  type TransactionRule,
} from '@ledger-ai/shared/models';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { P2pMatcher } from '../p2p/p2p-matcher';
import { P2pOrdersRepository } from '../p2p/p2p-orders.repository';
import {
  ImportedTransaction,
  TransactionsRepository,
} from '../transactions/transactions.repository';
import { WalletsService } from '../wallets/wallets.service';
import { parseMonobankCsv } from './parsers/monobank';
import type { ParseError, ParsedRow, ParseResult } from './parsers/parsed-row';
import { detect } from './parsers/detect-source';
import { lineError } from './parsers/line-error';
import { rowHash } from './parsers/row-hash';
import { parseBinanceCsv } from './parsers/binance';
import { parseBinanceP2pCsv, type P2pOrder } from './parsers/binance-p2p';
import { parseWiseCsv } from './parsers/wise';
import { OWN_TRANSFER_WINDOW_MS, pairOwnTransfers } from './own-transfers';
import { statementEdges, suggestWallet } from './wallet-suggestion';

const PARSERS: Readonly<
  Record<ImportSource, (text: string, options: ImportOptions) => ParseResult>
> = {
  monobank: parseMonobankCsv,
  wise: parseWiseCsv,
  binance: parseBinanceCsv,
};

/** A parsed row ready to store: its UAH amount is known and its hash computed. */
type ReadyRow = ParsedRow & { amountUahMinor: number; importHash: string };

/**
 * Statement import in two stateless steps:
 *   1. preview: parse and compare with the database, write nothing;
 *   2. commit: the client sends the same file again; parse and insert with ON CONFLICT DO NOTHING.
 * No pending import is kept on the server, so there is nothing to expire or clean up, and the
 * unique row hash makes the commit idempotent: a double click or a retry inserts nothing twice.
 * The file only ever lives in memory for the length of the request.
 */
@Injectable()
export class ImportsService {
  constructor(
    private readonly repository: TransactionsRepository,
    private readonly rates: ExchangeRatesService,
    private readonly p2pOrders: P2pOrdersRepository,
    private readonly matcher: P2pMatcher,
    private readonly wallets: WalletsService,
  ) {}

  /** `format` undefined: recognized from the file; the preview says which it was. */
  async preview(
    userId: string,
    formatGiven: ImportFormat | undefined,
    file: Buffer,
    options: ImportOptions = {},
  ): Promise<ImportPreview> {
    const { format, text } = this.read(formatGiven, file);
    if (format === 'binance-p2p') return this.previewP2p(userId, text, options);
    const { source, ...parsed } = await this.parse(format, text, options);
    const [existing, rules, wallet] = await Promise.all([
      this.repository.existingImportHashes(
        userId,
        parsed.rows.map((r) => r.importHash),
      ),
      this.rulesOf(userId),
      this.walletOfCard(userId, source, parsed),
    ]);
    const seen = new Set<string>();
    const rows = parsed.rows.map((r) => {
      const duplicate = existing.has(r.importHash) || seen.has(r.importHash);
      seen.add(r.importHash);
      // The preview shows what will be stored: rules included.
      const returned = r.returned ?? false;
      const { category, isTransfer } = applyRules(
        { ...r, isTransfer: r.isTransfer ?? false, returned },
        rules,
      );
      return {
        line: r.line,
        bookedAt: r.bookedAt,
        description: r.description,
        amount: r.amount,
        amountUahMinor: r.amountUahMinor,
        category,
        isTransfer,
        returned,
        duplicate,
      };
    });
    const duplicateCount = rows.filter((r) => r.duplicate).length;
    return {
      source,
      rows,
      errors: parsed.errors,
      newCount: rows.length - duplicateCount,
      duplicateCount,
      ...(wallet && { wallet }),
    };
  }

  /** `walletId`: the wallet of a Monobank card statement; absent, the suggested one. */
  async commit(
    userId: string,
    formatGiven: ImportFormat | undefined,
    file: Buffer,
    options: ImportOptions = {},
    walletId?: string,
  ): Promise<ImportResult> {
    const { format, text } = this.read(formatGiven, file);
    if (walletId && format !== 'monobank')
      throw new BadRequestException(
        apiErrorBody(
          400,
          'invalid-request',
          'Only a Monobank card statement takes a wallet: the others get one per currency',
          { fields: ['walletId'] },
        ),
      );
    if (format === 'binance-p2p') return this.commitP2p(userId, text, options);
    const parsed = await this.parse(format, text, options);
    const { source, rows, errors } = parsed;
    if (rows.length === 0) {
      throw nothingToImport(errors);
    }
    const walletOf = await this.walletsOfRows(userId, parsed, walletId);
    const [rules, before] = await Promise.all([
      this.rulesOf(userId),
      this.repository.existingImportHashes(
        userId,
        rows.map((r) => r.importHash),
      ),
    ]);
    const inserted = await this.repository.createImported(
      userId,
      rows.map<ImportedTransaction>((r) =>
        applyRules(
          {
            source,
            bookedAt: r.bookedAt,
            description: r.description,
            amount: r.amount,
            amountUahMinor: r.amountUahMinor,
            category: r.category,
            // The MCC cannot tell an own transfer from paying a person: only the statement
            // itself (a Wise conversion) or a rule can.
            isTransfer: r.isTransfer ?? false,
            returned: r.returned ?? false,
            mcc: r.mcc,
            walletId: walletOf(r),
            importHash: r.importHash,
            balanceMinor: r.balanceMinor,
          },
          rules,
        ),
      ),
    );
    const moved = await this.moveStored(
      userId,
      rows.filter((r) => before.has(r.importHash)),
      walletOf,
    );
    // The new rows may hold the payments of P2P trades imported earlier.
    const linked = await this.matcher.linkAll(userId);
    const fresh = new Set(
      rows.map((r) => r.importHash).filter((h) => !before.has(h)),
    );
    const transfers =
      source === 'monobank'
        ? await this.markOwnTransfers(userId, rows, fresh, rules)
        : 0;
    return {
      inserted,
      duplicates: rows.length - inserted,
      errors,
      ...(linked > 0 && { linked }),
      ...(transfers > 0 && { transfers }),
      ...(moved > 0 && { moved }),
    };
  }

  /**
   * A Monobank card statement's wallet: the user picks it (or confirms the suggestion), so the
   * preview says which wallets fit and which one the rules suggest. Null for other formats.
   */
  private async walletOfCard(
    userId: string,
    source: ImportSource,
    parsed: { rows: readonly ReadyRow[]; cardCurrency?: string },
  ): Promise<ImportWallet | null> {
    const currency = parsed.cardCurrency;
    if (source !== 'monobank' || !currency || parsed.rows.length === 0)
      return null;
    const candidates = await this.wallets.ofKind(userId, source, currency);
    const edges = statementEdges(
      parsed.rows.map((r) => ({
        bookedAt: r.bookedAt,
        balanceMinor: r.balanceMinor,
        // A UAH card's amount is the UAH one; a USD or EUR card's is what it was priced in.
        cardAmountMinor: r.priceIn?.amountMinor ?? r.amountUahMinor,
      })),
    );
    const [overlap, balances] = await Promise.all([
      this.repository.walletsOfImported(
        userId,
        parsed.rows.map((r) => r.importHash),
      ),
      edges && candidates.length > 0
        ? this.repository.balancesAround(
            userId,
            candidates.map((w) => w.id),
            currency,
            edges,
          )
        : [],
    ]);
    return {
      ...suggestWallet(edges, candidates, { overlap, balances }),
      source,
      currency,
    };
  }

  /**
   * Which wallet each row goes to. A card statement: the one given (checked to be the user's
   * wallet of this bank and currency) or the suggested one, possibly none. Wise and Binance: one
   * wallet per currency, made when first needed.
   */
  private async walletsOfRows(
    userId: string,
    parsed: {
      source: ImportSource;
      rows: readonly ReadyRow[];
      cardCurrency?: string;
    },
    walletId: string | undefined,
  ): Promise<(row: ReadyRow) => string | null> {
    const { source, rows } = parsed;
    if (source === 'monobank') {
      if (!walletId) {
        const id = (await this.walletOfCard(userId, source, parsed))
          ?.suggestedId;
        return () => id ?? null;
      }
      const wallet = await this.wallets.requireFor(userId, walletId, source);
      if (wallet.currency !== parsed.cardCurrency)
        throw new BadRequestException(
          apiErrorBody(
            400,
            'invalid-request',
            `The wallet is not a ${parsed.cardCurrency} card`,
            { fields: ['walletId'] },
          ),
        );
      return () => wallet.id;
    }
    const byCurrency = new Map<string, string>();
    // One at a time: two rows of a new currency must not make two wallets.
    for (const currency of new Set(rows.map((r) => r.amount.currency)))
      byCurrency.set(
        currency,
        (await this.wallets.ensure(userId, source, currency)).id,
      );
    return (r) => byCurrency.get(r.amount.currency) ?? null;
  }

  /** Stored rows of the file go to the wallet their new copies would: the re-import fix. */
  private async moveStored(
    userId: string,
    stored: readonly ReadyRow[],
    walletOf: (row: ReadyRow) => string | null,
  ): Promise<number> {
    const byWallet = new Map<string, ReadyRow[]>();
    for (const r of stored) {
      const id = walletOf(r);
      if (id) byWallet.set(id, [...(byWallet.get(id) ?? []), r]);
    }
    let moved = 0;
    for (const [walletId, group] of byWallet)
      moved += await this.repository.assignWallet(
        userId,
        group.map((r) => ({
          importHash: r.importHash,
          balanceMinor: r.balanceMinor,
        })),
        walletId,
      );
    return moved;
  }

  /**
   * Moves between the user's own Monobank cards, found among the stored rows around this
   * statement: the other half is on another card's statement, imported before or after. Only
   * pairs with a row new in this import are marked, so a pair the user unmarked by hand stays
   * as they left it on a re-import. A rule that says a description is not a transfer wins.
   * Returns the number of pairs.
   */
  private async markOwnTransfers(
    userId: string,
    rows: readonly ReadyRow[],
    fresh: ReadonlySet<string>,
    rules: ReadonlyMap<string, TransactionRule>,
  ): Promise<number> {
    if (fresh.size === 0) return 0;
    const times = rows.map((r) => Date.parse(r.bookedAt));
    const [first, last] = times.reduce(
      ([lo, hi], t) => [Math.min(lo, t), Math.max(hi, t)],
      [Infinity, -Infinity],
    );
    const candidates = (
      await this.repository.findUnmarked(userId, {
        source: 'monobank',
        from: new Date(first - OWN_TRANSFER_WINDOW_MS).toISOString(),
        to: new Date(last + OWN_TRANSFER_WINDOW_MS).toISOString(),
      })
    ).filter((t) => rules.get(t.description)?.isTransfer !== false);
    const isFresh = new Set(
      candidates
        .filter((t) => t.importHash !== null && fresh.has(t.importHash))
        .map((t) => t.id),
    );
    const pairs = pairOwnTransfers(candidates).filter(
      (p) => isFresh.has(p.out.id) || isFresh.has(p.in.id),
    );
    await this.repository.markTransfers(
      userId,
      pairs.flatMap((p) => [p.out.id, p.in.id]),
    );
    return pairs.length;
  }

  /**
   * The P2P order history: no transactions of its own. Each completed order is shown with the
   * payment it would be matched with (already stored, or found now among imported rows).
   */
  private async previewP2p(
    userId: string,
    text: string,
    options: ImportOptions,
  ): Promise<ImportPreview> {
    const { orders, errors } = this.parseP2p(text, options);
    const stored = await this.p2pOrders.find(
      userId,
      orders.map((o) => o.orderNo),
    );
    const waiting = orders.filter((o) => !stored.get(o.orderNo)?.transactionId);
    const found = await this.matcher.findPayments(
      userId,
      waiting,
      await this.p2pOrders.linkedTransactionIds(userId),
    );
    const linked = await Promise.all(
      orders.map(async (o) => {
        const id = stored.get(o.orderNo)?.transactionId;
        return id ? this.repository.findById(userId, id) : null;
      }),
    );
    const uah = await this.rates.toUah(
      orders.map((o) => ({ bookedAt: o.orderedAt, amount: signedFiat(o) })),
    );

    const rows: ImportPreviewRow[] = [];
    const lineErrors = [...errors];
    orders.forEach((o, i) => {
      const conversion = uah[i];
      if (!conversion.ok) {
        lineErrors.push(lineError(o.line, conversion.code, conversion.params));
        return;
      }
      const payment = linked[i] ?? found.get(o.orderNo) ?? null;
      rows.push({
        line: o.line,
        bookedAt: o.orderedAt,
        description: `Binance P2P ${o.side} · ${(o.coin.amountMinor / 100).toFixed(2)} ${o.coin.currency}`,
        amount: signedFiat(o),
        amountUahMinor: conversion.amountUahMinor,
        category: 'transfers',
        isTransfer: true,
        returned: false,
        duplicate: stored.has(o.orderNo),
        match: payment && {
          source: payment.source,
          bookedAt: payment.bookedAt,
          description: payment.description,
        },
      });
    });
    lineErrors.sort((a, b) => a.line - b.line);
    const duplicateCount = rows.filter((r) => r.duplicate).length;
    return {
      source: 'binance-p2p',
      rows,
      errors: lineErrors,
      newCount: rows.length - duplicateCount,
      duplicateCount,
    };
  }

  private async commitP2p(
    userId: string,
    text: string,
    options: ImportOptions,
  ): Promise<ImportResult> {
    const { orders, errors } = this.parseP2p(text, options);
    if (orders.length === 0)
      throw nothingToImport(errors, 'no completed orders');
    const inserted = await this.p2pOrders.save(userId, orders);
    const linked = await this.matcher.linkAll(userId);
    return {
      inserted,
      duplicates: orders.length - inserted,
      errors,
      ...(linked > 0 && { linked }),
    };
  }

  private parseP2p(text: string, options: ImportOptions) {
    return parseBinanceP2pCsv(text, options);
  }

  private async rulesOf(userId: string): Promise<Map<string, TransactionRule>> {
    const rules = await this.repository.listRules(userId);
    return new Map(rules.map((r) => [r.description, r]));
  }

  /** The file as text, and what it is: given, or recognized from its header row. */
  private read(
    formatGiven: ImportFormat | undefined,
    file: Buffer,
  ): { format: ImportFormat; text: string } {
    let text: string;
    try {
      // fatal: a binary file or a legacy encoding fails here instead of becoming mojibake.
      text = new TextDecoder('utf-8', { fatal: true }).decode(file);
    } catch {
      throw new BadRequestException(
        apiErrorBody(400, 'file-not-utf8', 'The file is not UTF-8 text'),
      );
    }
    if (formatGiven) return { format: formatGiven, text };
    const detection = detect(text);
    if (!detection.source)
      throw new UnprocessableEntityException(
        apiErrorBody(422, detection.code, detection.reason, detection.params),
      );
    return { format: detection.source, text };
  }

  private async parse(
    source: ImportSource,
    text: string,
    options: ImportOptions,
  ): Promise<{
    source: ImportSource;
    rows: ReadyRow[];
    errors: ParseError[];
    cardCurrency?: string;
  }> {
    const parsed = PARSERS[source](text, options);
    const errors = [...parsed.errors];

    // Wise, Binance and USD/EUR Monobank cards give no UAH amount: price those rows at the booking day's NBU rate.
    const unpriced = parsed.rows.filter((r) => r.amountUahMinor === null);
    const converted = await this.rates.toUah(
      unpriced.map((r) => ({
        bookedAt: r.bookedAt,
        amount: r.priceIn ?? r.amount,
      })),
    );
    const uah = new Map(unpriced.map((r, i) => [r, converted[i]]));

    const rows: ReadyRow[] = [];
    for (const r of parsed.rows) {
      const conversion = uah.get(r);
      let amountUahMinor = r.amountUahMinor;
      if (conversion?.ok === false) {
        errors.push(lineError(r.line, conversion.code, conversion.params));
        continue;
      }
      if (conversion?.ok) amountUahMinor = conversion.amountUahMinor;
      if (amountUahMinor === null) continue; // unreachable: every null row was converted
      rows.push({ ...r, amountUahMinor, importHash: rowHash(source, r) });
    }
    errors.sort((a, b) => a.line - b.line);
    return { source, rows, errors, cardCurrency: parsed.cardCurrency };
  }
}

/** The fiat side as the user's balance saw it: in for a sale, out for a purchase. */
function signedFiat(order: P2pOrder) {
  return {
    amountMinor:
      order.side === 'sell' ? order.fiat.amountMinor : -order.fiat.amountMinor,
    currency: order.fiat.currency,
  };
}

/** No row could be read: the first line error says why, in English, and which line it was. */
function nothingToImport(
  errors: readonly ParseError[],
  otherwise?: string,
): UnprocessableEntityException {
  const first = errors[0];
  const why = first?.reason ?? otherwise;
  return new UnprocessableEntityException(
    apiErrorBody(
      422,
      'nothing-to-import',
      why ? `Nothing to import: ${why}` : 'Nothing to import',
      first && { firstError: first },
    ),
  );
}
