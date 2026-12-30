import { useRef, type KeyboardEvent } from 'react'
import type { ElementComment } from '../../shared/types'
import { copyCommentLink } from '../lib/commentLink'
import { useNoConnection } from '../lib/connection'
import { goToComment } from '../lib/goToComment'
import { useT } from '../lib/i18n'
import { keepEscape } from '../lib/keys'
import { openAgain } from '../lib/openAgain'
import { canCommentOpenCanvas, useStore } from '../lib/store'
import { ContextMenuRow } from './ContextMenuRow'
import { PutBackLines } from './PutBackLines'
import { ContextMenuContent, ContextMenuSeparator } from './ui/context-menu'
import { CheckIcon, CommentIcon, LinkIcon, TargetIcon } from './ui/icons'

/** The menu key and Shift F10, on a line or on a pin. A Mac has neither by itself, and
 *  whatever listens to a right click hears this one. */
export function openMenuByKey(e: KeyboardEvent<HTMLElement>): boolean {
  const isMenuKey = e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)
  if (!isMenuKey || e.target !== e.currentTarget) return false
  e.preventDefault()
  e.stopPropagation()
  const { left, bottom } = e.currentTarget.getBoundingClientRect()
  e.currentTarget.dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: left + 12, clientY: bottom - 4 }),
  )
  return true
}

/**
 * The one menu of a comment, on its line in the list and on its pin: open it, copy its link,
 * solve it. A solved one has "Open again" and "Go to it" in their place, between the two lines
 * of the page before it when an agent did it.
 */
export function CommentMenuContent({
  root,
  onOpen,
  onSolve,
}: {
  root: ElementComment
  onOpen: (byKeyboard: boolean) => void
  onSolve: () => void
}) {
  const t = useT()
  const canComment = useStore(canCommentOpenCanvas)
  const offline = useNoConnection() && t('common.noConnection')
  const byKeyboard = useRef(false)
  /* the thread that one opens has the keyboard, and not what the menu was opened on */
  const isLeaving = useRef(false)
  const open = () => {
    isLeaving.current = true
    onOpen(byKeyboard.current)
  }
  return (
    <ContextMenuContent
      data-comment-menu={root.id}
      onEscapeKeyDown={keepEscape}
      onKeyDown={() => void (byKeyboard.current = true)}
      onPointerMove={() => void (byKeyboard.current = false)}
      onCloseAutoFocus={(e) => {
        if (isLeaving.current) e.preventDefault()
        isLeaving.current = false
      }}
    >
      <PutBackLines comment={root}>
        {root.resolvedAt ? (
          <>
            {canComment && (
              <ContextMenuRow
                icon={<CommentIcon />}
                label={t('stage.openAgain')}
                blocked={offline}
                onSelect={() => void openAgain(root.id)}
              />
            )}
            <ContextMenuRow icon={<TargetIcon />} label={t('stage.goToIt')} onSelect={() => goToComment(root)} />
          </>
        ) : (
          <ContextMenuRow icon={<CommentIcon />} label={t('stage.openThread')} keys="Enter" onSelect={open} />
        )}
        <ContextMenuRow
          icon={<LinkIcon />}
          label={t('stage.copyCommentLink')}
          onSelect={() => void copyCommentLink(root)}
        />
      </PutBackLines>
      {canComment && !root.resolvedAt && (
        <>
          <ContextMenuSeparator />
          <ContextMenuRow icon={<CheckIcon />} label={t('stage.solve')} blocked={offline} onSelect={onSolve} />
        </>
      )}
    </ContextMenuContent>
  )
}
