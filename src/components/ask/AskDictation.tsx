import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { useIsMobile, phoneLayout } from '../../hooks/use-mobile'
import { useDictation } from '../../hooks/useDictation'
import { openAskField, useAskFieldInView } from '../../lib/askOpen'
import { follow, putHeard, type Heard } from '../../lib/heardWords'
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

/** Puts what was heard in the draft. */
function write(canvasId: string, last: Heard | null, said: string): Heard {
  const s = useStore.getState()
  const focused = document.activeElement
  const field = focused instanceof HTMLTextAreaElement && focused.closest('[data-ask-field]') ? focused : null
  return putHeard(field, s.composerDrafts[canvasId] ?? '', last, said, (draft) =>
    flushSync(() => s.setComposerDraft(canvasId, draft)),
  )
}
