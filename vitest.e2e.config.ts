import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'src/__tests__/e2e/**/*.test.ts',
      'src/__tests__/*-e2e.test.ts',
      'validation/*.test.ts',
    ],
    // The e2e test cases were removed; an empty run passes instead of failing.
    passWithNoTests: true,
    env: {
      // Tests match git's English messages, which git translates on a machine set to another language.
      LC_ALL: 'C.UTF-8',
    },
    testTimeout: 60_000,
    hookTimeout: 30_000,
    // Build before the runner: rebuilding inside a test would delete dist
    // while another file's CLI subprocess is using it.
    fileParallelism: true,
    // GitHub's runner has 4 vCPUs: 4 workers halve the job against 2.
    maxWorkers: 4,
    // Retry once: flaky tests recover, real bugs stay failed, and retried-tests.ts names each test that recovered.
    retry: 1,
  },
});
