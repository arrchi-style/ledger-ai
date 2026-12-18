import { createHash } from 'node:crypto';
import type { SourceId } from '@ledger-ai/shared/models';
import type { ParsedRow } from './parsed-row';

/**
 * Fingerprint of a statement row, stored in a unique column: re-importing an overlapping
 * statement inserts only the new rows. Statements have no transaction id, so the hash covers
 * everything that identifies the operation. The balance after the operation is what tells
 * two identical coffees in the same second apart.
 *
 * Category and transfer flags stay out: the user may change them, the row stays the same.
 */
export function rowHash(source: SourceId, row: ParsedRow): string {
  const key = [
    source,
    row.bookedAt,
    row.description,
    row.amount.amountMinor,
    row.amount.currency,
    row.amountUahMinor,
    row.balanceMinor ?? '',
  ].join('\u001f'); // unit separator: cannot appear in a CSV field by accident
  return createHash('sha256').update(key).digest('hex');
}
