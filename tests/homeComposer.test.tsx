// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { composerMenu, HomeHero } from '../src/components/HomeHero'
import {
  GHOST_ERASE_MS,
  GHOST_HOLD_MS,
  ghostRuns,
  initialGhost,
  stepGhost,
  type GhostState,
} from '../src/lib/ghostSuggestion'
import { setPromptBoxHidden } from '../src/lib/homePreferences'
import { setLocale } from '../src/lib/i18n'
import { en } from '../src/lib/i18n/en'
import { ptBR } from '../src/lib/i18n/pt-BR'

vi.mock('../src/components/ModelPicker', () => ({ ModelPicker: () => null }))
/* the mini jellyfish draws into a canvas happy-dom does not paint */
vi.mock('../src/components/abyss/JellyGlyph', () => ({ JellyGlyph: () => null }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const SUGGESTIONS = ['Pricing page', 'Signup']

describe('the ghost loop', () => {
  it('holds, erases, moves on, types the next one and holds it', () => {
    const fixed = () => 0
    let step: { state: GhostState; delay: number } = { state: initialGhost(SUGGESTIONS), delay: 0 }
    expect(step.state).toEqual({ index: 0, shown: 'Pricing page'.length, phase: 'hold' })
    step = stepGhost(step.state, SUGGESTIONS, fixed)
    expect(step.state.phase).toBe('erase')
    expect(step.delay).toBe(GHOST_ERASE_MS)
    while (step.state.phase === 'erase') step = stepGhost(step.state, SUGGESTIONS, fixed)
    expect(step.state).toEqual({ index: 1, shown: 0, phase: 'type' })
    while (step.state.phase === 'type') step = stepGhost(step.state, SUGGESTIONS, fixed)
    expect(step.state).toEqual({ index: 1, shown: 'Signup'.length, phase: 'hold' })
    expect(step.delay).toBe(GHOST_HOLD_MS)
  })

  it('moves only while the field is empty, unfocused and motion is allowed', () => {
    expect(ghostRuns({ empty: true, focused: false, reducedMotion: false })).toBe(true)
    expect(ghostRuns({ empty: true, focused: true, reducedMotion: false })).toBe(false)
    expect(ghostRuns({ empty: false, focused: false, reducedMotion: false })).toBe(false)
    expect(ghostRuns({ empty: true, focused: false, reducedMotion: true })).toBe(false)
  })

  it('lists suggestions and commands on an empty field, matching commands after a slash', () => {
    expect(composerMenu('', SUGGESTIONS).suggestions).toEqual(SUGGESTIONS)
    expect(composerMenu('', SUGGESTIONS).commands.length).toBeGreaterThan(0)
    expect(composerMenu('/im', SUGGESTIONS).commands.map((c) => c.name)).toEqual(['import'])
    expect(composerMenu('a brief', SUGGESTIONS)).toEqual({ suggestions: [], commands: [] })
    expect(composerMenu('/import now', SUGGESTIONS).commands).toEqual([])
  })
})

describe('the home composer', () => {
  let container: HTMLDivElement
  let root: Root
  const actions = {
    onPrompt: vi.fn(),
    onImport: vi.fn(),
    onConnectAgents: vi.fn(),
    onAutomations: vi.fn(),
    onIntegrations: vi.fn(),
    onCommunity: vi.fn(),
  }

  beforeEach(() => {
    setPromptBoxHidden(false)
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    setLocale('en')
    container.remove()
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.clearAllMocks()
  })

  async function render() {
    await act(async () => root.render(<HomeHero busy={false} actions={actions} focusAt={0} />))
  }

  const field = () => container.querySelector('textarea')!
  /** the grey suggestion drawn over the empty field */
  const ghost = () => container.querySelector('[aria-hidden] > span.truncate')?.textContent ?? null
  const menu = () => container.querySelector('[role="listbox"]')

  async function key(name: string, init: KeyboardEventInit = {}) {
    await act(async () => {
      field().dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init }))
    })
  }

  async function type(value: string) {
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
      setter.call(field(), value)
      field().dispatchEvent(new Event('input', { bubbles: true }))
    })
  }

  async function focus() {
    await act(async () => field().focus())
  }

  it('shows the first suggestion whole, and Tab takes it', async () => {
    await render()
    expect(ghost()).toBe('Pricing page with a yearly toggle')
    await focus()
    await key('Tab')
    expect(field().value).toBe('Pricing page with a yearly toggle')
    expect(ghost()).toBeNull()
  })

  it('lets typing replace the ghost and Esc clear the field', async () => {
    await render()
    await focus()
    await type('A booking flow')
    expect(ghost()).toBeNull()
    await key('Escape')
    expect(field().value).toBe('')
    expect(ghost()).toBe('Pricing page with a yearly toggle')
  })

  it('rotates while empty and unfocused, and holds still in focus', async () => {
    vi.useFakeTimers()
    await render()
    await act(async () => vi.advanceTimersByTime(GHOST_HOLD_MS + GHOST_ERASE_MS * 3))
    expect(ghost()).not.toBe('Pricing page with a yearly toggle')
    /* focus snaps it whole, and it stays that way */
    await focus()
    const held = ghost()
    expect(held).toMatch(/^(Pricing page with a yearly toggle|Three-step signup for a mobile app)$/)
    await act(async () => vi.advanceTimersByTime(GHOST_HOLD_MS * 3))
    expect(ghost()).toBe(held)
  })

  it('holds one still suggestion under reduced motion', async () => {
    vi.useFakeTimers()
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query.includes('reduce'),
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
        }) as unknown as MediaQueryList,
    )
    await render()
    await act(async () => vi.advanceTimersByTime(GHOST_HOLD_MS * 4))
    expect(ghost()).toBe('Pricing page with a yearly toggle')
  })

  it('opens the menu on the down arrow in an empty field, and runs a slash command', async () => {
    await render()
    expect(menu()).toBeNull()
    /* focus alone leaves the field clear */
    await focus()
    expect(menu()).toBeNull()
    await key('ArrowDown')
    expect(menu()!.textContent).toContain('Pricing page with a yearly toggle')
    expect(menu()!.querySelector('[aria-selected="true"]')?.textContent).toContain('Pricing page with a yearly toggle')
    await key('Escape')
    expect(menu()).toBeNull()
    await type('A booking flow')
    expect(menu()).toBeNull()
    await type('/imp')
    expect(menu()!.textContent).toContain('Import a design')
    expect(menu()!.textContent).not.toContain('Pricing page')
    await key('Enter')
    expect(actions.onImport).toHaveBeenCalledTimes(1)
    expect(actions.onPrompt).not.toHaveBeenCalled()
  })

  it('still opens the integrations with the / command', async () => {
    await render()
    await focus()
    await type('/integ')
    await key('Enter')
    expect(actions.onIntegrations).toHaveBeenCalledTimes(1)
    expect(actions.onPrompt).not.toHaveBeenCalled()
  })

  it('sends the brief with Enter', async () => {
    await render()
    await focus()
    await type('A booking flow')
    await key('Enter')
    expect(actions.onPrompt).toHaveBeenCalledWith('A booking flow', expect.any(Number))
  })

  it.each([
    [
      'en',
      'Add to the brief',
      ['Import a design', 'Connect your agents', 'Run an automation', 'Explore templates', '3 drafts'],
    ],
    [
      'pt-BR',
      'Adicionar ao pedido',
      ['Importar um design', 'Conectar seus agentes', 'Rodar uma automação', 'Explorar modelos', '3 rascunhos'],
    ],
  ] as const)('promises under the plus only what is there, in %s', async (locale, plus, lines) => {
    setLocale(locale)
    await render()
    const trigger = container.querySelector(`[aria-label="${plus}"]`)!
    await act(async () => {
      trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    })
    const rows = [...document.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitem"]')]
    expect(rows.map((row) => row.textContent?.trim())).toEqual(lines)
    await act(async () => rows[0]!.click())
    expect(actions.onImport).toHaveBeenCalledTimes(1)
    expect(actions.onIntegrations).not.toHaveBeenCalled()
  })
})

describe('the words of the app', () => {
  /** the key of each message that names an app Diazo cannot import from */
  function naming(messages: object, path = ''): string[] {
    return Object.entries(messages).flatMap(([key, value]) => {
      if (typeof value === 'object') return naming(value, `${path}${key}.`)
      return /figma|\bcanva\b|photoshop|\bpsd\b/i.test(value) ? [path + key] : []
    })
  }

  it('promise no import from Figma, Canva or Photoshop', () => {
    expect(naming(en)).toEqual([])
    /* says what an exported SVG does not become in Figma */
    expect(naming(ptBR)).toEqual(['panels.frameExportSvgHint'])
  })

  it('promise no Photoshop import in the ChatGPT listing', () => {
    const listing = readFileSync('chatgpt-plugin/plugin.json', 'utf8')
    /* what it exports stays: "Export frames as PNG, JPG or PSD" */
    expect(listing.match(/import[^.•"]*(photoshop|psd)|(photoshop|psd)[^.•"]*import/gi)).toBeNull()
    expect(listing).toContain('Import an existing webpage to redesign it')
    expect(listing).toContain('Export frames as PNG, JPG or PSD, or send them to Canva')
  })
})
