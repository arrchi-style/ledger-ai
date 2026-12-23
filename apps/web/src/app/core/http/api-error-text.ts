import type { ApiErrorCode, ApiErrorParams } from '@ledger-ai/shared/models';
import { FORMAT_LABELS } from '../../shared/labels';

/** The bank in "… may have changed its export format": a name, the same in every language. */
const BANK = {
  monobank: 'Monobank',
  wise: 'Wise',
  binance: 'Binance',
  'binance-p2p': 'Binance',
} as const;

/**
 * The text for an error code from the API, in the app's language. A `switch` over the shared
 * union: a code added to the API without a text here fails the build.
 */
export function apiErrorText(
  code: ApiErrorCode,
  params: ApiErrorParams = {},
): string {
  switch (code) {
    case 'email-not-verified':
      return $localize`Confirm your email first: open the link we sent you.`;
    case 'invalid-verification-link':
      return $localize`This confirmation link is invalid or has expired. Ask for a new one below.`;
    case 'invalid-reset-link':
      return $localize`This reset link is invalid, expired or already used. Ask for a new one.`;
    case 'wrong-confirmation':
      return $localize`The confirmation does not match.`;
    case 'registration-closed':
      return $localize`Sign-up is closed for now. Try the demo instead.`;
    case 'captcha-failed':
      return $localize`The robot check did not pass. Wait for it to finish and try again.`;
    case 'captcha-unavailable':
      return $localize`Could not run the robot check. Please try again in a minute.`;
    case 'demo-read-only':
      return $localize`The demo is read-only. Sign up to import your own statements.`;
    case 'rate-limited':
      return $localize`Too many attempts. Wait a minute and try again.`;
    case 'file-not-utf8':
      return $localize`This file is not a CSV text file. Export the statement as CSV and try again.`;
    case 'empty-file':
      return $localize`The file is empty.`;
    case 'unknown-format':
      return $localize`Unknown file format. CSV exports from Monobank, Wise and Binance (transaction history, P2P orders) are supported.`;
    case 'ambiguous-format':
      return $localize`Could not tell which bank this file is from.`;
    case 'format-columns-missing':
      return columnsMissing(params);
    case 'nothing-to-import':
      return params.line === undefined
        ? $localize`Nothing to import: the file has no rows that could be read.`
        : $localize`Nothing to import: no row could be read (the first problem is on line ${params.line}:line:).`;
    case 'only-cash-deletable':
      return $localize`Only cash transactions can be deleted.`;
    case 'rule-changes-nothing':
      return $localize`A rule must set a category, mark an own transfer, or both.`;
  }
}

function columnsMissing({ format, columns = [] }: ApiErrorParams): string {
  const list = columns.map((c) => `"${c}"`).join(', ');
  if (!format)
    return $localize`Some expected columns are missing: ${list}:columns:.`;
  const label = FORMAT_LABELS[format];
  const bank = BANK[format];
  return $localize`This looks like a ${label}:format:, but expected columns are missing: ${list}:columns:. ${bank}:bank: may have changed its export format.`;
}
