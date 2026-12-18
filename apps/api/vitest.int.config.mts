import { defineConfig } from 'vitest/config';

// Integration tests (*.int.spec.ts) against a real Postgres. Unit tests use vitest.config.mts.
export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/apps/api-int',
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    name: 'api-int',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['src/**/*.int.spec.ts'],
    // Sets DATABASE_URL to the *_test database and applies migrations.
    globalSetup: ['./test/int-global-setup.ts'],
    // One database: files must not truncate tables under each other.
    fileParallelism: false,
    reporters: ['default'],
  },
}));
