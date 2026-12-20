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
    };
    this.users.push(created);
    return created;
  }

  async setLocale(id: string, locale: Locale): Promise<void> {
    this.users = this.users.map((u) => (u.id === id ? { ...u, locale } : u));
  }

  async linkGoogle(id: string, sub: string): Promise<User> {
    const user = await this.findById(id);
    if (!user) throw new Error('No such user');
    const linked = { ...user, googleSub: sub };
    this.users = this.users.map((u) => (u.id === id ? linked : u));
    return linked;
  }
}
