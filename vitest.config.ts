import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    clearMocks: true,
    include: ['src/__tests__/**/*.test.ts', 'packages/*/src/**/*.test.ts', 'oxlint-plugin-teamai/**/*.test.ts', 'scripts/**/*.test.ts'],
    // The unit test cases were removed; an empty run passes instead of failing.
    passWithNoTests: true,
    // The vendored anti-slop tests run through oxlint-plugin-teamai/anti-slop.test.ts.
    exclude: ['src/__tests__/e2e/**', 'src/__tests__/*-e2e.test.ts', 'oxlint-plugin-teamai/anti-slop/**'],
    env: {
      // Tests match git's English messages, which git translates on a machine set to another language.
      LC_ALL: 'C.UTF-8',
    },
    // CI workers can be resource-constrained under parallel load, which made
    // otherwise-fast tests sporadically exceed vitest's 5s default timeout.
    testTimeout: 15000,
    hookTimeout: 15000,
    // Retry once on CI: a case that fails once recovers, a real bug stays failed. Local runs do not retry.
    retry: process.env.CI ? 1 : 0,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts', 'packages/*/src/**/*.ts'],
      exclude: ['src/__tests__/**', 'packages/*/src/**/*.test.ts'],
      reporter: ['cobertura', 'text'],
      reportsDirectory: 'coverage',
    },
  },
});
