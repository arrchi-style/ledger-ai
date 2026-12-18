import {
  BadRequestException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import type {
  ImportPreview,
  ImportResult,
  ImportSource,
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
    const existing = await this.repository.existingImportHashes(
      userId,
      parsed.rows.map((r) => r.importHash),
    );
    const seen = new Set<string>();
    const rows = parsed.rows.map((r) => {
      const duplicate = existing.has(r.importHash) || seen.has(r.importHash);
      seen.add(r.importHash);
      return {
        line: r.line,
        bookedAt: r.bookedAt,
        description: r.description,
        amount: r.amount,
        amountUahMinor: r.amountUahMinor,
        category: r.category,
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
    const inserted = await this.repository.createImported(
      userId,
      rows.map<ImportedTransaction>((r) => ({
        source,
        bookedAt: r.bookedAt,
        description: r.description,
        amount: r.amount,
        amountUahMinor: r.amountUahMinor,
        category: r.category,
        // Own transfers need a description rule per bank: until then the user marks them.
        isTransfer: false,
        mcc: r.mcc,
        importHash: r.importHash,
      })),
    );
    return { inserted, duplicates: rows.length - inserted, errors };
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
