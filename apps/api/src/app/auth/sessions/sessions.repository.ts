/** A signed-in device (see the `sessions` table). Hashes only, never a token itself. */
export interface Session {
  readonly id: string;
  readonly userId: string;
  readonly tokenHash: string;
  /** The hash before the last rotation, accepted for a short grace after `rotatedAt`. */
  readonly previousHash: string | null;
  readonly rotatedAt: Date | null;
  readonly expiresAt: Date;
}

export interface NewSession {
  readonly userId: string;
  readonly tokenHash: string;
  readonly expiresAt: Date;
}

export interface Rotation {
  /** The hash the caller saw: the rotation happens only if it is still current. */
  readonly fromHash: string;
  readonly toHash: string;
  readonly at: Date;
  readonly expiresAt: Date;
}

export abstract class SessionsRepository {
  abstract create(session: NewSession): Promise<Session>;
  abstract findById(id: string): Promise<Session | null>;
  /**
   * Replaces the token hash and keeps the old one as `previousHash`. False when the hash is no
   * longer `fromHash`: of two refreshes with the same token, exactly one rotates.
   */
  abstract rotate(id: string, rotation: Rotation): Promise<boolean>;
  abstract delete(id: string): Promise<void>;
  /** Housekeeping on each sign-in, so a user's forgotten devices do not pile up. */
  abstract deleteExpired(userId: string, now: Date): Promise<void>;
  /** Every device of the user, e.g. after a password reset. */
  abstract deleteAllForUser(userId: string): Promise<void>;
}
