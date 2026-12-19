import type { ImportSource } from '@ledger-ai/shared/models';
import { isBinanceHeader } from './binance';
import { parseCsv } from './csv';
import { isMonobankHeader } from './monobank';
import { isWiseHeader } from './wise';

const RECOGNIZERS: readonly [
  ImportSource,
  (header: readonly string[]) => boolean,
][] = [
  ['monobank', isMonobankHeader],
  ['wise', isWiseHeader],
  ['binance', isBinanceHeader],
];

/**
 * Which bank's export this is, from its header row alone: the three formats share no column
 * names, so at most one matches. Undefined for anything else. Only the start of the file is
 * read: a header is a few hundred bytes, and a cut-off record after it does not matter here.
 */
export function detectSource(text: string): ImportSource | undefined {
  const header = parseCsv(text.slice(0, 8192))[0]?.fields;
  if (!header) return undefined;
  const matches = RECOGNIZERS.filter(([, recognizes]) => recognizes(header));
  return matches.length === 1 ? matches[0][0] : undefined;
}
