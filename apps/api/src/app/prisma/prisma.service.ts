import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/prisma/client';

/**
 * One PrismaClient (and one connection pool) per process, managed by Nest's lifecycle.
 * Prisma 7 talks to Postgres through a driver adapter: here node-postgres (`pg`).
 */
@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor() {
    const connectionString = process.env['DATABASE_URL'];
    if (!connectionString)
      throw new Error('DATABASE_URL is not set (see .env.example)');
    super({ adapter: new PrismaPg({ connectionString }) });
  }

  /** Connect eagerly so a wrong DATABASE_URL fails at startup, not on the first request. */
  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
