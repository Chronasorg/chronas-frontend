import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // Synthesizing the stack bundles the canary with esbuild.
    testTimeout: 60_000,
  },
});
