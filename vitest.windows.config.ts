import { defineConfig } from 'vitest/config';
import base from './vitest.config.js';

// Read by the teamai/windows-tests lint rule, so lint and Windows CI share one scope.
export const WINDOWS_TESTS = ['src/__tests__/example.test.ts'] as const;

export default defineConfig({
  ...base,
  test: { ...base.test, include: [...WINDOWS_TESTS], exclude: [] },
});
