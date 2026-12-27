// @vitest-environment happy-dom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ElementComment } from '../shared/types'

/* A comment that an outside agent took because a person told it to: nothing in its words
   names a role, and it is told on the canvas like one that was asked for. */
vi.mock('../src/lib/auth', () => ({ authClient: { useSession: () => ({ data: { user: { id: 'maya' } } }) } }))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))

const { CommentPin, CommentThread } = await import('../src/components/CommentPopovers')
const { TooltipProvider } = await import('../src/components/ui/tooltip')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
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
  at: 1,
}
const show = (node: ReactNode) => act(() => root.render(<TooltipProvider>{node}</TooltipProvider>))
const pin = (over: Partial<ElementComment>) => {
  show(<CommentPin thread={[{ ...comment, ...over }]} open={false} left={0} top={0} onToggle={() => {}} />)
  const face = container.querySelector<HTMLElement>('[data-who]')!
  return { mark: face.textContent, hasRing: face.className.includes('after:border-life') }
}
const thread = (over: Partial<ElementComment>) => {
  const nothing = () => {}
  const handlers = { onChangeWords: nothing, onReply: async () => {}, onResolve: nothing, onRetry: nothing }
  show(<CommentThread thread={[{ ...comment, ...over }]} {...handlers} />)
  return container.textContent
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
