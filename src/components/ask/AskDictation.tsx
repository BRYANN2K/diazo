import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { useIsMobile, phoneLayout } from '../../hooks/use-mobile'
import { useDictation } from '../../hooks/useDictation'
import { openAskField, useAskFieldInView } from '../../lib/askOpen'
import { follow, hear, moveCaret, type Heard } from '../../lib/heardWords'
import { t as translate, useT } from '../../lib/i18n'
import { canEditOpenCanvas, useStore } from '../../lib/store'

interface AskDictationState {
  /** this browser can listen: a button is left out where it cannot */
  supported: boolean
  listening: boolean
  toggle(): void
  /** ends it, and keeps the words that are still on their way */
  stop(): void
  /** ends it, and hears nothing more: what was said has gone, or is somebody else's */
  cut(): void
}

const DEAF: AskDictationState = { supported: false, listening: false, toggle() {}, stop() {}, cut() {} }
const AskDictationContext = createContext(DEAF)

export const useAskDictation = () => useContext(AskDictationContext)

/**
 * The one dictation of a canvas, whichever button started it: the microphone of
 * the field, or Talk in the bar of a phone. A browser listens for one at a time. It writes in the draft
 * of the conversation, and stops once the field is out of view.
 */
export function AskDictation({ canvasId, guest, children }: { canvasId: string; guest: boolean; children: ReactNode }) {
  const t = useT()
  const phone = useIsMobile()
  const canEdit = useStore((s) => !guest && canEditOpenCanvas(s))
  const inView = useAskFieldInView() && canEdit
  const heard = useRef<Heard | null>(null)
  /* a phone's sheet comes with the first words, so it has not left before them */
  const awaitsWords = useRef(false)

  const onTranscript = useCallback(
    (said: string) => {
      if (!said) return
      if (awaitsWords.current) {
        awaitsWords.current = false
        openAskField()
      }
      heard.current = write(canvasId, heard.current, said)
    },
    [canvasId],
  )
  const { supported, listening, error, start, stop, cut } = useDictation({ onTranscript })

  const toggle = useCallback(() => {
    if (listening) return stop()
    heard.current = null
    awaitsWords.current = phoneLayout()
    /* a draft kept from before a reload is there before the first words */
    useStore.getState().hydrateComposerDraft(canvasId)
    start()
  }, [canvasId, listening, start, stop])

  useEffect(() => {
    if (listening && !inView && !(phone && awaitsWords.current)) stop()
  }, [listening, inView, phone, stop])
  useEffect(() => cut, [canvasId, cut])
  useEffect(
    () =>
      useStore.subscribe(({ composerDrafts }) => {
        const draft = composerDrafts[canvasId] ?? ''
        if (heard.current && draft !== heard.current.draft) heard.current = follow(heard.current, draft)
      }),
    [canvasId],
  )
  useEffect(() => {
    if (error) useStore.getState().pushNotice(translate('editor.talkDenied', { error }))
  }, [error])

  /* silence can end it, or a click far from its button: both are said */
  const [used, setUsed] = useState(false)
  if (listening && !used) setUsed(true)

  const value = useMemo(() => ({ supported, listening, toggle, stop, cut }), [supported, listening, toggle, stop, cut])
  return (
    <AskDictationContext value={value}>
      {children}
      <span role="status" data-dictation-status="" className="sr-only">
        {listening ? t('editor.talkListening') : used && t('editor.talkStopped')}
      </span>
    </AskDictationContext>
  )
}

/** Puts what was heard in the draft. A caret in the field stays where the person has it:
 *  a value that is set from outside would send it to the end. */
function write(canvasId: string, last: Heard | null, said: string): Heard {
  const s = useStore.getState()
  const draft = s.composerDrafts[canvasId] ?? ''
  const next = hear(last, draft, said)
  if (next.draft === draft) return next
  const focused = document.activeElement
  const field = focused instanceof HTMLTextAreaElement && focused.closest('[data-ask-field]') ? focused : null
  const caret = field && ([field.selectionStart, field.selectionEnd] as const)
  flushSync(() => s.setComposerDraft(canvasId, next.draft))
  if (!field || !caret) return next
  /* the words as they were in that draft: none yet, or in the place they still have */
  const was = placeIn(next, draft)
  field.setSelectionRange(moveCaret(caret[0], was, next), moveCaret(caret[1], was, next))
  return next
}

/** What the new words took the place of, in the draft from before. */
function placeIn(next: Heard, draft: string): { at: number; words: string } {
  const after = next.draft.length - (next.at + next.words.length)
  const end = draft.length - after
  const at = Math.min(next.at, end)
  return { at, words: draft.slice(at, end) }
}
