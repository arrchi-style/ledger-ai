import type { Locale } from '@ledger-ai/shared/models';
import type { NewUser, User } from './user';

/** Thrown by create() when the email (or Google account) is already registered. */
export class UserExistsError extends Error {
  constructor() {
    super('User already exists');
  }
}

export abstract class UsersRepository {
  abstract findById(id: string): Promise<User | null>;
  /** Expects a normalized (lowercased) email. */
  abstract findByEmail(email: string): Promise<User | null>;
  abstract findByGoogleSub(sub: string): Promise<User | null>;
  /** The unique index decides on duplicates, so two parallel sign-ups cannot both win. */
  abstract create(user: NewUser): Promise<User>;
  abstract linkGoogle(id: string, sub: string): Promise<User>;
  abstract markEmailVerified(id: string): Promise<User>;
  /** Null removes the password (an unconfirmed one, replaced by a provider sign-in). */
  abstract setPasswordHash(id: string, hash: string | null): Promise<User>;
  abstract findDemo(): Promise<User | null>;
  abstract setLocale(id: string, locale: Locale): Promise<void>;
}
