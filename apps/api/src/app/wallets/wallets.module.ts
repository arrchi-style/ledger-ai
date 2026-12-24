import { Module } from '@nestjs/common';
import { PrismaWalletsRepository } from './prisma-wallets.repository';
import { WalletsController } from './wallets.controller';
import { WalletsRepository } from './wallets.repository';
import { WalletsService } from './wallets.service';

@Module({
  controllers: [WalletsController],
  providers: [
    WalletsService,
    { provide: WalletsRepository, useClass: PrismaWalletsRepository },
  ],
  // Transactions and imports put rows in wallets and check whose wallet it is.
  exports: [WalletsService],
})
export class WalletsModule {}
