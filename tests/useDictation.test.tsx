// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  speechRecognitionCtor,
  transcriptOf,
  useDictation,
  type Dictation,
  type SpeechErrorEventLike,
  type SpeechResultEventLike,
} from '../src/hooks/useDictation'

/**
 * Talk's dictation: the browser's speech recognition streams the transcript
 * to the caller, and where the browser has none the control is not offered.
 */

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
  aborted = 0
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
  abort() {
    this.aborted += 1
  }
  /** the recognizer hears `parts`, each settled or still interim */
  hear(...parts: Array<[string, boolean]>) {
    const results = parts.map(([transcript, isFinal]) => Object.assign([{ transcript }], { isFinal }))
    this.onresult?.({ resultIndex: 0, results })
  }
}

let container: HTMLDivElement
let root: Root | null = null
let latest: Dictation

function Probe({ onTranscript }: { onTranscript: (text: string, final: boolean) => void }) {
  latest = useDictation({ onTranscript, lang: 'en-GB' })
  return <span data-listening={latest.listening ? '' : undefined} />
}

async function render(onTranscript = vi.fn()) {
  container = document.createElement('div')
  document.body.append(container)
  const created = createRoot(container)
  root = created
  await act(async () => created.render(<Probe onTranscript={onTranscript} />))
  return onTranscript
}

afterEach(async () => {
  const stale = root
  root = null
  if (stale) await act(async () => stale.unmount())
  container?.remove()
  delete (window as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition
  delete (window as { SpeechRecognition?: unknown }).SpeechRecognition
  FakeRecognition.last = null
})

describe('speechRecognitionCtor', () => {
  it('finds the standard or the prefixed recognizer, else none', () => {
    expect(speechRecognitionCtor({})).toBeNull()
    expect(speechRecognitionCtor({ webkitSpeechRecognition: FakeRecognition })).toBe(FakeRecognition)
    expect(speechRecognitionCtor({ SpeechRecognition: FakeRecognition })).toBe(FakeRecognition)
    expect(speechRecognitionCtor({ SpeechRecognition: 'nope' })).toBeNull()
  })
})

describe('transcriptOf', () => {
  it('joins every result and is final only once all are', () => {
    const settled = Object.assign([{ transcript: 'make the hero ' }], { isFinal: true })
    const interim = Object.assign([{ transcript: ' calmer' }], { isFinal: false })
    expect(transcriptOf([settled, interim])).toEqual({ text: 'make the hero calmer', final: false })
    expect(transcriptOf([settled])).toEqual({ text: 'make the hero', final: true })
  })
})

describe('useDictation', () => {
  it('is unsupported where the browser has no speech recognition', async () => {
    await render()
    expect(latest.supported).toBe(false)
    await act(async () => latest.start())
    expect(latest.listening).toBe(false)
  })

  it('streams the transcript while listening, then stops', async () => {
    ;(window as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition = FakeRecognition
    const onTranscript = await render()
    expect(latest.supported).toBe(true)

    await act(async () => latest.toggle())
    const session = FakeRecognition.last!
    expect(session.started).toBe(1)
    expect(session.continuous).toBe(true)
    expect(session.interimResults).toBe(true)
    expect(session.lang).toBe('en-GB')
    expect(latest.listening).toBe(true)
    expect(container.querySelector('[data-listening]')).not.toBeNull()

    await act(async () => session.hear(['a calmer', false]))
    expect(onTranscript).toHaveBeenLastCalledWith('a calmer', false)
    await act(async () => session.hear(['a calmer hero', true]))
    expect(onTranscript).toHaveBeenLastCalledWith('a calmer hero', true)

    await act(async () => latest.toggle())
    expect(session.stopped).toBe(1)
    expect(latest.listening).toBe(false)
  })

  it('cuts a session: no word that comes late, even from one that has stopped, nor from the one before', async () => {
    ;(window as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition = FakeRecognition
    const onTranscript = await render()
    await act(async () => latest.start())
    const first = FakeRecognition.last!
    await act(async () => latest.cut())
    expect([first.aborted, latest.listening]).toEqual([1, false])
    await act(async () => first.hear(['late', true]))
    expect(onTranscript).not.toHaveBeenCalled()

    await act(async () => latest.start())
    const second = FakeRecognition.last!
    await act(async () => latest.stop())
    /* a browser gives back what it was still working out */
    await act(async () => second.hear(['kept', true]))
    expect(onTranscript).toHaveBeenLastCalledWith('kept', true)
    await act(async () => latest.start())
    await act(async () => second.hear(['kept twice', true]))
    expect(onTranscript).toHaveBeenCalledTimes(1)
    await act(async () => latest.stop())
    await act(async () => latest.cut())
    await act(async () => FakeRecognition.last!.hear(['late', true]))
    expect(onTranscript).toHaveBeenCalledTimes(1)
  })

  it('reports a refused microphone and ignores a quiet end', async () => {
    ;(window as { SpeechRecognition?: unknown }).SpeechRecognition = FakeRecognition
    await render()
    await act(async () => latest.start())
    const session = FakeRecognition.last!
    await act(async () => session.onerror?.({ error: 'no-speech' }))
    expect(latest.error).toBeNull()
    await act(async () => {
      session.onerror?.({ error: 'not-allowed' })
      session.onend?.()
    })
    expect(latest.error).toBe('not-allowed')
    expect(latest.listening).toBe(false)
  })

  it('lets go of the microphone on unmount', async () => {
    ;(window as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition = FakeRecognition
    await render()
    await act(async () => latest.start())
    const session = FakeRecognition.last!
    const stale = root!
    root = null
    await act(async () => stale.unmount())
    expect(session.aborted).toBe(1)
  })
})
