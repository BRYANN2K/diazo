// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AskedState, Run } from '../shared/runs'
import type { Canvas, ElementComment } from '../shared/types'

/* The work of an agent on a comment, in the list and in its thread (src/components/AskRunLine.tsx):
   who may stop it, what a Stop leaves to read, and Ask again. */

const calls = vi.hoisted(() => ({ stopRun: vi.fn(async () => ({})), askAgent: vi.fn() }))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
vi.mock('../src/lib/auth', () => ({ authClient: { useSession: () => ({ data: { user: { id: 'ann' } } }) } }))
vi.mock('../src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/api')>()
  return { ...actual, api: { ...actual.api, ...calls } }
})

const { useStore } = await import('../src/lib/store')
const { AskRunLine } = await import('../src/components/AskRunLine')
const { RunComments } = await import('../src/components/runs/RunComments')
const { isAsked } = await import('../src/lib/askedRun')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const AGENT = 'Claude Code'
const MINUTE = 60_000
const comment = (id: string, extra: Partial<ElementComment> = {}): ElementComment => ({
  id,
  canvasId: 'c',
  from: 'Ann',
  text: `Words of ${id}`,
  at: 1,
  snippet: '',
  ...extra,
})
const taken = (id: string) =>
  comment(id, { reviewId: 'ask-1', forAgent: true, targetAgent: AGENT, claimedBy: AGENT, claimedAt: 2 })
const run = (extra: Partial<Run> = {}, states: Record<string, AskedState> = { one: 'on', two: 'next' }): Run => ({
  id: 'r1',
  canvasId: 'c',
  kind: 'review',
  agent: AGENT,
  owner: { userId: 'ann', name: 'Ann' },
  state: 'running',
  title: '2 comments',
  frameIds: [],
  attempt: 1,
  tokensIn: 0,
  tokensOut: 0,
  createdAt: 1,
  startedAt: 1_000,
  asked: { id: 'ask-1', comments: Object.entries(states).map(([id, is]) => ({ id, label: `Kept ${id}`, is })) },
  ...extra,
})
const stopped = (extra: Partial<Run> = {}, changed = false): Run => {
  const base = run({ state: 'stopped', endedAt: 1_000 + 2 * MINUTE + 5_000, ...extra })
  return { ...base, asked: { ...base.asked!, stopped: { by: 'Noé', changed } } }
}

let container: HTMLDivElement
let root: Root
const see = (comments: ElementComment[], runs: Run[], role: 'edit' | 'comment' | 'view' = 'edit') =>
  act(async () => {
    useStore.setState({ canvas: { id: 'c', role, frames: [] } as unknown as Canvas, comments, runs, notice: null })
    root.render(<AskRunLine comment={comments[0]!}>Claude Code is on it</AskRunLine>)
  })
const button = (what: 'stop' | 'again') => container.querySelector<HTMLButtonElement>(`[data-ask-${what}]`)
const words = () =>
  [...container.querySelectorAll('[data-ask-stopped] span:not([aria-hidden])')].map((el) => el.textContent)

beforeEach(() => {
  vi.clearAllMocks()
  calls.askAgent.mockResolvedValue({ asked: ['one'], notFree: [] })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('while an agent has the comment', () => {
  it('Stop is beside who is on it, for who can edit, and stops the whole ask', async () => {
    await see([taken('one'), taken('two')], [run()])
    expect(container.textContent).toContain('Claude Code is on it')
    await act(async () => button('stop')!.click())
    expect(calls.stopRun).toHaveBeenCalledWith('r1')
    for (const role of ['comment', 'view'] as const) {
      await see([taken('one'), taken('two')], [run()], role)
      expect(container.textContent).toContain('Claude Code is on it')
      expect(button('stop')).toBeNull()
    }
  })

  it('there is no Stop for a comment that left the ask, or that no run has', async () => {
    await see([comment('one', { reviewId: 'ask-2', targetAgent: 'Codex' })], [run()])
    expect(button('stop')).toBeNull()
    await see([taken('one')], [])
    expect(button('stop')).toBeNull()
  })
})

describe('once a person stopped it', () => {
  it('says who, after how long, and that nothing changed', async () => {
    await see([comment('one'), comment('two')], [stopped()])
    expect(words().slice(0, 2)).toEqual(['Claude Code stopped', 'By Noé, after 2 min. Nothing changed.'])
    await see([comment('one')], [stopped({}, true)])
    expect(words()[1]).toBe('By Noé, after 2 min.')
    await see([comment('one')], [stopped({ endedAt: 30_000 })])
    expect(words()[1]).toBe('By Noé, after less than a minute. Nothing changed.')
    await see([comment('one')], [stopped({ startedAt: undefined })])
    expect(words()[1]).toBe('By Noé, before it began. Nothing changed.')
  })

  it('Ask again asks the same agent for this comment, and is an editor’s', async () => {
    await see([comment('one'), comment('two')], [stopped()])
    await act(async () => button('again')!.click())
    expect(calls.askAgent).toHaveBeenCalledWith('c', AGENT, ['one'])
    await see([comment('one')], [stopped()], 'comment')
    expect(words()[0]).toBe('Claude Code stopped')
    expect(button('again')).toBeNull()
  })

  it('is told no more once somebody was asked for it, or it is solved', async () => {
    await see([taken('one')], [stopped(), run({ id: 'r2', createdAt: 9 })])
    expect(words()).toEqual([])
    expect(button('stop')).not.toBeNull()
    await see([comment('one', { resolvedAt: 5 })], [stopped()])
    expect(words()).toEqual([])
  })
})

it('a run lists its comments: done, being done, next, with the words of now', async () => {
  const states = { one: 'done', two: 'on', gone: 'next' } as const
  const shown = async (one: Run) => {
    if (!isAsked(one)) throw new Error('not an ask')
    await act(async () => {
      useStore.setState({
        canvas: { id: 'c', frames: [] } as unknown as Canvas,
        comments: [comment('one'), taken('two')],
      })
      root.render(<RunComments run={one} />)
    })
    return [...container.querySelectorAll('[data-asked]')].map((el) => el.textContent)
  }
  expect(await shown(run({}, states))).toEqual(['Words of one, done', 'Words of two, being done', 'Kept gone, next'])
  expect(await shown(run({ state: 'stopped' }, states))).toEqual([
    'Words of one, done',
    'Words of two, not done',
    'Kept gone, not done',
  ])
})
