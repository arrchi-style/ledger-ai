import type { Locale } from '@ledger-ai/shared/models';

export interface User {
  readonly id: string;
  /** Lowercased. */
  readonly email: string;
  readonly passwordHash: string | null;
  readonly googleSub: string | null;
  readonly isDemo: boolean;
  /** The language picked in the web app; null (or absent) until one is picked. */
  readonly locale?: Locale | null;
}

export interface NewUser {
  readonly email: string;
  readonly passwordHash?: string;
  readonly googleSub?: string;
}

/** The showcase account; the migration creates it with this id. */
export const DEMO_USER_ID = '00000000-0000-4000-8000-0000000de300';

export const normalizeEmail = (email: string) => email.trim().toLowerCase();
