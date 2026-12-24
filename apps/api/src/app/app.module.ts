import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { TransactionsModule } from './transactions/transactions.module';
import { AuthModule } from './auth/auth.module';
import { PrismaModule } from './prisma/prisma.module';
import { ImportsModule } from './imports/imports.module';
import { CronModule } from './cron/cron.module';
import { CategorizationModule } from './categorization/categorization.module';

@Module({
  imports: [
    PrismaModule,
    AuthModule,
    TransactionsModule,
    ImportsModule,
    CronModule,
    CategorizationModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
