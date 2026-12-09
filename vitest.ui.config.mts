import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const here = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@shared': path.join(here, 'src/shared'),
      '@renderer': path.join(here, 'src/renderer/src'),
    },
  },
  test: {
    name: 'ui',
    environment: 'jsdom',
    include: ['tests/ui/**/*.test.ts', 'tests/ui/**/*.test.tsx'],
    setupFiles: ['tests/setup-ui.ts'],
    pool: 'forks',
    testTimeout: 15_000,
    reporters: ['default'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary', 'html'],
      reportsDirectory: 'coverage/ui',
      include: ['src/renderer/src/components/ui/**/*.tsx', 'src/shared/design-tokens/**/*.ts'],
    },
  },
});
