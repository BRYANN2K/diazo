// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HomeHero } from '../src/components/HomeHero'
import type { SpeechErrorEventLike, SpeechResultEventLike } from '../src/hooks/useDictation'
import { setPromptBoxHidden } from '../src/lib/homePreferences'

/**
 * The Home composer's mic: it dictates into the field, shows that it is
 * listening, says so when the microphone is refused, and is not offered where
 * the browser has no speech recognition.
 */

vi.mock('../src/components/ModelPicker', () => ({ ModelPicker: () => null }))
/* the mini jellyfish draws into a canvas happy-dom does not paint */
vi.mock('../src/components/abyss/JellyGlyph', () => ({ JellyGlyph: () => null }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** A stand-in for Chrome's `webkitSpeechRecognition`. */
class FakeRecognition {
  static last: FakeRecognition | null = null
  lang = ''
  continuous = false
  interimResults = false
  onresult: ((event: SpeechResultEventLike) => void) | null = null
  onerror: ((event: SpeechErrorEventLike) => void) | null = null
  onend: (() => void) | null = null
  started = 0
  stopped = 0
  constructor() {
    FakeRecognition.last = this
  }
  start() {
    this.started += 1
  }
  stop() {
    this.stopped += 1
    this.onend?.()
  }
  abort() {}
  /** the recognizer hears `transcript`, settled or still interim */
  hear(transcript: string, isFinal: boolean) {
    this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript }], { isFinal })] })
  }
}

const actions = {
  onPrompt: vi.fn(),
  onImport: vi.fn(),
  onConnectAgents: vi.fn(),
  onAutomations: vi.fn(),
  onIntegrations: vi.fn(),
  onCommunity: vi.fn(),
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  setPromptBoxHidden(false)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  delete (window as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition
  FakeRecognition.last = null
  vi.clearAllMocks()
})

async function render({ speech }: { speech: boolean }) {
  if (speech) (window as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition = FakeRecognition
  await act(async () => root.render(<HomeHero busy={false} actions={actions} focusAt={0} />))
}

const field = () => container.querySelector('textarea')!
const mic = () => container.querySelector<HTMLButtonElement>('[data-slot="home-dictate"]')
const create = () => [...container.querySelectorAll('button')].find((b) => b.textContent === 'Create')!
const ghost = () => container.querySelector('[aria-hidden] > span.truncate')?.textContent ?? null

async function click(button: HTMLButtonElement) {
  await act(async () => button.click())
}

async function type(value: string) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
    setter.call(field(), value)
    field().dispatchEvent(new Event('input', { bubbles: true }))
  })
}

describe('the Home mic', () => {
  it('is not offered where the browser has no speech recognition', async () => {
    await render({ speech: false })
    expect(field()).not.toBeNull()
    expect(mic()).toBeNull()
  })

  it('sits before Create, named, and starts listening on a press', async () => {
    await render({ speech: true })
    const button = mic()!
    expect(button.getAttribute('aria-label')).toBe('Dictate')
    expect(button.getAttribute('aria-pressed')).toBe('false')
    expect(button.compareDocumentPosition(create()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    await click(button)
    expect(FakeRecognition.last?.started).toBe(1)
    expect(mic()!.getAttribute('aria-pressed')).toBe('true')
    expect(mic()!.getAttribute('aria-label')).toBe('Stop dictation')
    expect(mic()!.dataset.listening).toBe('')
  })

  it('streams the words into the field after what was typed, and stops on a second press', async () => {
    await render({ speech: true })
    expect(ghost()).toBe('Pricing page with a yearly toggle')
    await type('Make')
    await click(mic()!)
    const session = FakeRecognition.last!

    await act(async () => session.hear('a pricing page', false))
    expect(field().value).toBe('Make a pricing page')
    await act(async () => session.hear('a pricing page with a yearly toggle', true))
    expect(field().value).toBe('Make a pricing page with a yearly toggle')
    expect(ghost()).toBeNull()

    await click(mic()!)
    expect(session.stopped).toBe(1)
    expect(mic()!.getAttribute('aria-pressed')).toBe('false')
    expect(field().value).toBe('Make a pricing page with a yearly toggle')
    expect(create().disabled).toBe(false)
  })

  it('fills an empty field with the words alone, and typing takes over from the mic', async () => {
    await render({ speech: true })
    await click(mic()!)
    const session = FakeRecognition.last!
    await act(async () => session.hear('a booking flow', false))
    expect(field().value).toBe('a booking flow')

    await type('a booking flow for a clinic')
    expect(session.stopped).toBe(1)
    expect(mic()!.getAttribute('aria-pressed')).toBe('false')
    expect(field().value).toBe('a booking flow for a clinic')
  })

  it('says so when the microphone is refused', async () => {
    await render({ speech: true })
    await click(mic()!)
    const session = FakeRecognition.last!
    await act(async () => {
      session.onerror?.({ error: 'not-allowed' })
      session.onend?.()
    })
    expect(mic()!.getAttribute('aria-pressed')).toBe('false')
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('not-allowed')
    expect(field().value).toBe('')
  })
})
