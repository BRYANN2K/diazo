/* Every search of a library is made ten times. */
import { vi } from 'vitest'
vi.mock('../../shared/librarySearch.ts', async (original) => {
  const real = await original<typeof import('../../shared/librarySearch.ts')>()
  const searchIndex: typeof real.searchIndex = (...args) => {
    for (let i = 1; i < 10; i++) real.searchIndex(...args)
    return real.searchIndex(...args)
  }
  return { ...real, searchIndex }
})
