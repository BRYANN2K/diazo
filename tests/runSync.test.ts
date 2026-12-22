// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from 'vitest'
import type { Run, RunPage } from '../shared/runs'

/* The rows a client reads over REST while the room keeps telling it
   (src/lib/runSync.ts): whichever arrives last, the newest one stays. */

const calls = vi.hoisted(() => ({ getRun: vi.fn() }))
vi.mock('../src/lib/api', () => ({ api: calls }))

const { useStore } = await import('../src/lib/store')
const { receiveRuns } = await import('../src/lib/runSync')

const running: Run = {
  id: 'r1',
  canvasId: 'c',
  kind: 'chat',
  agent: 'Diazo',
  owner: { name: 'Ann' },
  state: 'running',
  title: 'Pricing',
  frameIds: [],
  attempt: 1,
  tokensIn: 0,
  tokensOut: 0,
  createdAt: 1,
}
const row = () => useStore.getState().runs[0]

/** The REST read of the run, answered when the test says so. */
let answer: (page: RunPage) => void
beforeEach(() => {
  calls.getRun.mockImplementation(() => new Promise<RunPage>((resolve) => (answer = resolve)))
  receiveRuns('c', [running])
})

it('keeps what the room said while the read was on its way', async () => {
  useStore.getState().upsertRun({ ...running, state: 'needs_review' })
  answer({ run: running, events: [] })
  await vi.waitFor(() => expect(calls.getRun.mock.results).toHaveLength(1))
  await new Promise((resolve) => setTimeout(resolve))
  expect(row()?.state).toBe('needs_review')
})

it('takes the row it reads when the room said nothing meanwhile', async () => {
  answer({ run: { ...running, state: 'needs_input' }, events: [] })
  await vi.waitFor(() => expect(row()?.state).toBe('needs_input'))
})
