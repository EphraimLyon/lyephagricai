import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.spec.ts'],
    environment: 'node',
    // Load our workspace packages with plain Node (they are CommonJS builds).
    server: { deps: { external: [/packages[\\/](database|shared)/] } },
  },
});