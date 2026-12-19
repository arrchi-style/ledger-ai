import {
  BadRequestException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  applyRules,
  type ImportOptions,
  type ImportPreview,
  type ImportResult,
  type ImportSource,
  type TransactionRule,
} from '@ledger-ai/shared/models';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import {
  ImportedTransaction,
  TransactionsRepository,
} from '../transactions/transactions.repository';
import { parseMonobankCsv } from './parsers/monobank';
import type { ParseError, ParsedRow, ParseResult } from './parsers/parsed-row';
import { detectSource } from './parsers/detect-source';
import { rowHash } from './parsers/row-hash';
import { parseBinanceCsv } from './parsers/binance';
import { parseWiseCsv } from './parsers/wise';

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
  ) {}

  /** `source` undefined: recognized from the file; the preview says which it was. */
  async preview(
    userId: string,
    sourceGiven: ImportSource | undefined,
    file: Buffer,
    options: ImportOptions = {},
  ): Promise<ImportPreview> {
    const { source, ...parsed } = await this.parse(sourceGiven, file, options);
    const [existing, rules] = await Promise.all([
      this.repository.existingImportHashes(
        userId,
        parsed.rows.map((r) => r.importHash),
      ),
      this.rulesOf(userId),
    ]);
    const seen = new Set<string>();
    const rows = parsed.rows.map((r) => {
      const duplicate = existing.has(r.importHash) || seen.has(r.importHash);
      seen.add(r.importHash);
      // The preview shows what will be stored: rules included.
      const { category, isTransfer } = applyRules(
        { ...r, isTransfer: r.isTransfer ?? false },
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
    };
  }

  async commit(
    userId: string,
    sourceGiven: ImportSource | undefined,
    file: Buffer,
    options: ImportOptions = {},
  ): Promise<ImportResult> {
    const { source, rows, errors } = await this.parse(
      sourceGiven,
      file,
      options,
    );
    if (rows.length === 0) {
      throw new UnprocessableEntityException(
        errors[0]
          ? `Nothing to import: ${errors[0].reason}`
          : 'Nothing to import',
      );
    }
    const rules = await this.rulesOf(userId);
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
            mcc: r.mcc,
            importHash: r.importHash,
          },
          rules,
        ),
      ),
    );
    return { inserted, duplicates: rows.length - inserted, errors };
  }

  private async rulesOf(userId: string): Promise<Map<string, TransactionRule>> {
    const rules = await this.repository.listRules(userId);
    return new Map(rules.map((r) => [r.description, r]));
  }

  private async parse(
    sourceGiven: ImportSource | undefined,
    file: Buffer,
    options: ImportOptions,
  ): Promise<{ source: ImportSource; rows: ReadyRow[]; errors: ParseError[] }> {
    let text: string;
    try {
      // fatal: a binary file or a legacy encoding fails here instead of becoming mojibake.
      text = new TextDecoder('utf-8', { fatal: true }).decode(file);
    } catch {
      throw new BadRequestException('The file is not UTF-8 text');
    }
    const source = sourceGiven ?? detectSource(text);
    if (!source)
      throw new UnprocessableEntityException(
        'Unknown statement format: CSV exports from Monobank, Wise and Binance are supported',
      );
    const parsed = PARSERS[source](text, options);
    const errors = [...parsed.errors];

    // Wise and Binance give no UAH amount: price those rows at the booking day's NBU rate.
    const unpriced = parsed.rows.filter((r) => r.amountUahMinor === null);
    const converted = await this.rates.toUah(unpriced);
    const uah = new Map(unpriced.map((r, i) => [r, converted[i]]));

    const rows: ReadyRow[] = [];
    for (const r of parsed.rows) {
      const conversion = uah.get(r);
      let amountUahMinor = r.amountUahMinor;
      if (conversion?.ok === false) {
        errors.push({ line: r.line, reason: conversion.reason });
        continue;
      }
      if (conversion?.ok) amountUahMinor = conversion.amountUahMinor;
      if (amountUahMinor === null) continue; // unreachable: every null row was converted
      rows.push({ ...r, amountUahMinor, importHash: rowHash(source, r) });
    }
    errors.sort((a, b) => a.line - b.line);
    return { source, rows, errors };
  }
}
