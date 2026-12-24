import type { Locale } from '@ledger-ai/shared/models';

/** Sign-in providers; the database CHECK lists the same names. */
export const OAUTH_PROVIDERS = ['google', 'github', 'linkedin'] as const;
export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];

/** One provider account: its stable id there (`sub`, GitHub's numeric id), never the email. */
export interface OAuthLink {
  readonly provider: OAuthProvider;
  readonly subject: string;
}

export interface User {
  readonly id: string;
  /** Lowercased. */
  readonly email: string;
  readonly passwordHash: string | null;
  readonly isDemo: boolean;
  /** When the email was proven; null: a password sign-up not confirmed yet (cannot sign in). */
  readonly emailVerifiedAt: Date | null;
  /** The language picked in the web app; null (or absent) until one is picked. */
  readonly locale?: Locale | null;
  /** IANA zone whose calendar months the summaries use; null (or absent) until one is saved. */
  readonly timeZone?: string | null;
  /** The name to show, from the first sign-in provider that gave one; null (or absent): none. */
  readonly name?: string | null;
}

export interface NewUser {
  readonly email: string;
  readonly passwordHash?: string;
  /** The provider account the user signed up with. */
  readonly oauth?: OAuthLink;
  /** Set when the account comes from a provider that verified the email. */
  readonly emailVerifiedAt?: Date;
  readonly name?: string;
}

/** The showcase account; the migration creates it with this id. */
export const DEMO_USER_ID = '00000000-0000-4000-8000-0000000de300';

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

/** The longest name kept (the column has the same CHECK). */
export const NAME_MAX_LENGTH = 100;

/**
 * A provider's name as shown in the header: whitespace collapsed, cut to NAME_MAX_LENGTH;
 * undefined when there is none.
 */
export function displayName(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const name = raw.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX_LENGTH).trim();
  return name || undefined;
}
