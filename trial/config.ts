/* The three passes of play.sh, on the suite's own rig. This folder is trial/, at the root of the repository. */
import { mergeConfig, defineConfig } from 'vitest/config'
import base from '../vite.config.ts'

const { projects: _, ...test } = base.test!
const out = process.env.OUT!
const pass = (name: string, on: string, include: string[]) => ({
  extends: true as const,
  test: { name, include, env: { STRANGER_ON: on, STRANGER_LOG: `${out}/${name}.stranger` } },
})
export default mergeConfig(
  { ...base, test },
  defineConfig({
    test: {
      projects: [
        pass('before4', '127.0.0.1', ['tests/strangerBefore4-*.test.ts']),
        pass('before6', '::1', ['tests/strangerBefore6-*.test.ts']),
        pass('after', '127.0.0.1,::1', process.env.ALL!.split(' ').map((name) => `tests/${name}.test.ts`)),
      ],
    },
  }),
)
