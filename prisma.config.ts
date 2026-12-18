// Prisma 7 config: the database URL lives here, not in schema.prisma,
// and .env is not loaded automatically, hence dotenv.
import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'apps/api/prisma/schema.prisma',
  migrations: {
    path: 'apps/api/prisma/migrations',
    seed: 'tsx --tsconfig tsconfig.base.json apps/api/prisma/seed.ts',
  },
  datasource: {
    // Not env('DATABASE_URL'): that throws when unset, and `prisma generate` (postinstall in CI)
    // must work without a database. Commands that do need it (migrate, seed) fail on connect.
    url: process.env['DATABASE_URL'] ?? '',
  },
});
