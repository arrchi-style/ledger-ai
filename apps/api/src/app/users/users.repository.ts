import type { Locale } from '@ledger-ai/shared/models';
import type { NewUser, OAuthLink, User } from './user';

/** Thrown by create() when the email (or provider account) is already registered. */
export class UserExistsError extends Error {
  constructor() {
    super('User already exists');
  }
}

export abstract class UsersRepository {
  abstract findById(id: string): Promise<User | null>;
  /** Expects a normalized (lowercased) email. */
  abstract findByEmail(email: string): Promise<User | null>;
  abstract findByOAuth(link: OAuthLink): Promise<User | null>;
  /** The unique index decides on duplicates, so two parallel sign-ups cannot both win. */
  abstract create(user: NewUser): Promise<User>;
  /** Adds a provider account to the user (one user may have several). */
  abstract linkOAuth(id: string, link: OAuthLink): Promise<void>;
  abstract markEmailVerified(id: string): Promise<User>;
  /** Null removes the password (an unconfirmed one, replaced by a provider sign-in). */
  abstract setPasswordHash(id: string, hash: string | null): Promise<User>;
  abstract findDemo(): Promise<User | null>;
  abstract setLocale(id: string, locale: Locale): Promise<void>;
  abstract setTimeZone(id: string, timeZone: string): Promise<void>;
  abstract setName(id: string, name: string): Promise<User>;
  /** Removes the user and, through ON DELETE CASCADE, every row that belongs to them. */
  abstract delete(id: string): Promise<void>;
  /** Whether a sign-in provider (Google, GitHub, LinkedIn) is linked to the user. */
  abstract hasOAuth(id: string): Promise<boolean>;
}
