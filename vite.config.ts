import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative base so the same build works on GitHub Pages under any repo name.
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  test: {
    include: ['tests/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/.claude/**', '**/dist/**'],
    // Some tests fly thousands of landings or shots. On a busy machine they need more than the default 5 seconds.
    testTimeout: 30000,
  },
});
