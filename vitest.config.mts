import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': resolve(import.meta.dirname, './src'),
      // Mock react-map-gl for tests - the package has module resolution issues
      'react-map-gl/maplibre': resolve(import.meta.dirname, './tests/__mocks__/react-map-gl.tsx'),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./tests/setup.ts'],
    // infra/: the pure parts of the CloudFront and Route 53 scripts.
    // tests/monitoring/: checkMapHealth, shared by the deploy check and the
    // canary (infra/monitoring/ has its own dependencies and tests).
    include: [
      'src/**/*.{test,spec}.{ts,tsx}',
      'infra/**/*.test.mjs',
      'tests/monitoring/**/*.test.ts',
    ],
    exclude: ['tests/e2e/**/*'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'lcov'],
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.{test,spec}.{ts,tsx}', 'src/vite-env.d.ts'],
    },
  },
});
