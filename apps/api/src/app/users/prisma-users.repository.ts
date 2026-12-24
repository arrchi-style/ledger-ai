import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { isLocale, type Locale } from '@ledger-ai/shared/models';
import { PrismaService } from '../prisma/prisma.service';
import type { NewUser, OAuthLink, User } from './user';
import { UserExistsError, UsersRepository } from './users.repository';

const columns = {
  id: true,
  email: true,
  passwordHash: true,
  isDemo: true,
  emailVerifiedAt: true,
  locale: true,
  timeZone: true,
  name: true,
} as const;

type Row = Omit<User, 'locale'> & { locale: string | null };

/** The column is TEXT with a CHECK, so anything else is not expected; read it as "not picked". */
const toUser = (row: Row): User => ({
  ...row,
  locale: isLocale(row.locale) ? row.locale : null,
});
const toUserOrNull = (row: Row | null): User | null => row && toUser(row);

@Injectable()
export class PrismaUsersRepository extends UsersRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  findById(id: string): Promise<User | null> {
    return this.prisma.user
      .findUnique({ where: { id }, select: columns })
      .then(toUserOrNull);
  }

  findByEmail(email: string): Promise<User | null> {
    return this.prisma.user
      .findUnique({ where: { email }, select: columns })
      .then(toUserOrNull);
  }

  findByOAuth({ provider, subject }: OAuthLink): Promise<User | null> {
    return this.prisma.oAuthAccount
      .findUnique({
        where: { provider_subject: { provider, subject } },
        select: { user: { select: columns } },
      })
      .then((row) => toUserOrNull(row?.user ?? null));
  }

  findDemo(): Promise<User | null> {
    return this.prisma.user
      .findFirst({ where: { isDemo: true }, select: columns })
      .then(toUserOrNull);
  }

  async create({ oauth, ...user }: NewUser): Promise<User> {
    try {
      return toUser(
        await this.prisma.user.create({
          // One statement: the user and their provider account exist together or not at all.
          data: { ...user, ...(oauth && { oauthAccounts: { create: oauth } }) },
          select: columns,
        }),
      );
    } catch (e) {
      // P2002: unique constraint violation (email or provider account taken).
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      )
        throw new UserExistsError();
      throw e;
    }
  }

  async linkOAuth(userId: string, link: OAuthLink): Promise<void> {
    await this.prisma.oAuthAccount.create({ data: { ...link, userId } });
  }

  markEmailVerified(id: string): Promise<User> {
    return this.prisma.user
      .update({
        where: { id },
        data: { emailVerifiedAt: new Date() },
        select: columns,
      })
      .then(toUser);
  }

  setPasswordHash(id: string, passwordHash: string | null): Promise<User> {
    return this.prisma.user
      .update({ where: { id }, data: { passwordHash }, select: columns })
      .then(toUser);
  }

  async setLocale(id: string, locale: Locale): Promise<void> {
    await this.prisma.user.update({ where: { id }, data: { locale } });
  }

  async setTimeZone(id: string, timeZone: string): Promise<void> {
    await this.prisma.user.update({ where: { id }, data: { timeZone } });
  }

  setName(id: string, name: string): Promise<User> {
    return this.prisma.user
      .update({ where: { id }, data: { name }, select: columns })
      .then(toUser);
  }

  async hasOAuth(userId: string): Promise<boolean> {
    return (await this.prisma.oAuthAccount.count({ where: { userId } })) > 0;
  }

  async delete(id: string): Promise<void> {
    // deleteMany: a user already gone (a second tab) is not an error.
    await this.prisma.user.deleteMany({ where: { id, isDemo: false } });
  }
}
