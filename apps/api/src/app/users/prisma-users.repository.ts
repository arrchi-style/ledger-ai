import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { NewUser, User } from './user';
import { UserExistsError, UsersRepository } from './users.repository';

const columns = {
  id: true,
  email: true,
  passwordHash: true,
  googleSub: true,
  isDemo: true,
} as const;

@Injectable()
export class PrismaUsersRepository extends UsersRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  findById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id }, select: columns });
  }

  findByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { email }, select: columns });
  }

  findByGoogleSub(googleSub: string): Promise<User | null> {
    return this.prisma.user.findUnique({
      where: { googleSub },
      select: columns,
    });
  }

  findDemo(): Promise<User | null> {
    return this.prisma.user.findFirst({
      where: { isDemo: true },
      select: columns,
    });
  }

  async create(user: NewUser): Promise<User> {
    try {
      return await this.prisma.user.create({ data: user, select: columns });
    } catch (e) {
      // P2002: unique constraint violation (email or google_sub taken).
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      )
        throw new UserExistsError();
      throw e;
    }
  }

  linkGoogle(id: string, googleSub: string): Promise<User> {
    return this.prisma.user.update({
      where: { id },
      data: { googleSub },
      select: columns,
    });
  }
}
