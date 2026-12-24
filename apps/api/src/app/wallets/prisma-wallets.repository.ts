import { Injectable } from '@nestjs/common';
import type { Wallet } from '@ledger-ai/shared/models';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  NewWallet,
  WalletNameTakenError,
  WalletsRepository,
} from './wallets.repository';

const columns = { id: true, source: true, currency: true, name: true } as const;

/** P2002 on wallets can only be (user_id, name): the id is generated. */
function nameTaken(e: unknown): never {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
    throw new WalletNameTakenError();
  throw e;
}

@Injectable()
export class PrismaWalletsRepository extends WalletsRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  list(userId: string): Promise<Wallet[]> {
    return this.prisma.wallet.findMany({
      where: { userId },
      select: columns,
      orderBy: { name: 'asc' },
    });
  }

  findById(userId: string, id: string): Promise<Wallet | null> {
    return this.prisma.wallet.findFirst({
      where: { id, userId },
      select: columns,
    });
  }

  create(userId: string, wallet: NewWallet): Promise<Wallet> {
    return this.prisma.wallet
      .create({ data: { userId, ...wallet }, select: columns })
      .catch(nameTaken);
  }

  async rename(
    userId: string,
    id: string,
    name: string,
  ): Promise<Wallet | null> {
    // updateMany: the user_id filter in the same statement, so another user's id changes nothing.
    const { count } = await this.prisma.wallet
      .updateMany({ where: { id, userId }, data: { name } })
      .catch(nameTaken);
    return count > 0 ? this.findById(userId, id) : null;
  }

  async delete(userId: string, id: string): Promise<boolean> {
    // The rows' wallet_id goes to NULL in the database (ON DELETE SET NULL).
    const { count } = await this.prisma.wallet.deleteMany({
      where: { id, userId },
    });
    return count > 0;
  }
}
