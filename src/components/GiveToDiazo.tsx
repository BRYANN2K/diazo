import { useRef } from 'react'
import { DEFAULT_ROLE_ID, roleName } from '../../shared/agents'
import { askForComments, useAsking } from '../lib/askAgent'
import { useT } from '../lib/i18n'
import { OnlineButton } from './OnlineButton'

const DIAZO = roleName(DEFAULT_ROLE_ID)

/** Where the keyboard goes once the button is gone: the thread, or the row of the comment. */
const homeOf = (button: HTMLElement | null) =>
  button?.closest<HTMLElement>('[data-comment-popover]') ??
  button?.closest('[data-thread-row]')?.querySelector<HTMLElement>('[data-comment-row]')

/**
 * "Give it to Diazo": the comments that wait for an outside agent, `from`, are asked of Diazo,
 * for one task of the person who presses. It is there for who can edit: its caller says so.
 */
export function GiveToDiazo({
  canvasId,
  from,
  commentIds,
}: {
  canvasId: string
  from: string
  commentIds: readonly string[]
}) {
  const t = useT()
  const button = useRef<HTMLButtonElement>(null)
  const isAsking = useAsking((s) => s.agent !== null)
  if (!commentIds.length) return null

  async function give() {
    const hadKeyboard = document.activeElement === button.current
    const home = homeOf(button.current)
    await askForComments(canvasId, DIAZO, commentIds, from)
    /* the room may have taken the button away before the answer, or right after it */
    requestAnimationFrame(() => {
      const isLost = !document.activeElement || document.activeElement === document.body
      if (hadKeyboard && isLost) (button.current ?? home)?.focus({ preventScroll: true })
    })
  }
  return (
    <OnlineButton
      ref={button}
      size="sm"
      data-give-to-diazo={commentIds.length}
      className="flex-none"
      disabled={isAsking}
      onClick={() => void give()}
    >
      {t('stage.giveTo', { agent: DIAZO, count: commentIds.length })}
    </OnlineButton>
  )
}
