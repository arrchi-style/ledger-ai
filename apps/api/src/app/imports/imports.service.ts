import {
  BadRequestException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  applyRules,
  type ImportPreview,
  type ImportResult,
  type ImportSource,
  type TransactionRule,
} from '@ledger-ai/shared/models';
import {
  ImportedTransaction,
  TransactionsRepository,
} from '../transactions/transactions.repository';
import { parseMonobankCsv } from './parsers/monobank';
import type { ParseResult } from './parsers/parsed-row';
import { rowHash } from './parsers/row-hash';

const PARSERS: Readonly<Record<ImportSource, (text: string) => ParseResult>> = {
  monobank: parseMonobankCsv,
};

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
  constructor(private readonly repository: TransactionsRepository) {}

  async preview(
    userId: string,
    source: ImportSource,
    file: Buffer,
  ): Promise<ImportPreview> {
    const parsed = this.parse(source, file);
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
        { ...r, isTransfer: false },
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
    source: ImportSource,
    file: Buffer,
  ): Promise<ImportResult> {
    const { rows, errors } = this.parse(source, file);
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
            // The MCC cannot tell an own transfer from paying a person: only a rule can.
            isTransfer: false,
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

  private parse(source: ImportSource, file: Buffer) {
    let text: string;
    try {
      // fatal: a binary file or a legacy encoding fails here instead of becoming mojibake.
      text = new TextDecoder('utf-8', { fatal: true }).decode(file);
    } catch {
      throw new BadRequestException('The file is not UTF-8 text');
    }
    const { rows, errors } = PARSERS[source](text);
    return {
      errors,
      rows: rows.map((r) => ({ ...r, importHash: rowHash(source, r) })),
    };
  }
}
