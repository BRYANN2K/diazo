// @vitest-environment happy-dom
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { act, createElement, createRef, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import ts from 'typescript'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

/* A shortcut is written for the reader's system: ⌘⇧H on a Mac, Ctrl+Shift+H
   elsewhere, in a sentence, in a tip and beside a row. The system is read once,
   when the app loads, so each test loads it again on the system it is about. */

vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
vi.mock('../src/lib/auth', () => ({ authClient: { useSession: () => ({ data: null }) } }))
vi.mock('../src/lib/api', () => ({
  api: {
    listCanvases: async () => [],
    listWorkspaces: async () => ({ workspaces: [] }),
    listLibraries: async () => ({ libraries: [] }),
    listCommunity: async () => [],
    listPublicLibraries: async () => ({ libraries: [] }),
  },
  errorMessage: (_err: unknown, fallback: string) => fallback,
}))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  localStorage.clear()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

async function render(node: ReactNode) {
  await act(async () => root.render(node))
  await act(async () => {
    await new Promise((done) => setTimeout(done, 0))
  })
}

const keysOf = (row: Element) => row.querySelector('[data-slot="kbd"], [data-slot="menu-hint"]')?.textContent
const menuKeys = () => [...document.querySelectorAll('[role="menuitem"]')].map(keysOf).filter(Boolean)

const FRAME = { id: 'f', canvasId: 'c', pageId: 'p', name: 'Card', x: 0, y: 0, width: 100, height: 100 }
const HTML = '<body><div id="layer">Layer</div></body>'

const SYSTEMS = [
  {
    platform: 'MacIntel',
    k: '⌘K',
    f: '⌘F',
    zoom: ['⌘+', '⌘−', '⇧1', '⇧2', '⌘0', '⇧R', "⇧'", '⌘⌥\\', '⇧C'],
    frame: ['⌘C', '⌘X', '⌘V', '⌘D', '⌘⇧H', '⌘⇧L', '⌫'],
    element: ['⌘C', '⌘X', '⌘V', '⌘D', '⌘⇧H', '⌘⌥K', '⌥↑', '⌥↓', '⌘⇧L', '⌫'],
  },
  {
    platform: 'Linux x86_64',
    k: 'Ctrl+K',
    f: 'Ctrl+F',
    zoom: ['Ctrl++', 'Ctrl+−', 'Shift+1', 'Shift+2', 'Ctrl+0', 'Shift+R', "Shift+'", 'Ctrl+Alt+\\', 'Shift+C'],
    frame: ['Ctrl+C', 'Ctrl+X', 'Ctrl+V', 'Ctrl+D', 'Ctrl+Shift+H', 'Ctrl+Shift+L', '⌫'],
    element: [
      'Ctrl+C',
      'Ctrl+X',
      'Ctrl+V',
      'Ctrl+D',
      'Ctrl+Shift+H',
      'Ctrl+Alt+K',
      'Alt+↑',
      'Alt+↓',
      'Ctrl+Shift+L',
      '⌫',
    ],
  },
]

/* the app is loaded again for each test, which a busy machine does in more than five seconds */
describe.each(SYSTEMS)('on $platform', { timeout: 60_000 }, ({ platform, k, f, zoom, frame, element }) => {
  beforeEach(() => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform)
    vi.resetModules()
  })

  it.each([
    ['en', `Search canvases (${k})`],
    ['pt-BR', `Buscar canvases (${k})`],
  ])('the rail names its search, in %s', async (locale, name) => {
    localStorage.setItem('doop-locale', locale)
    const { AppRail } = await import('../src/components/AppRail')
    await render(createElement(AppRail, { active: 'libraries' }))
    const names = [...document.querySelectorAll('button')].map((button) => button.getAttribute('aria-label'))
    expect(names).toContain(name)
  })

  it('the empty Libraries page says how to search', async () => {
    const { Libraries } = await import('../src/pages/Libraries')
    await render(createElement(Libraries))
    expect(host.textContent).toContain(`items you search from ${f}, browse here`)
  })

  it('the community gallery shows the key of its search', async () => {
    const { Community } = await import('../src/pages/Community')
    await render(createElement(Community))
    expect([...host.querySelectorAll('kbd')].map((key) => key.textContent)).toContain(k)
  })

  it('the menu of the zoom', async () => {
    const { ZoomControls } = await import('../src/components/ZoomControls')
    const none = () => {}
    const labelRef = createRef<HTMLSpanElement>()
    /* the head of the canvas holds it */
    const slot = document.body.appendChild(document.createElement('div'))
    onTestFinished(() => slot.remove())
    const does = { onZoomIn: none, onZoomOut: none, onZoomTo: none, onFit: none, onFitSelection: none }
    await render(createElement(ZoomControls, { labelRef, hidden: false, slot, ...does }))
    await act(async () => {
      document
        .querySelector('button[aria-label="Zoom level"]')!
        .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }))
    })
    expect(menuKeys()).toEqual(zoom)
  })

  it.each([
    ['a frame', frame],
    ['an element', element],
  ])('the right-click menu of %s', async (what, keys) => {
    const { useStore } = await import('../src/lib/store')
    const { ContextMenu, ContextMenuTrigger } = await import('../src/components/ui/context-menu')
    const { FrameContextMenu } = await import('../src/components/FrameContextMenu')
    const { ElementContextMenu } = await import('../src/components/ElementContextMenu')
    const open = { ...FRAME, html: HTML } as never
    useStore.getState().setCanvas({ id: 'c', name: 'T', frames: [open], role: 'edit', createdAt: 0, updatedAt: 0 })
    const menu =
      what === 'a frame'
        ? createElement(FrameContextMenu, { frame: open, at: { current: { x: 0, y: 0 } } })
        : createElement(ElementContextMenu, { frame: open, selector: '#layer' })
    const trigger = createElement(ContextMenuTrigger, null, 'Here')
    await render(createElement(ContextMenu, null, trigger, menu))
    await act(async () => {
      host.firstElementChild!.dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }),
      )
    })
    expect(menuKeys()).toEqual(keys)
  })
})

/* Where a key is written for one system, whoever reads it. A glyph alone is a
   comparison, not a shortcut. */
const MAC_KEY = /[⌘⌥⇧⌃](?=.)/u
const WRITES_KEYS = ['src/lib/keys.ts', 'src/lib/actions/chords.ts']

/** The words of a file that people can read: its strings, templates and JSX text, never a comment, also
 *  not one of the scripts that run in a frame, which are strings here. */
function wordsOf(file: string): string[] {
  const code = readFileSync(file, 'utf8')
  if (!MAC_KEY.test(code)) return []
  const words: string[] = []
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateLiteralToken(node))
      words.push(node.text.replace(/\/\/ .*|\/\*[^]*?\*\//g, ''))
    ts.forEachChild(node, visit)
  }
  visit(ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true))
  return words
}

it('nothing in the app writes the key of a Mac for everybody', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' })
    .map((file) => path.posix.join('src', file.split(path.sep).join('/')))
    .filter((file) => /\.tsx?$/.test(file) && !file.startsWith('src/stories/') && !WRITES_KEYS.includes(file))
  expect(files.length).toBeGreaterThan(300)
  const written = files.flatMap((file) =>
    wordsOf(file)
      .filter((words) => MAC_KEY.test(words))
      .map((words) => `${file}: ${words}`),
  )
  expect(written).toEqual([])
})
