import {
  IMPORT_FORMAT_INFO,
  type ApiErrorCode,
  type ApiErrorParams,
  type ImportFormat,
} from '@ledger-ai/shared/models';
import { checkBinanceHeader } from './binance';
import { checkBinanceP2pHeader } from './binance-p2p';
import { parseCsv } from './csv';
import type { HeaderCheck } from './header-check';
import { checkMonobankHeader } from './monobank';
import { checkWiseHeader } from './wise';

const CHECKS: readonly [
  ImportFormat,
  (header: readonly string[]) => HeaderCheck,
][] = [
  ['monobank', checkMonobankHeader],
  ['wise', checkWiseHeader],
  ['binance', checkBinanceHeader],
  ['binance-p2p', checkBinanceP2pHeader],
];

export const SUPPORTED_FORMATS =
  'CSV exports from Monobank, Wise and Binance (transaction history, P2P orders) are supported';

/** At least this share of a format's columns present: "looks like" that bank. */
const LOOKS_LIKE = 0.5;

export type Detection =
  | { readonly source: ImportFormat }
  | {
      readonly source?: undefined;
      /** For the client to say in its language; `reason` is the same in English. */
      readonly code: ApiErrorCode;
      readonly reason: string;
      readonly params?: ApiErrorParams;
    };

/**
 * Which bank's export this is, from its header row alone: the formats share no column names,
 * so at most one matches. Only the start of the file is read: a header is a few hundred
 * bytes, and a cut-off record after it does not matter here.
 *
 * When none matches, the reason says which bank the file resembles and which of that bank's
 * columns are missing: what to look at when a bank changes its export. It names only the
 * columns we expect, never anything from the file.
 */
export function detect(text: string): Detection {
  const header = parseCsv(text.slice(0, 8192))[0]?.fields;
  if (!header)
    return { code: 'empty-file', reason: `Empty file: ${SUPPORTED_FORMATS}` };
  const checks = CHECKS.map(([source, check]) => ({
    source,
    ...check(header),
  }));
  const complete = checks.filter((c) => c.missing.length === 0);
  if (complete.length === 1) return { source: complete[0].source };
  if (complete.length > 1)
    return {
      code: 'ambiguous-format',
      reason: `Ambiguous statement format: ${SUPPORTED_FORMATS}`,
    };

  const closest = checks
    .map((c) => ({ ...c, share: (c.required - c.missing.length) / c.required }))
    .sort((a, b) => b.share - a.share)[0];
  if (closest.share < LOOKS_LIKE)
    return {
      code: 'unknown-format',
      reason: `Unknown statement format: ${SUPPORTED_FORMATS}`,
    };
  const { label, bank } = IMPORT_FORMAT_INFO[closest.source];
  const missing = closest.missing.map((m) => `"${m}"`).join(', ');
  return {
    code: 'format-columns-missing',
    params: { format: closest.source, columns: closest.missing },
    reason:
      `This looks like a ${label}, but ${closest.missing.length === 1 ? 'a column is' : 'columns are'} missing: ${missing}. ` +
      `${bank} may have changed its export format.`,
  };
}

/** The format, or undefined when the header matches none (or more than one). */
export function detectSource(text: string): ImportFormat | undefined {
  return detect(text).source;
}
