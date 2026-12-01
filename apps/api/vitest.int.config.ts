import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';

try {
  process.loadEnvFile(resolve(process.cwd(), '.env.test'));
} catch {
  // No .env.test: the tests will say what is missing.
}

export default defineConfig({
  test: {
    include: ['test/**/*.int.spec.ts'],
    environment: 'node',
    fileParallelism: false, // all test files share one database, so run them one at a time
    testTimeout: 30_000,
    hookTimeout: 30_000,
    env: { TEST_DATABASE_URL: process.env.TEST_DATABASE_URL ?? '' },
    server: { deps: { external: [/packages[\\/](database|shared)/] } },
  },
});