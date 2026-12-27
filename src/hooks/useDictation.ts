import { useCallback, useEffect, useRef, useState } from 'react'

/* Dictation through the browser's own speech recognition (the Web Speech
   API): Chrome, Edge and Safari ship it, Firefox does not. Nothing is
   installed and no audio reaches our server; the browser streams it to its
   own recognizer. The editor's Talk button and Home's composer both use it. */

/** The slice of a recognition result the hook reads. */
interface SpeechAlternativeLike {
  readonly transcript: string
}
interface SpeechResultLike {
  readonly isFinal: boolean
  readonly length: number
  readonly [index: number]: SpeechAlternativeLike | undefined
}
interface SpeechResultListLike {
  readonly length: number
  readonly [index: number]: SpeechResultLike | undefined
}
export interface SpeechResultEventLike {
  readonly resultIndex: number
  readonly results: SpeechResultListLike
}
export interface SpeechErrorEventLike {
  readonly error: string
}

/** What the hook needs of a `SpeechRecognition` instance. */
export interface SpeechRecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((event: SpeechResultEventLike) => void) | null
  onerror: ((event: SpeechErrorEventLike) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}

export type SpeechRecognitionCtor = new () => SpeechRecognitionLike

/** The browser's recognizer, prefixed or not, or null where there is none. */
export function speechRecognitionCtor(
  scope: object | undefined = typeof window === 'undefined' ? undefined : window,
): SpeechRecognitionCtor | null {
  if (!scope) return null
  const found =
    (scope as { SpeechRecognition?: unknown }).SpeechRecognition ??
    (scope as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition
  return typeof found === 'function' ? (found as SpeechRecognitionCtor) : null
}

/** Every result heard so far, finished or not, as one line of text. */
export function transcriptOf(results: SpeechResultListLike): { text: string; final: boolean } {
  let text = ''
  let final = true
  for (let i = 0; i < results.length; i += 1) {
    const result = results[i]
    if (!result) continue
    text += result[0]?.transcript ?? ''
    if (!result.isFinal) final = false
  }
  return { text: text.replace(/\s+/g, ' ').trim(), final }
}

export interface DictationOptions {
  /** called with the whole transcript of this session each time it grows;
   *  `final` once the recognizer has settled every word in it */
  onTranscript: (text: string, final: boolean) => void
  /** BCP 47 language; the page's, then the browser's, by default */
  lang?: string
}

export interface Dictation {
  /** this browser can dictate: hide the control where it cannot */
  supported: boolean
  listening: boolean
  /** the last failure (`not-allowed` when the microphone was refused) */
  error: string | null
  start(): void
  stop(): void
  /** ends the session at once and hears nothing more of it, not even the words that a
   *  recogniser gives back after `stop` */
  cut(): void
  toggle(): void
}

/**
 * Speech to text in the browser. `start` asks for the microphone the first
 * time, then streams the transcript to `onTranscript` as the person speaks;
 * `stop` (or silence, on some browsers) ends the session. The recognizer is
 * dropped on unmount, so a closed composer never keeps the microphone.
 */
export function useDictation({ onTranscript, lang }: DictationOptions): Dictation {
  const [supported] = useState(() => speechRecognitionCtor() !== null)
  const [listening, setListening] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const recognition = useRef<SpeechRecognitionLike | null>(null)
  /* the last one, ended or not: its words may still be on their way */
  const last = useRef<SpeechRecognitionLike | null>(null)
  /* the latest callback, so a session started on one render reports to the
     component as it is now */
  const report = useRef(onTranscript)
  useEffect(() => {
    report.current = onTranscript
  }, [onTranscript])

  const stop = useCallback(() => {
    recognition.current?.stop()
  }, [])

  const cut = useCallback(() => {
    const session = last.current
    last.current = null
    recognition.current = null
    if (!session) return
    session.onresult = null
    session.onerror = null
    session.onend = null
    session.abort()
    setListening(false)
  }, [])

  const start = useCallback(() => {
    const Ctor = speechRecognitionCtor()
    if (!Ctor || recognition.current) return
    if (last.current) last.current.onresult = null
    const session = new Ctor()
    session.lang = lang ?? (document.documentElement.lang || navigator.language || 'en-US')
    session.continuous = true
    session.interimResults = true
    session.onresult = (event) => {
      const { text, final } = transcriptOf(event.results)
      report.current(text, final)
    }
    session.onerror = (event) => {
      /* "no-speech" and "aborted" end a session without anything going wrong */
      if (event.error !== 'no-speech' && event.error !== 'aborted') setError(event.error)
    }
    session.onend = () => {
      if (recognition.current === session) recognition.current = null
      setListening(false)
    }
    recognition.current = session
    last.current = session
    setError(null)
    try {
      session.start()
      setListening(true)
    } catch (caught) {
      /* a second start while the browser still holds the last session */
      recognition.current = null
      setError(caught instanceof Error ? caught.message : 'start-failed')
    }
  }, [lang])

  const toggle = useCallback(() => {
    if (recognition.current) stop()
    else start()
  }, [start, stop])

  useEffect(() => cut, [cut])

  return { supported, listening, error, start, stop, cut, toggle }
}
