import type { ImportFormat, ImportLineError } from './import';

/**
 * Why a request failed, for the client to turn into text in its own language. The English
 * `message` next to it is for logs, curl and API clients that know no codes.
 */
export const API_ERROR_CODES = [
  // Any request: a field failed the DTO's rules (params.fields names them)
  'invalid-request',
  // Accounts
  'email-not-verified',
  'invalid-verification-link',
  'invalid-reset-link',
  'wrong-confirmation',
  'registration-closed',
  'captcha-failed',
  'captcha-unavailable',
  'demo-read-only',
  'rate-limited',
  // Exchange rates
  'rates-unavailable',
  'no-exchange-rate',
  // Import
  'file-not-utf8',
  'empty-file',
  'unknown-format',
  'ambiguous-format',
  'format-columns-missing',
  'nothing-to-import',
  // Transactions and rules
  'only-cash-deletable',
  'rule-changes-nothing',
  // Wallets
  'wallet-name-taken',
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

/** Details some codes carry. Never values from the user's file: only what the API expects. */
export interface ApiErrorParams {
  /** `invalid-request`: the request fields that failed, as paths (`email`, `amount.currency`). */
  readonly fields?: readonly string[];
  /** `format-columns-missing`: the format the file resembles. */
  readonly format?: ImportFormat;
  /** `format-columns-missing`: the expected columns that are not there. */
  readonly columns?: readonly string[];
  /** `nothing-to-import`: the first line that could not be read, and why. */
  readonly firstError?: ImportLineError;
}

/** The body of an error response that carries a code. */
export interface ApiErrorBody {
  readonly statusCode: number;
  readonly code: ApiErrorCode;
  readonly message: string;
  readonly params?: ApiErrorParams;
}

/** NestJS sends an object passed to an exception as the response body, as is. */
export function apiErrorBody(
  statusCode: number,
  code: ApiErrorCode,
  message: string,
  params?: ApiErrorParams,
): ApiErrorBody {
  return params
    ? { statusCode, code, message, params }
    : { statusCode, code, message };
}

export function isApiErrorCode(value: unknown): value is ApiErrorCode {
  return (API_ERROR_CODES as readonly unknown[]).includes(value);
}
