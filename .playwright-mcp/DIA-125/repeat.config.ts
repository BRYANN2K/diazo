/* Plays the file FILE TIMES times, each in a process of its own, over one migrated template. */
import { defineConfig } from 'vitest/config'
const { FILE = 'tests/harness.test.ts', TIMES = '1' } = process.env
export default defineConfig({
  test: {
    setupFiles: ['tests/setup.ts'],
    globalSetup: ['.playwright-mcp/DIA-125/setup.ts'],
    hookTimeout: 30_000,
    projects: Array.from({ length: Number(TIMES) }, (_, i) => ({
      extends: true as const,
      test: { name: `time-${i + 1}`, include: [FILE] },
    })),
  },
})
