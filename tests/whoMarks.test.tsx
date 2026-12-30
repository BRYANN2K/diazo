// @vitest-environment happy-dom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Composition } from '../shared/motion'
import type { ActivityItem, Canvas, ElementComment, Frame, Presence } from '../shared/types'

/* who a mark stands for, in the places that need no browser to be read. The
   colour the server sends is a strange one, which nothing may paint */
const SERVER = '#123456'

vi.mock('../src/lib/auth', () => ({
  authClient: { useSession: () => ({ data: { user: { id: 'maya', name: 'Maya Olsen' } } }) },
}))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
vi.mock('../src/components/TeamAllowance', () => ({ isResidentLimit: () => false }))
vi.mock('../src/lib/api', () => ({
  api: { canvasPeople: () => Promise.resolve([]), outsideAgents: () => Promise.resolve({ runs: [] }) },
  errorMessage: (_err: unknown, fallback: string) => fallback,
}))

const { useStore } = await import('../src/lib/store')
const { useMotionStore } = await import('../src/lib/motion/store')
const { AskActivity } = await import('../src/components/ask/AskActivity')
const { CommentsPanel } = await import('../src/components/CommentsPanel')
const { LayersPanel } = await import('../src/components/LayersPanel')
const { MotionTimeline } = await import('../src/components/motion/MotionTimeline')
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

const show = (node: ReactNode) => act(() => root.render(<TooltipProvider>{node}</TooltipProvider>))

const person = (clientId: string, name: string, patch: Partial<Presence> = {}): Presence => ({
  clientId,
  userId: clientId,
  name,
  kind: 'user',
  color: SERVER,
  ...patch,
})
const RUI = person('rui', 'Rui Costa')
const MAYA_AT_HOME = person('tab-2', 'Maya Olsen', { userId: 'maya' })
const CLAUDE = person('claude', 'Claude Code', { userId: undefined, kind: 'agent' })
const ROOM = { rui: RUI, 'tab-2': MAYA_AT_HOME, claude: CLAUDE }

/** Who each mark stands for, in the order they are drawn. */
const marks = (slot: string) =>
  [...container.querySelectorAll<HTMLElement>(`[data-slot="${slot}"]`)].map((el) => el.dataset.who)

it('starts each line of the activity with who did it, you by your name', () => {
  const line = (id: string, actorName: string, actorKind: ActivityItem['actorKind']) =>
    ({ id, actorName, actorKind, actorColor: SERVER, message: 'moved a frame', at: 1 }) as ActivityItem
  useStore.setState({
    activity: [line('1', 'Maya Olsen', 'user'), line('2', 'Rui Costa', 'user'), line('3', 'Claude Code', 'agent')],
  })
  show(<AskActivity />)
  expect(marks('row-mark')).toEqual(['you', 'others', 'agent'])
  expect(container.innerHTML).not.toContain(SERVER)
})

it('gives the author of a comment the pin of who they are', () => {
  const comment = (id: string, from: string, fromUserId?: string) =>
    ({
      id,
      canvasId: 'c',
      pageId: 'p',
      x: 1,
      y: 1,
      from,
      fromUserId,
      text: 'Look',
      at: 1,
      snippet: '',
    }) as ElementComment
  useStore.setState({
    canvas: { id: 'c', pages: [{ id: 'p', name: 'Page' }], frames: [] as Frame[] } as Canvas,
    activePageId: 'p',
    presences: ROOM,
    activity: [],
    comments: [
      comment('1', 'Maya Olsen', 'maya'),
      comment('2', 'Rui Costa', 'rui'),
      /* an agent from outside, with the account of the person who connected it */
      comment('3', 'Claude Code', 'maya'),
      comment('4', 'Diazo'),
    ],
  })
  show(<CommentsPanel filter="open" onFilter={() => {}} />)
  const faces = [...container.querySelectorAll<HTMLElement>('[data-author-pin]')]
  expect(Object.fromEntries(faces.map((face) => [face.textContent, face.dataset.authorPin]))).toEqual({
    M: 'you',
    R: 'others',
    C: 'agent',
    D: 'agent',
  })
})

it('draws the playhead of the others on a film in the colour of who they are, with their name', () => {
  const film = {
    id: 'film',
    canvasId: 'c',
    pageId: 'p',
    duration: 10,
    fps: 30,
    width: 1920,
    height: 1080,
    tracks: [],
    revision: 1,
    createdAt: 0,
    updatedAt: 0,
    updatedBy: 'Maya Olsen',
  } as Composition
  useStore.setState({ presences: ROOM, canvas: { id: 'c', frames: [] as Frame[] } as Canvas })
  useMotionStore.setState({ compositions: { p: film } })
  for (const [i, clientId] of ['rui', 'tab-2', 'claude'].entries())
    useMotionStore.getState().setPlayhead({ clientId, pageId: 'p', t: i + 1, playing: false })
  show(<MotionTimeline canvasId="c" pageId="p" pageName="Page" onClose={() => {}} onToast={() => {}} />)
  const heads = [...container.querySelectorAll<HTMLElement>('[data-peer-playhead]')]
  const read = heads.map((head) => [head.dataset.peerPlayhead, head.querySelector<HTMLElement>('[title]')?.title])
  expect(read).toEqual([
    ['others', 'Rui Costa'],
    ['you', 'Maya Olsen'],
    ['agent', 'Claude Code'],
  ])
  expect(heads.map((head) => head.style.background)).toEqual(['var(--others)', 'var(--you)', 'var(--life)'])
})

it('ends a row of Layers with a square for each of those who hold it, their name under the pointer', () => {
  const frame = {
    id: 'f',
    canvasId: 'c',
    name: 'Pricing',
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    html: '<!doctype html><html><head></head><body><h1>Pricing</h1><p>Text</p></body></html>',
    createdAt: 0,
    updatedAt: 0,
    updatedBy: 'me',
  } as Frame
  useStore.setState({ presences: {}, streams: {}, runs: [] })
  useStore.getState().setCanvas({ id: 'c', name: 'Canvas', frames: [frame], role: 'edit' } as Canvas)
  useStore.setState({
    selectedId: 'f',
    selectedIds: ['f'],
    selectedElement: null,
    presences: { rui: { ...RUI, activeFrameId: 'f' }, claude: { ...CLAUDE, activeFrameId: 'f' } },
  })
  show(<LayersPanel onAddFrame={() => {}} />)
  const held = (key: string) =>
    [...container.querySelectorAll<HTMLElement>(`[data-row-key="${key}"] [data-row-holders] [data-slot=row-mark]`)].map(
      (mark) => [mark.dataset.who, mark.title],
    )
  expect(held('f')).toEqual([
    ['agent', 'Claude Code · designing…'],
    ['you', 'Maya Olsen'],
    ['others', 'Rui Costa'],
  ])
  /* the marks are the last thing on the row */
  const row = container.querySelector('[data-row-key="f"]')!
  expect(row.lastElementChild!.hasAttribute('data-row-holders')).toBe(true)

  /* an element is picked in it: the yellow square goes to the row of the element */
  const layer = [...container.querySelectorAll<HTMLElement>('[data-row-key^="f"]')][1]!
  act(() => layer.click())
  expect(held('f').map(([who]) => who)).toEqual(['agent', 'others'])
  expect(held(layer.dataset.rowKey!)).toEqual([['you', 'Maya Olsen']])
})
