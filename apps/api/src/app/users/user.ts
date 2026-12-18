export interface User {
  readonly id: string;
  /** Lowercased. */
  readonly email: string;
  readonly passwordHash: string | null;
  readonly googleSub: string | null;
  readonly isDemo: boolean;
}

export interface NewUser {
  readonly email: string;
  readonly passwordHash?: string;
  readonly googleSub?: string;
}

/** The showcase account; the migration creates it with this id. */
export const DEMO_USER_ID = '00000000-0000-4000-8000-0000000de300';

export const normalizeEmail = (email: string) => email.trim().toLowerCase();
