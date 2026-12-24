import type {
  ApiErrorCode,
  ApiErrorParams,
  ImportLineError,
} from '@ledger-ai/shared/models';
import { FORMAT_LABELS } from '../../shared/labels';
import { fieldLabel } from './field-labels';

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
  /** For dates inside the text (see intlLocale). */
  locale = 'en-GB',
): string {
  switch (code) {
    case 'invalid-request':
      return invalidRequest(params);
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
    case 'rates-unavailable':
      return $localize`NBU exchange rates are unavailable right now. Please try again in a few minutes.`;
    case 'no-exchange-rate':
      return $localize`There is no NBU exchange rate for this currency and date yet. Pick another date or try again later.`;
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
    case 'nothing-to-import': {
      const first = params.firstError;
      if (!first)
        return $localize`Nothing to import: the file has no rows that could be read.`;
      const why = importLineErrorText(first, locale);
      return $localize`Nothing to import: no row could be read. Line ${first.line}:line:: ${why}:reason:`;
    }
    case 'only-cash-deletable':
      return $localize`Only cash transactions can be deleted.`;
    case 'rule-changes-nothing':
      return $localize`A rule must set a category, mark an own transfer, or both.`;
    case 'wallet-name-taken':
      return $localize`You already have a wallet with this name.`;
  }
}

function invalidRequest({ fields = [] }: ApiErrorParams): string {
  const labels = [
    ...new Set(fields.map(fieldLabel).filter((l): l is string => l !== null)),
  ];
  if (labels.length === 0)
    return $localize`Some data in the request is invalid. Reload the page and try again.`;
  const list = labels.join(', ');
  return $localize`Check these fields: ${list}:fields:.`;
}

function columnsMissing({ format, columns = [] }: ApiErrorParams): string {
  const list = columns.map((c) => `"${c}"`).join(', ');
  if (!format)
    return $localize`Some expected columns are missing: ${list}:columns:.`;
  const label = FORMAT_LABELS[format];
  const bank = BANK[format];
  return $localize`This looks like a ${label}:format:, but expected columns are missing: ${list}:columns:. ${bank}:bank: may have changed its export format.`;
}

/**
 * Why one line of a statement could not be read, in the app's language. Like apiErrorText, a
 * `switch` over the shared union, so a new code without a text fails the build.
 */
export function importLineErrorText(
  { code, params = {} }: ImportLineError,
  locale = 'en-GB',
): string {
  switch (code) {
    case 'empty-file':
      return $localize`the file is empty`;
    case 'not-a-header': {
      const label = params.format ? FORMAT_LABELS[params.format] : null;
      return label
        ? $localize`the first line is not the header of a ${label}:format:`
        : $localize`the first line is not a statement header`;
    }
    case 'invalid-card-currency':
      return $localize`the card currency in the header is not recognized`;
    case 'column-count':
      return $localize`expected ${params.expected}:expected: columns, found ${params.got}:got:`;
    case 'invalid-date':
      return $localize`invalid date`;
    case 'invalid-amount':
      return $localize`invalid amount`;
    case 'invalid-currency':
      return $localize`invalid currency`;
    case 'invalid-balance':
      return $localize`invalid balance`;
    case 'invalid-fee':
      return $localize`invalid fee`;
    case 'invalid-mcc':
      return $localize`invalid MCC (merchant category code)`;
    case 'invalid-transfer-id':
      return $localize`invalid Wise transaction ID`;
    case 'invalid-order-number':
      return $localize`invalid order number`;
    case 'duplicate-order-number':
      return $localize`the order number repeats an earlier line`;
    case 'invalid-coin':
      return $localize`invalid coin`;
    case 'invalid-asset':
      return $localize`invalid asset`;
    case 'invalid-fiat-currency':
      return $localize`invalid fiat currency`;
    case 'unsupported-operation':
      return $localize`this Binance operation is not supported`;
    case 'unsupported-order-type':
      return $localize`this order type is not supported`;
    case 'amount-too-small':
      return $localize`the amount is below 0.01`;
    case 'nbu-rate-not-published': {
      const day = params.day ? formatDay(params.day, locale) : '';
      return $localize`the NBU has not published the rate for ${day}:day: yet, try again later`;
    }
    case 'nbu-no-rate':
      return $localize`the NBU publishes no rate for ${params.currency ?? ''}:currency:`;
  }
}

/** A Kyiv calendar day (YYYY-MM-DD) as the language writes it: "20 Dec 2026", "20 груд. 2026 р.". */
function formatDay(day: string, locale: string): string {
  const date = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}
