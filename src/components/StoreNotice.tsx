import { useEffect, useRef } from 'react'
import { useStore, type NoticeAction } from '../lib/store'
import { Toast, ToastAction } from './ui/toast'
import { Tooltip } from './ui/tooltip'

/** The word of a notice. While nothing else has the keyboard, the first Tab goes to
 *  it: it is the last thing of the page, and leaves after a while. */
export function NoticeWord({
  label,
  run,
  isOff = false,
  reason,
}: NoticeAction & {
  /** it does nothing for now, and stays in reach so that `reason` can be read */
  isOff?: boolean
  reason?: string
}) {
  const word = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Tab' || e.shiftKey || document.activeElement !== document.body) return
      e.preventDefault()
      e.stopImmediatePropagation()
      word.current?.focus()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
  return (
    <span data-notice-action="" className="flex">
      <Tooltip label={reason} disabled={!reason} side="top">
        <ToastAction
          ref={word}
          aria-disabled={isOff || undefined}
          className={isOff ? 'cursor-default opacity-60' : undefined}
          onClick={() => {
            if (isOff) return
            useStore.setState({ notice: null })
            run()
          }}
        >
          {label}
        </ToastAction>
      </Tooltip>
    </span>
  )
}

/** A notice of the app on a page that is no canvas: a comment written there may leave from here. */
export function StoreNotice() {
  const notice = useStore((s) => s.notice)
  if (!notice) return null
  return (
    <Toast>
      {notice.text}
      {notice.action && <NoticeWord {...notice.action} />}
    </Toast>
  )
}
