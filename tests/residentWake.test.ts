import { expect, it, vi } from 'vitest'

/**
 * Two cards queued in the same instant both reach the resident a test put in
 * place of the real one (loadResident in server/actions.ts). Imported call by
 * call, the second woke the real resident and its runner, which logged after
 * the test had ended and failed the whole run now and then.
 */

const wake = vi.hoisted(() => vi.fn())
vi.mock('../server/db/persist.ts', async (importOriginal) =>
  Object.fromEntries(
    Object.entries(await importOriginal<Record<string, unknown>>()).map(([key, value]) => [
      key,
      typeof value === 'function' ? async () => undefined : value,
    ]),
  ),
)
vi.mock('../server/resident.ts', () => ({ onFeedback: wake, onCardStopped: () => {} }))

const actions = await import('../server/actions.ts')
const { store } = await import('../server/store.ts')

it('wakes the replaced resident for each of two cards queued at once', async () => {
  const canvasId = store.createCanvas('wake', 'ann').id
  actions.addQueuedCard(canvasId, 'One', 'Ann', undefined, [], 'ann')
  actions.addQueuedCard(canvasId, 'Two', 'Ann', undefined, [], 'ann')
  await vi.waitFor(() => expect(wake.mock.calls).toEqual([[canvasId], [canvasId]]))
})
