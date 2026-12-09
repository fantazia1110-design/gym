import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const here = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@shared': path.join(here, 'src/shared'),
    },
  },
  test: {
    name: 'node',
    environment: 'node',
    include: [
      'tests/unit/**/*.test.ts',
      'tests/integration/**/*.test.ts',
      'tests/db/**/*.test.ts',
      'tests/security/**/*.test.ts',
      'tests/backup/**/*.test.ts',
      'tests/offline/**/*.test.ts',
    ],
    setupFiles: ['tests/setup-node.ts'],
    pool: 'forks',
    testTimeout: 30_000,
    hookTimeout: 30_000,
    reporters: ['default'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary', 'html'],
      reportsDirectory: 'coverage/node',
      include: ['src/domain/**/*.ts', 'src/security/**/*.ts', 'src/application/**/*.ts', 'src/db/**/*.ts'],
    },
  },
});
