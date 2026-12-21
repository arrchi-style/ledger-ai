import type { Locale } from '@ledger-ai/shared/models';
import { randomUUID } from 'node:crypto';
import type { NewUser, User } from './user';
import { UserExistsError, UsersRepository } from './users.repository';

/** For unit tests of the auth rules. */
export class InMemoryUsersRepository extends UsersRepository {
  constructor(private users: User[] = []) {
    super();
  }

  async findById(id: string) {
    return this.users.find((u) => u.id === id) ?? null;
  }

  async findByEmail(email: string) {
    return this.users.find((u) => u.email === email) ?? null;
  }

  async findByGoogleSub(sub: string) {
    return this.users.find((u) => u.googleSub === sub) ?? null;
  }

  async findDemo() {
    return this.users.find((u) => u.isDemo) ?? null;
  }

  async create(user: NewUser): Promise<User> {
    if (
      this.users.some(
        (u) =>
          u.email === user.email ||
          (user.googleSub && u.googleSub === user.googleSub),
      )
    )
      throw new UserExistsError();
    const created: User = {
      id: randomUUID(),
      email: user.email,
      passwordHash: user.passwordHash ?? null,
      googleSub: user.googleSub ?? null,
      isDemo: false,
      emailVerifiedAt: user.emailVerifiedAt ?? null,
    };
    this.users.push(created);
    return created;
  }

  async setLocale(id: string, locale: Locale): Promise<void> {
    this.users = this.users.map((u) => (u.id === id ? { ...u, locale } : u));
  }

  linkGoogle(id: string, sub: string): Promise<User> {
    return this.update(id, { googleSub: sub });
  }

  markEmailVerified(id: string): Promise<User> {
    return this.update(id, { emailVerifiedAt: new Date() });
  }

  setPasswordHash(id: string, passwordHash: string | null): Promise<User> {
    return this.update(id, { passwordHash });
  }

  private async update(id: string, changes: Partial<User>): Promise<User> {
    const user = await this.findById(id);
    if (!user) throw new Error('No such user');
    const updated = { ...user, ...changes };
    this.users = this.users.map((u) => (u.id === id ? updated : u));
    return updated;
  }
}
