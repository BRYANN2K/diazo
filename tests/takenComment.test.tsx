// @vitest-environment happy-dom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { outOfTurnsReason } from '../shared/outOfTurns'
import type { Canvas, ElementComment } from '../shared/types'

/* A comment that an outside agent took because a person told it to: nothing in its words
   names a role, and it is told on the canvas like one that was asked for. */
vi.mock('../src/lib/auth', () => ({ authClient: { useSession: () => ({ data: { user: { id: 'maya' } } }) } }))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))

const { CommentPins } = await import('../src/components/CommentPins')
const { CommentsPanel } = await import('../src/components/CommentsPanel')
const { ThreadWindow } = await import('../src/components/ThreadWindow')
const { TooltipProvider } = await import('../src/components/ui/tooltip')
const { api } = await import('../src/lib/api')
const { useOpenThread } = await import('../src/lib/openThread')
const { useStore } = await import('../src/lib/store')
const { setLocale } = await import('../src/lib/i18n')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  /* the field asks who may be mentioned; no server answers here */
  vi.spyOn(api, 'canvasPeople').mockResolvedValue([])
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  act(() => useOpenThread.setState({ id: null }))
  container.remove()
})

const comment: ElementComment = {
  id: 'a',
  canvasId: 'c',
  frameId: 'f',
  elementId: 'title1',
  snippet: '',
  from: 'Maya',
  fromUserId: 'maya',
  text: 'Softer',
  x: 10,
  y: 20,
  at: 1,
}
const canvas = {
  id: 'c',
  pages: [{ id: 'p', name: 'Page' }],
  frames: [{ id: 'f', canvasId: 'c', pageId: 'p', name: 'Hero', x: 0, y: 0, width: 400, height: 300, html: '' }],
} as unknown as Canvas
const show = (node: ReactNode, over: Partial<ElementComment>) =>
  act(() => {
    useStore.setState({ canvas, activePageId: 'p', comments: [{ ...comment, ...over }] })
    root.render(<TooltipProvider>{node}</TooltipProvider>)
  })
const pin = (over: Partial<ElementComment>) => {
  show(<CommentPins />, over)
  const face = container.querySelector<HTMLElement>('[data-comment-pin]')!
  const squares = [...container.querySelectorAll<HTMLElement>('[data-agent-square]')]
  return {
    letter: face.textContent,
    squares: squares.map((el) => el.dataset.agentSquare),
    name: face.getAttribute('aria-label'),
  }
}
const thread = (over: Partial<ElementComment>) => {
  show(<ThreadWindow stage={{ current: container }} />, over)
  act(() => useOpenThread.setState({ id: comment.id }))
  return container.querySelector('[data-comment-popover]')!.textContent
}

const TAKEN = { claimedBy: 'Claude Code', claimedAt: 2 }
const STOPPED = { ...TAKEN, failedAt: 3, failureReason: 'It went away' }

it('has one square on its pin, which keeps its letter, and its name says the same', () => {
  expect(pin({})).toEqual({ letter: 'M', squares: [], name: 'Maya: Softer' })
  const asked = pin({ forAgent: true, targetAgent: 'Claude Code' })
  expect(asked).toEqual({ letter: 'M', squares: ['waiting'], name: 'Maya: Softer. Waiting for Claude Code' })
  expect(pin(TAKEN)).toEqual({ letter: 'M', squares: ['on'], name: 'Maya: Softer. Claude Code is on it' })
  expect(pin(STOPPED)).toEqual({
    letter: 'M',
    squares: ['failed'],
    name: 'Maya: Softer. Claude Code did not finish',
  })
})

it('names the agent that has it, or that stopped, never Diazo', () => {
  expect(thread(TAKEN)).toContain('Claude Code is on it')
  const stopped = thread(STOPPED)
  expect(stopped).toContain('Claude Code did not finish')
  expect(stopped).toContain('It went away')
  expect(stopped).toContain('Retry')
  expect(stopped).not.toContain('Diazo')
})

it('the reason that the agent left in the thread too is said once', () => {
  const said = { ...comment, id: 'r', parentId: 'a', from: 'Claude Code', text: 'It went away', at: 3 }
  act(() => useStore.setState({ canvas, activePageId: 'p', comments: [{ ...comment, ...STOPPED }, said] }))
  act(() => root.render(<ThreadWindow stage={{ current: container }} />))
  act(() => useOpenThread.setState({ id: comment.id }))
  expect(container.textContent!.split('It went away')).toHaveLength(2)
})

it('says why it stopped in the reader’s language, also where an older try said the same', () => {
  const reason = outOfTurnsReason('Diazo')
  const words = 'Diazo ficou sem turnos antes de terminar. Tente de novo quando quiser.'
  const said = { ...comment, id: 'r', parentId: 'a', from: 'Diazo', text: reason, at: 3 }
  const stopped = { ...comment, claimedBy: 'Diazo', claimedAt: 2, failedAt: 5, failureReason: reason }
  act(() => useStore.setState({ canvas, activePageId: 'p', comments: [stopped, said, { ...said, id: 'r2', at: 5 }] }))
  act(() => useOpenThread.setState({ id: comment.id }))
  act(() => setLocale('pt-BR'))
  try {
    for (const surface of [
      <ThreadWindow stage={{ current: container }} />,
      <CommentsPanel filter="open" onFilter={() => {}} />,
    ]) {
      act(() => root.render(<TooltipProvider key={surface.type.name}>{surface}</TooltipProvider>))
      expect(container.textContent!.split(words)).toHaveLength(3)
      expect(container.textContent).not.toContain('ran out of turns')
    }
  } finally {
    act(() => setLocale('en'))
  }
})

it('says since when it waits, to the minute, and that line alone follows the clock', () => {
  vi.useFakeTimers({ now: new Date(2026, 11, 27, 23, 55) })
  try {
    const at = Date.now() - 30_000
    const line = () => container.querySelector('[data-agent-line]')!.textContent
    thread({ forAgent: true, targetAgent: 'Claude Code', at })
    expect(line()).toBe('Waiting for Claude CodeAsked just now, not picked up yet.Give it to Diazo')
    /* past midnight */
    act(() => void vi.advanceTimersByTime(9 * 60_000))
    expect(line()).toBe('Waiting for Claude CodeAsked 9 min ago, not picked up yet.Give it to Diazo')
    act(() => void vi.advanceTimersByTime(60 * 60_000))
    expect(line()).toContain('Asked 1 h ago')
    act(() => setLocale('pt-BR'))
    expect(line()).toBe('Aguardando Claude CodePedido há 1 h, ainda sem resposta.Dê ao Diazo')
  } finally {
    act(() => setLocale('en'))
    vi.useRealTimers()
  }
})

it('has "Give it to Diazo" under it while it waits, and gives the keyboard to the thread after', async () => {
  const waits = { forAgent: true, targetAgent: 'Claude Code' }
  const ask = vi.spyOn(api, 'askAgent').mockImplementation(async () => {
    const [now] = useStore.getState().comments
    act(() => useStore.setState({ comments: [{ ...now!, targetAgent: 'Diazo' }] }))
    return { asked: ['a'], notFree: [] }
  })
  const button = () => container.querySelector<HTMLButtonElement>('[data-give-to-diazo]')
  thread(waits)
  expect(button()?.textContent).toBe('Give it to Diazo')
  button()!.focus()
  await act(async () => button()!.click())
  await act(() => new Promise<void>((done) => requestAnimationFrame(() => done())))
  expect(ask.mock.calls).toEqual([['c', 'Diazo', ['a'], 'Claude Code']])
  expect(button()).toBeNull()
  expect((document.activeElement as HTMLElement).dataset.commentPopover).toBe('a')
  /* Diazo has it, or an agent is on it: there is nothing to give */
  expect(thread(TAKEN)).not.toContain('Give')
  thread(waits)
  act(() => useStore.setState({ canvas: { ...canvas, role: 'comment' } }))
  expect(button()).toBeNull()
})

it('has "Open again" at the place of Solve once it is solved, for who can comment', () => {
  const buttons = () =>
    [...container.querySelectorAll('[data-comment-popover] button')].flatMap((el) =>
      el.textContent ? [el.textContent] : [],
    )
  thread({})
  expect(buttons()).toContain('Solve')
  expect(buttons()).not.toContain('Open again')
  thread({ resolvedAt: 5, resolvedBy: 'Rui' })
  expect(buttons()).not.toContain('Solve')
  expect(buttons()).toContain('Open again')
  act(() => useStore.setState({ canvas: { ...canvas, role: 'view' } }))
  expect(buttons()).not.toContain('Open again')
})
