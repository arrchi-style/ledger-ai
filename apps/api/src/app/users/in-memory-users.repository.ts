import type { Locale } from '@ledger-ai/shared/models';
import { randomUUID } from 'node:crypto';
import type { NewUser, OAuthLink, User } from './user';
import { UserExistsError, UsersRepository } from './users.repository';

/** For unit tests of the auth rules. */
export class InMemoryUsersRepository extends UsersRepository {
  /** Provider accounts, as `provider:subject` → user id. Public so tests can look. */
  readonly links = new Map<string, string>();

  constructor(private users: User[] = []) {
    super();
  }

  async findById(id: string) {
    return this.users.find((u) => u.id === id) ?? null;
  }

  async findByEmail(email: string) {
    return this.users.find((u) => u.email === email) ?? null;
  }

  async findByOAuth(link: OAuthLink) {
    const id = this.links.get(key(link));
    return id ? this.findById(id) : null;
  }

  async findDemo() {
    return this.users.find((u) => u.isDemo) ?? null;
  }

  async create(user: NewUser): Promise<User> {
    if (
      this.users.some((u) => u.email === user.email) ||
      (user.oauth && this.links.has(key(user.oauth)))
    )
      throw new UserExistsError();
    const created: User = {
      id: randomUUID(),
      email: user.email,
      passwordHash: user.passwordHash ?? null,
      isDemo: false,
      emailVerifiedAt: user.emailVerifiedAt ?? null,
      name: user.name ?? null,
    };
    this.users.push(created);
    if (user.oauth) this.links.set(key(user.oauth), created.id);
    return created;
  }

  async setLocale(id: string, locale: Locale): Promise<void> {
    this.users = this.users.map((u) => (u.id === id ? { ...u, locale } : u));
  }

  async setTimeZone(id: string, timeZone: string): Promise<void> {
    this.users = this.users.map((u) => (u.id === id ? { ...u, timeZone } : u));
  }

  async linkOAuth(id: string, link: OAuthLink): Promise<void> {
    if (this.links.has(key(link))) throw new UserExistsError();
    this.links.set(key(link), id);
  }

  markEmailVerified(id: string): Promise<User> {
    return this.update(id, { emailVerifiedAt: new Date() });
  }

  setPasswordHash(id: string, passwordHash: string | null): Promise<User> {
    return this.update(id, { passwordHash });
  }

  setName(id: string, name: string): Promise<User> {
    return this.update(id, { name });
  }

  async hasOAuth(id: string): Promise<boolean> {
    return [...this.links.values()].includes(id);
  }

  async delete(id: string): Promise<void> {
    this.users = this.users.filter((u) => u.id !== id);
    for (const [link, userId] of this.links)
      if (userId === id) this.links.delete(link);
  }

  private async update(id: string, changes: Partial<User>): Promise<User> {
    const user = await this.findById(id);
    if (!user) throw new Error('No such user');
    const updated = { ...user, ...changes };
    this.users = this.users.map((u) => (u.id === id ? updated : u));
    return updated;
  }
}

const key = ({ provider, subject }: OAuthLink) => `${provider}:${subject}`;
