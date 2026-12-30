// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Review } from '../shared/reviewInk'
import type { AskedState, Run, RunAsked } from '../shared/runs'
import type { ElementComment } from '../shared/types'

/* A run that waits for an outside agent that does not come, or that was disconnected: what
   one reads of it, for whom, and what one can press. */
vi.mock('../src/lib/auth', () => ({ authClient: { useSession: () => ({ data: null }) } }))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))

const { NobodyCame } = await import('../src/components/runs/NobodyCame')
const { TooltipProvider } = await import('../src/components/ui/tooltip')
const { api } = await import('../src/lib/api')
const { useStore } = await import('../src/lib/store')
const { setLocale, t } = await import('../src/lib/i18n')
const { givenWords, waitSaid, waitWords } = await import('../src/lib/waitingAsk')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const AGENT = 'Claude Code'
const MINUTE = 60_000
const NOON = Date.UTC(2026, 11, 27, 12)
let container: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.useFakeTimers({ now: NOON })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  act(() => setLocale('en'))
  container.remove()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const run = (states: readonly AskedState[], asked: Partial<RunAsked> = {}, over: Partial<Run> = {}): Run => ({
  id: 'run_1',
  canvasId: 'c',
  kind: 'review',
  agent: AGENT,
  owner: { userId: 'noe', name: 'Noé' },
  state: 'queued',
  title: '3 comments',
  frameIds: [],
  attempt: 1,
  tokensIn: 0,
  tokensOut: 0,
  createdAt: NOON,
  route: { to: 'outside', agent: AGENT },
  asked: { id: 'ask_1', comments: states.map((is, i) => ({ id: `c${i}`, label: `${i}`, is })), ...asked },
  ...over,
})
const commentsOf = ({ asked }: Run) =>
  asked!.comments.map(({ id, is }): ElementComment => ({
    ...{ id, canvasId: 'c', pageId: 'p', x: 1, y: 1, from: 'Noé', text: id, at: NOON, snippet: '' },
    ...{ reviewId: 'ask_1', forAgent: true, targetAgent: AGENT },
    ...(is === 'done' ? { resolvedAt: NOON, resolvedBy: AGENT } : {}),
  }))
const onConnect = vi.fn()

function show(one: Run, { meId = 'noe', canEdit = true, sentAt = NOON } = {}) {
  act(() => {
    const reviews = [{ id: 'ask_1', sentAt }] as Review[]
    useStore.setState({ comments: commentsOf(one), reviews, runs: [one] })
    root.render(
      <TooltipProvider>
        <NobodyCame run={one} reader={{ meId, canEdit }} onConnect={onConnect} />
      </TooltipProvider>,
    )
  })
}
const read = () => [...container.querySelectorAll('[data-nobody-came] > div > span')].map((el) => el.textContent)
const buttons = () => [...container.querySelectorAll('button')].map((el) => el.textContent)
const later = (minutes: number) => act(() => void vi.advanceTimersByTime(minutes * MINUTE))
const THREE = ['next', 'next', 'next'] as const

describe('a run that nobody came for', () => {
  it('says nothing for ten minutes, then how long, by itself', () => {
    show(run(THREE))
    later(9)
    expect(container.textContent).toBe('')
    later(1)
    expect(read()).toEqual(['Claude Code has not looked yet', 'Your 3 comments have waited 10 minutes.'])
    later(14)
    expect(read()[1]).toBe('Your 3 comments have waited 24 minutes.')
    expect(buttons()).toEqual(['Give them to Diazo'])
    later(40)
    expect(read()[1]).toBe('Your 3 comments have waited 1 hour.')
  })

  it('counts from the moment it went back to waiting, and those that are left', () => {
    show(run(['done', 'next', 'next'], {}, { attempt: 2 }), { sentAt: NOON + 20 * MINUTE })
    later(29)
    expect(container.textContent).toBe('')
    later(4)
    expect(read()[1]).toBe('Your 2 comments have waited 13 minutes.')
  })

  it('says whose they are to somebody else, one or several, in both languages', () => {
    show(run(['next']), { meId: 'ann' })
    later(12)
    expect([...read(), ...buttons()]).toEqual([
      'Claude Code has not looked yet',
      'Noé’s comment has waited 12 minutes.',
      'Give it to Diazo',
    ])
    act(() => setLocale('pt-BR'))
    expect([...read(), ...buttons()]).toEqual([
      'Claude Code ainda não olhou',
      'O comentário de Noé espera há 12 minutos.',
      'Dê ao Diazo',
    ])
    show(run(THREE))
    expect([read()[1], ...buttons()]).toEqual(['Seus 3 comentários esperam há 12 minutos.', 'Dê todos ao Diazo'])
  })

  it('has no button for who cannot edit', () => {
    show(run(THREE, { disconnected: true, account: 'noe' }), { canEdit: false })
    expect(read()).toHaveLength(2)
    expect(buttons()).toEqual([])
  })

  it('says at once that its agent was disconnected; only its own person connects it again', () => {
    const gone = run(THREE, { disconnected: true, account: 'noe' })
    show(gone)
    expect(read()).toEqual(['Claude Code was disconnected', 'Your 3 comments are still on the page.'])
    expect(buttons()).toEqual(['Connect it again', 'Give them to Diazo'])
    act(() => container.querySelector<HTMLButtonElement>('[data-connect-again]')!.click())
    expect(onConnect).toHaveBeenCalledOnce()
    show(gone, { meId: 'ann' })
    expect(read()[1]).toBe('Noé’s 3 comments are still on the page.')
    expect(buttons()).toEqual(['Give them to Diazo'])
  })

  it('gives all that still wait, in one request, instead of its agent', async () => {
    const ask = vi.spyOn(api, 'askAgent').mockResolvedValue({ asked: ['c1', 'c2'], notFree: [] })
    show(run(['done', 'next', 'next'], { disconnected: true }))
    await act(async () => container.querySelector<HTMLButtonElement>('[data-give-to-diazo]')!.click())
    expect(ask.mock.calls).toEqual([['c', 'Diazo', ['c1', 'c2'], AGENT]])
  })

  it('has nothing to say of a run at work, over, or of Diazo', () => {
    const others = [
      run(THREE, {}, { state: 'running' }),
      run(THREE, {}, { state: 'stopped' }),
      run(THREE, {}, { agent: 'Diazo', route: undefined }),
    ]
    later(30)
    for (const one of others) {
      show(one)
      expect(container.textContent).toBe('')
    }
  })

  it('says who has the comments once they were given away', () => {
    const given = { by: 'Noé', to: 'Diazo' }
    expect(givenWords(run([], { given }, { state: 'stopped' }), t)).toBe('Noé gave the comments to Diazo')
    expect(givenWords(run(['done'], { given }, { state: 'done' }), t)).toBeUndefined()
  })
})

it('the line of a comment tells one that nobody took from one that its agent left', () => {
  const said = (one: Run, isAlways = true) => {
    const [request] = commentsOf(one)
    const reviews = [{ id: 'ask_1', sentAt: NOON }] as Review[]
    const wait = waitSaid({ is: 'waiting', agent: AGENT, request: request! }, { runs: [one], reviews })
    return waitWords(wait, { now: NOON + 9 * MINUTE, isAlways }, t)
  }
  expect(said(run(['next']))).toBe('Asked 9 min ago, not picked up yet.')
  expect(said(run(['next']), false)).toBe('')
  expect(said(run(['next'], {}, { attempt: 2 }))).toBe('It went quiet. This has waited 9 minutes since.')
  expect(said(run(['next'], { disconnected: true }, { attempt: 2 }), false)).toBe('It was disconnected.')
})
