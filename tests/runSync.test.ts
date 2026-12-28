// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from 'vitest'
import type { Run, RunPage } from '../shared/runs'

/* The rows a client gets over REST while the room keeps telling it
   (src/lib/runSync.ts, src/lib/runAnswer.ts): whichever arrives last, the
   newest one stays. */

const calls = vi.hoisted(() => ({ getRun: vi.fn(), answerRun: vi.fn() }))
vi.mock('../src/lib/api', () => ({ api: calls }))

const { useStore } = await import('../src/lib/store')
const { receiveRuns } = await import('../src/lib/runSync')
const { answerRun } = await import('../src/lib/runAnswer')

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

it.each([
  ['keeps what the room said while the answer was on its way', 'running'],
  ['takes the row that comes back with the answer when the room said nothing meanwhile', undefined],
] as const)('%s', async (_, meanwhile) => {
  const s = useStore.getState()
  s.upsertRun({ ...running, state: 'needs_input' })
  let reply!: (answered: { run: Run }) => void
  calls.answerRun.mockReturnValue(new Promise((resolve) => (reply = resolve)))
  const answered = answerRun('r1', { option: 'Yearly' })
  if (meanwhile) s.upsertRun({ ...running, state: meanwhile })
  reply({ run: { ...running, state: 'queued' } })
  await answered
  expect(row()?.state).toBe(meanwhile ?? 'queued')
})
