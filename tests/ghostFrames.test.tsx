// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { AgentTask, Presence } from '../shared/types'

vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
vi.mock('../src/lib/auth', () => ({ authClient: { useSession: () => ({ data: null }) } }))

const { setLocale } = await import('../src/lib/i18n')
const { useStore } = await import('../src/lib/store')
const { GhostFrames } = await import('../src/components/GhostFrames')

/* The place where an agent will draw its first frame: what it says, and when it
   is there. How it looks is read in frameDraftBrowser.test.ts. */

const card: AgentTask = {
  id: 'card',
  agentName: 'Diazo',
  color: '#000',
  status: 'Pricing',
  startedAt: 1,
  queuedBy: 'Ann',
}
const agent: Presence = {
  clientId: 'agent:Diazo',
  name: 'Diazo',
  color: '#000',
  kind: 'agent',
  status: 'Reading the brief',
  activeFrameId: null,
}

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let container: HTMLDivElement
let root: Root

const hear = (tasks: AgentTask[], who: Presence = agent) =>
  act(() => useStore.setState({ tasks, presences: { [who.clientId]: who } }))
const place = () => container.querySelector('[data-ghost-frame]')
const title = () => [...container.querySelectorAll('[data-ghost-title] > *')].map((el) => el.textContent)

beforeEach(() => {
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  useStore.setState({
    canvas: { id: 'c', name: 'Canvas', frames: [], createdAt: 0, updatedAt: 0 },
    activePageId: 'c:page1',
    runs: [],
  })
  hear([card])
  act(() => root.render(<GhostFrames />))
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  act(() => setLocale('en'))
})

describe('the place where an agent will draw next', () => {
  it('says who and what in two pieces, in English and in Portuguese', () => {
    expect(title()).toEqual(['Diazo', 'Works here next'])
    act(() => setLocale('pt-BR'))
    expect(title()).toEqual(['Diazo', 'Trabalha aqui em seguida'])
  })

  it('has blocks, and neither squares nor a jellyfish', () => {
    expect(place()!.querySelectorAll('svg rect').length).toBeGreaterThan(5)
    expect(place()!.querySelector('[data-holder-squares], canvas')).toBeNull()
  })

  it.each([
    ['the run stops or fails', [{ ...card, failedAt: 2 }], agent],
    ['the run ends', [{ ...card, endedAt: 2 }], agent],
    ['the agent is on a real frame', [card], { ...agent, activeFrameId: 'f' }],
  ])('leaves when %s', (_when, tasks, who) => {
    expect(place()).not.toBeNull()
    hear(tasks, who)
    expect(place()).toBeNull()
  })
})
