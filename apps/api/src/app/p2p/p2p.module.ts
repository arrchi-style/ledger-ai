import { Module } from '@nestjs/common';
import { TransactionsModule } from '../transactions/transactions.module';
import { P2pMatcher } from './p2p-matcher';
import { P2pOrdersRepository } from './p2p-orders.repository';
import { PrismaP2pOrdersRepository } from './prisma-p2p-orders.repository';

@Module({
  imports: [TransactionsModule],
  providers: [
    P2pMatcher,
    { provide: P2pOrdersRepository, useClass: PrismaP2pOrdersRepository },
  ],
  exports: [P2pMatcher, P2pOrdersRepository],
})
export class P2pModule {}
