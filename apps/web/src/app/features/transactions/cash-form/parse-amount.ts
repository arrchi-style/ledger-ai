import { MAX_CASH_AMOUNT_MINOR } from '@ledger-ai/shared/models';

const AMOUNT = /^(\d+)(?:[.,](\d{1,2}))?$/;

/**
 * "1 234,5" or "1234.50" → 123450 minor units; null for anything else (a sign, three decimals,
 * zero, past the cap). Whole numbers only, never floats: 0.1 + 0.2 is not 0.3.
 */
export function parseAmountMinor(
  text: string,
  maxMinor = MAX_CASH_AMOUNT_MINOR,
): number | null {
  const match = AMOUNT.exec(text.replace(/[\s\u00a0]/g, ''));
  if (!match) return null;
  const minor =
    Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return minor > 0 && minor <= maxMinor ? minor : null;
}
