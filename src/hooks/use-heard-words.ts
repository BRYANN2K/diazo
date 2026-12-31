import { useCallback, useEffect, useRef, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { follow, putHeard, type Heard } from '../lib/heardWords'
import { t } from '../lib/i18n'
import { useStore } from '../lib/store'
import { useDictation } from './useDictation'

/** The microphone of one field: what it hears goes after the words that are there, once.
 *  It hears nothing more once its field is gone. */
export function useHeardWords({
  field,
  read,
  write,
}: {
  field: RefObject<HTMLTextAreaElement | null>
  /** the words as they are now */
  read: () => string
  write: (next: string) => void
}) {
  const heard = useRef<Heard | null>(null)
  const onTranscript = useCallback(
    (said: string) => {
      if (!said) return
      const el = field.current
      const caretIn = el && document.activeElement === el ? el : null
      heard.current = putHeard(caretIn, read(), heard.current, said, (next) => flushSync(() => write(next)))
    },
    [field, read, write],
  )
  const { supported, listening, error, start, stop, cut } = useDictation({ onTranscript })

  useEffect(() => {
    if (error) useStore.getState().pushNotice(t('editor.talkDenied', { error }))
  }, [error])

  return {
    supported,
    listening,
    cut,
    toggle: () => {
      if (listening) return stop()
      heard.current = null
      start()
    },
    /** told of each change somebody types, so that the next words go where they belong */
    typed: (next: string) => {
      if (heard.current) heard.current = follow(heard.current, next)
    },
  }
}
