/* Plays FILES (comma separated) TIMES times, each time in a process of its own, on the suite's own rig. */
import { defineConfig, mergeConfig } from 'vitest/config'
import base from '../../vite.config.ts'
const { FILES = '', TIMES = '1', SLOW_SEARCH } = process.env
const { projects: _, ...test } = base.test!
export default mergeConfig(
  { ...base, test },
  defineConfig({
    test: {
      ...(SLOW_SEARCH ? { setupFiles: ['.playwright-mcp/DIA-22/slowSearch.ts'] } : {}),
      projects: Array.from({ length: Number(TIMES) }, (_, i) => ({
        extends: true as const,
        test: { name: `time-${i + 1}`, include: FILES.split(',') },
      })),
    },
  }),
)
