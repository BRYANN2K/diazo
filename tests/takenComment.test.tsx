// @vitest-environment happy-dom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Canvas, ElementComment } from '../shared/types'

/* A comment that an outside agent took because a person told it to: nothing in its words
   names a role, and it is told on the canvas like one that was asked for. */
vi.mock('../src/lib/auth', () => ({ authClient: { useSession: () => ({ data: { user: { id: 'maya' } } }) } }))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))

const { CommentPins } = await import('../src/components/CommentPins')
const { ThreadWindow } = await import('../src/components/ThreadWindow')
const { TooltipProvider } = await import('../src/components/ui/tooltip')
const { api } = await import('../src/lib/api')
const { useOpenThread } = await import('../src/lib/openThread')
const { useStore } = await import('../src/lib/store')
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
  return { mark: face.textContent, hasRing: face.className.includes('after:border-life') }
}
const thread = (over: Partial<ElementComment>) => {
  show(<ThreadWindow stage={{ current: container }} />, over)
  act(() => useOpenThread.setState({ id: comment.id }))
  return container.querySelector('[data-comment-popover]')!.textContent
}

const TAKEN = { claimedBy: 'Claude Code', claimedAt: 2 }
const STOPPED = { ...TAKEN, failedAt: 3, failureReason: 'It went away' }

it('has its ring while the agent works on it, and "!" when it stopped', () => {
  expect(pin({})).toEqual({ mark: 'M', hasRing: false })
  expect(pin(TAKEN)).toEqual({ mark: 'M', hasRing: true })
  expect(pin(STOPPED)).toEqual({ mark: '!', hasRing: false })
})

it('names the agent that has it, or that stopped, never Diazo', () => {
  expect(thread(TAKEN)).toContain('Claude Code is on it')
  const stopped = thread(STOPPED)
  expect(stopped).toContain('Claude Code')
  expect(stopped).not.toContain('Diazo')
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
