import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: [
      'packages/core/src/__tests__/**/*.test.ts',
      'packages/llm/src/__tests__/**/*.test.ts',
      'packages/squads/src/__tests__/**/*.test.ts',
    ],
  },
});
