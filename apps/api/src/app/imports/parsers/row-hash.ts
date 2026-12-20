import { createHash } from 'node:crypto';
import type { SourceId } from '@ledger-ai/shared/models';
import type { ParsedRow } from './parsed-row';

/**
 * Fingerprint of a statement row, stored in a unique column: re-importing an overlapping
 * statement inserts only the new rows. A Monobank statement has no transaction id, so the hash
 * covers everything that identifies the operation; the balance after the operation is what tells
 * two identical coffees in the same second apart. Wise gives an id: then the hash is just that.
 *
 * Category and transfer flags stay out: the user may change them, the row stays the same.
 */
export function rowHash(source: SourceId, row: ParsedRow): string {
  // A bank id is the better key: it survives the bank changing how it words a description.
  if (row.externalId !== undefined)
    return sha256([source, 'id', row.externalId].join('\u001f'));
  const key = [
    source,
    row.bookedAt,
    row.description,
    row.amount.amountMinor,
    row.amount.currency,
    row.amountUahMinor,
    row.balanceMinor ?? '',
    // Only for rows that have it (a USD or EUR card), so the hashes of every row imported
    // before stay the same.
    ...(row.priceIn ? [row.priceIn.amountMinor, row.priceIn.currency] : []),
  ].join('\u001f'); // unit separator: cannot appear in a CSV field by accident
  return sha256(key);
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}
