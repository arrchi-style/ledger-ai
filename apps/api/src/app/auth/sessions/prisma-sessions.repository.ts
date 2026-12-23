import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  type NewSession,
  type Rotation,
  type Session,
  SessionsRepository,
} from './sessions.repository';

const columns = {
  id: true,
  userId: true,
  tokenHash: true,
  previousHash: true,
  rotatedAt: true,
  expiresAt: true,
} as const;

@Injectable()
export class PrismaSessionsRepository extends SessionsRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  create(session: NewSession): Promise<Session> {
    return this.prisma.session.create({ data: session, select: columns });
  }

  findById(id: string): Promise<Session | null> {
    return this.prisma.session.findUnique({ where: { id }, select: columns });
  }

  async rotate(id: string, rotation: Rotation): Promise<boolean> {
    // The hash in WHERE makes it a compare-and-set: a parallel refresh updates 0 rows.
    const { count } = await this.prisma.session.updateMany({
      where: { id, tokenHash: rotation.fromHash },
      data: {
        tokenHash: rotation.toHash,
        previousHash: rotation.fromHash,
        rotatedAt: rotation.at,
        expiresAt: rotation.expiresAt,
      },
    });
    return count === 1;
  }

  async delete(id: string): Promise<void> {
    await this.prisma.session.deleteMany({ where: { id } });
  }

  async deleteExpired(userId: string, now: Date): Promise<void> {
    await this.prisma.session.deleteMany({
      where: { userId, expiresAt: { lte: now } },
    });
  }

  async deleteAllForUser(userId: string): Promise<void> {
    await this.prisma.session.deleteMany({ where: { userId } });
  }
}
