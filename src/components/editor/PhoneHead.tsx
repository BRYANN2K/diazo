import type { ReactNode } from 'react'
import { useOpenThreadCount } from '../../hooks/use-open-threads'
import { useVisibleWindow } from '../../hooks/use-visible-window'
import { openAskView } from '../../lib/askOpen'
import { useT } from '../../lib/i18n'
import { closeWindow } from '../../lib/markWindow'
import { closeThread } from '../../lib/openThread'
import { stopPointingAgain, usePointAgain } from '../../lib/pointAgain'
import { canEditOpenCanvas, useStore } from '../../lib/store'
import { headGivesWay } from '../../lib/visibleWindow'
import { Button } from '../ui/button'
import { IconButton } from '../ui/icon-button'
import { CommentIcon, XIcon } from '../ui/icons'
import { SheetDescription, SheetTitle } from '../ui/sheet'
import { cn } from '@/lib/utils'
import { Reconnecting } from './CanvasTitle'

/**
 * The head of a phone for something one does and then leaves: a bar as wide as the
 * screen, with a cross, a name, one line under it and what stands at the right.
 */
export function PhoneHead({
  close,
  title,
  line,
  end,
  inSheet = false,
}: {
  close: { label: string; onClose: () => void }
  title: string
  line: ReactNode
  end?: ReactNode
  /** at the top of a page of its own, which it names */
  inSheet?: boolean
}) {
  const seen = useVisibleWindow()
  if (!inSheet && headGivesWay(seen)) return null
  return (
    <header
      data-phone-head=""
      data-keeps-window=""
      className={cn(
        'flex min-h-14 flex-none items-center gap-1 border-b border-line bg-paper px-1.5 pt-[env(safe-area-inset-top)]',
        !inSheet && 'absolute inset-x-0 z-40',
      )}
      style={inSheet ? undefined : { top: seen.top }}
    >
      <IconButton
        data-phone-head-close=""
        aria-label={close.label}
        className="size-11 flex-none"
        onClick={close.onClose}
      >
        <XIcon size={20} />
      </IconButton>
      <div className="min-w-0 flex-1 px-1">
        {inSheet ? (
          <>
            <SheetTitle className="m-0">{title}</SheetTitle>
            <SheetDescription className="m-0 text-body">{line}</SheetDescription>
          </>
        ) : (
          <>
            <h2 className="m-0 text-heading font-medium text-ink">{title}</h2>
            <p className="m-0 text-body text-ink-2">{line}</p>
          </>
        )}
      </div>
      {end}
    </header>
  )
}

/** The head while the pen is on: it puts Mark away, and counts the comments that open
 *  the list. */
export function MarkHead({ canvasId, connected }: { canvasId: string; connected: boolean }) {
  const t = useT()
  const open = useOpenThreadCount()
  const canEdit = useStore(canEditOpenCanvas)
  const isPointing = usePointAgain((s) => s.id !== null)

  function close() {
    /* the thing this comment is about stays as it was */
    if (isPointing) return stopPointingAgain()
    closeWindow()
    closeThread()
    useStore.getState().setTool('select')
  }

  return (
    <PhoneHead
      close={{ label: t('ink.putAway'), onClose: close }}
      title={t('canvas.toolMark')}
      line={connected ? t(canEdit ? 'ink.oneFinger' : 'ink.commentOnly') : <Reconnecting />}
      end={
        open > 0 && (
          <Button
            data-head-comments=""
            variant="bare"
            aria-label={t('canvas.commentsOpen', { open })}
            className="h-11 min-w-11 flex-none gap-1.5 px-2.5 font-normal text-ink tabular-nums"
            onClick={() => openAskView(canvasId, 'comments')}
          >
            <CommentIcon size={20} />
            {open > 99 ? '99+' : open}
          </Button>
        )
      }
    />
  )
}
