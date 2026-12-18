import { execSync } from 'node:child_process';
import { join } from 'node:path';

/**
 * Runs once, in the main Vitest process, before the integration tests:
 * 1. Points DATABASE_URL at the test database. Test workers start after this and inherit it.
 * 2. Creates that database if needed and applies the committed migrations, the same way
 *    production does (`migrate deploy`, not `migrate dev`).
 */
export default function setup(): void {
  const url =
    process.env['TEST_DATABASE_URL'] ??
    'postgresql://ledger:ledger@localhost:5432/ledger_test?schema=public';

  // Tests TRUNCATE tables: a typo in TEST_DATABASE_URL must never wipe the dev database.
  const databaseName = new URL(url).pathname.slice(1);
  if (!databaseName.endsWith('_test')) {
    throw new Error(
      `Refusing to run integration tests against "${databaseName}": the name must end in _test`,
    );
  }
  process.env['DATABASE_URL'] = url;

  execSync('npx prisma migrate deploy', {
    cwd: join(import.meta.dirname, '../../..'), // workspace root, where prisma.config.ts lives
    stdio: 'inherit',
  });
}
