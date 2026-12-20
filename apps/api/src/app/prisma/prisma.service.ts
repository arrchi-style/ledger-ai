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
    // A Vercel function instance serves one request at a time and many instances can run at
    // once: a few connections each keep the total under the database's limit (Neon's URL goes
    // through its pooler anyway).
    const max = process.env['VERCEL'] ? 3 : undefined;
    super({ adapter: new PrismaPg({ connectionString, max }) });
  }

  /** Connect eagerly so a wrong DATABASE_URL fails at startup, not on the first request. */
  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
