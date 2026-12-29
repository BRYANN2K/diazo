// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { Canvas, Frame } from '../shared/types'
import { liveFrameHtml } from '../shared/liveFrame'
import { FrameContextMenu } from '../src/components/FrameContextMenu'
import { ContextMenu, ContextMenuTrigger } from '../src/components/ui/context-menu'
import { TooltipProvider } from '../src/components/ui/tooltip'
import { en } from '../src/lib/i18n/en'
import { useFrameSaves } from '../src/lib/frameSaves'
import { useStore } from '../src/lib/store'

vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const frame = (id: string, over: Partial<Frame> = {}): Frame =>
  ({
    id,
    canvasId: 'c',
    pageId: 'p',
    name: id,
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    html: '<p>x</p>',
    ...over,
  }) as Frame

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  localStorage.clear()
  useFrameSaves.setState({ pending: {} })
  useStore.setState({ streams: {}, selectedIds: [] })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

async function openMenu(frames: Frame[], { role = 'edit', selected = [] as string[] } = {}) {
  const canvas = { id: 'c', name: 'T', frames, pages: [{ id: 'p', name: 'P' }], role } as unknown as Canvas
  useStore.getState().setCanvas(canvas)
  if (selected.length) useStore.getState().selectMany(selected)
  await act(async () =>
    root.render(
      <TooltipProvider delayDuration={0}>
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <span data-test-frame>Frame</span>
          </ContextMenuTrigger>
          <FrameContextMenu frame={frames[0]!} at={{ current: { x: 0, y: 0 } }} onRename={() => {}} />
        </ContextMenu>
      </TooltipProvider>,
    ),
  )
  await act(async () => {
    container
      .querySelector('[data-test-frame]')!
      .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }))
  })
}

const rows = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
/* a row's words, after its icon and before its shortcut */
const words = (row: HTMLElement) =>
  [...row.children].find((el) => el.getAttribute('aria-hidden') !== 'true')?.textContent
const blocked = () => rows().filter((row) => row.getAttribute('aria-disabled') === 'true')

it('keeps the order of the element menu, every row led by its icon', async () => {
  await openMenu([frame('a')])
  expect(rows().map(words)).toEqual([
    'Copy',
    'Cut',
    'Paste',
    'Rename',
    'Duplicate',
    'Hide',
    'Add to library…',
    'Set as thumbnail',
    'Mark ready for dev',
    'Copy link',
    'Copy image URL',
    'Copy as PNG',
    'Export…',
    'Version history…',
    'Compare with a URL…',
    'Lock',
    'Delete frame',
  ])
  for (const row of rows()) expect(row.querySelector('[aria-hidden="true"] svg'), row.textContent!).not.toBeNull()
})

it('says why a row of a locked frame cannot run', async () => {
  await openMenu([frame('a', { locked: true })])
  expect(blocked().map(words)).toEqual(['Cut', 'Paste', 'Rename', 'Delete frame'])
  for (const row of blocked()) expect(row.closest('[data-menu-reason]'), words(row)).not.toBeNull()
  const reason = rows()
    .find((row) => words(row) === 'Delete frame')!
    .closest('[data-menu-reason]')!
  await act(async () => {
    reason.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' }))
  })
  await vi.waitFor(() => expect(document.querySelector('[role="tooltip"]')?.textContent).toBe(en.stage.menuFrameLocked))
})

/* a finger opens no tooltip: the reason is in the row, under its label */
describe('on a phone', () => {
  const size = (width: number) =>
    (window as unknown as { happyDOM: { setViewport: (to: { width: number }) => void } }).happyDOM.setViewport({
      width,
    })
  const { stage } = en
  beforeEach(() => size(390))
  afterEach(() => size(1024))

  it('says in the row why a locked frame refuses it', async () => {
    await openMenu([frame('a', { locked: true })])
    expect(blocked().map(words)).toEqual([
      `Cut${stage.menuFrameLocked}`,
      `Paste${stage.menuNoFrameToPaste}`,
      `Rename${stage.menuFrameLocked}`,
      `Delete frame${stage.menuFrameLocked}`,
    ])
    expect(document.querySelector('[data-menu-reason]')).toBeNull()
    /* a row that can run says nothing more */
    expect(rows().map(words)).toEqual(expect.arrayContaining(['Copy', 'Duplicate', 'Unlock']))
  })

  it('says it for several frames, for a save and for a live page', async () => {
    const locked = { locked: true }
    await openMenu([frame('a', locked), frame('b', locked)], { selected: ['a', 'b'] })
    expect(blocked().map(words)).toContain(`Cut 2 frames${stage.menuFramesLocked}`)
    await act(async () => root.unmount())
    root = createRoot(container)
    useFrameSaves.setState({ pending: { l: 1 } })
    await openMenu([frame('l', { html: liveFrameHtml('http://localhost:3000/') })])
    expect(blocked().map(words)).toEqual([
      `Paste${stage.menuNoFrameToPaste}`,
      `Mark ready for dev${stage.menuChangesSaving}`,
      `Reload live page${stage.menuLiveDesktopOnly}`,
    ])
  })
})

it('waits for the agent and for the save before a sign-off, never before a move to draft', async () => {
  const signOff = () => rows().find((row) => /ready for dev|draft/.test(row.textContent!))!
  await openMenu([frame('a')])
  expect(signOff().getAttribute('aria-disabled')).toBeNull()
  await act(async () => useFrameSaves.setState({ pending: { a: 1 } }))
  expect(signOff().getAttribute('aria-disabled')).toBe('true')
  await act(async () => useStore.getState().patchFrameLocal('a', { approval: { status: 'ready_for_dev' } as never }))
  expect(words(signOff())).toBe('Move to draft')
  expect(signOff().getAttribute('aria-disabled')).toBeNull()
})

it('counts the frames of a group in every row that takes them all', async () => {
  await openMenu([frame('a'), frame('b')], { selected: ['a', 'b'] })
  const all = rows().map(words)
  expect(all).toEqual(expect.arrayContaining(['Copy 2 frames', 'Mark 2 frames ready', 'Delete 2 frames']))
  expect(all).not.toContain('Set as thumbnail')
})

it('leaves a reader the rows that only read the frame', async () => {
  await openMenu([frame('a')], { role: 'view' })
  expect(rows().map(words)).toEqual([
    'Copy',
    'Copy link',
    'Copy image URL',
    'Copy as PNG',
    'Export…',
    'Version history…',
  ])
})
