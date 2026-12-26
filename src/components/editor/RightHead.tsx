import { useLayoutEffect, useState, type Ref } from 'react'
import type { Presence } from '../../../shared/types'
import { useOpenThreadCount } from '../../lib/comments'
import { RIGHT_W, type EditorShell } from '../../lib/editorShell'
import { upTo99 } from '../../lib/headFaces'
import { useT } from '../../lib/i18n'
import { PRESENT_SHORTCUT_HINT } from '../../lib/keys'
import { cn } from '@/lib/utils'
import { Button } from '../ui/button'
import { CommentIcon, PlayIcon } from '../ui/icons'
import { Tooltip } from '../ui/tooltip'
import { Ground, useHeadGround } from './HeadGround'
import { HeadFaces, type Me } from './HeadFaces'

/* 16px of air at the left, 12 at the right: 240px for everything */
const ROOM = RIGHT_W - 16 - 12
/* With a word longer than this in Share ("Compartilhar" is 80px), one face, 1600%
   and 99 comments would not fit in 240px: the air inside the buttons gives way,
   whatever the zoom and the comments say, so that nothing slides when they change */
const LONG_SHARE = 52

/** How wide a thing is, kept up to date; 0 until it is measured. While ⌘. hides
 *  it, it keeps the last answer. */
function useWidth(): [ref: Ref<HTMLSpanElement>, width: number] {
  const [el, setEl] = useState<HTMLSpanElement | null>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    if (!el) return
    const read = () => {
      const now = el.getBoundingClientRect().width
      if (now) setWidth(now)
    }
    read()
    const sizes = new ResizeObserver(read)
    sizes.observe(el)
    return () => sizes.disconnect()
  }, [el])
  return [setEl, width]
}

interface PlayFrom {
  /** the frame Play starts on, if any */
  frame: string | null
  /** it is the selected frame rather than the start of the flow */
  selected: boolean
}

/**
 * The head at the top right of the editor, on a computer: who is here, the zoom,
 * the comments, Play and Share. Nothing moves it. The faces have the room the
 * rest leaves, and the rest is never cut. With no column under it, each thing
 * lies on the colour of the ground and the rest is canvas, like the head at the
 * left (HeadGround).
 */
export function RightHead({
  guest,
  me,
  others,
  place,
  onColumn,
  hidden,
  zoomSlot,
  play,
  onRenameSelf,
  onComments,
  onPlay,
  onShare,
}: {
  guest: boolean
  me: Me
  others: Presence[]
  place: EditorShell['head']
  /** the settings are open under it */
  onColumn: boolean
  /** ⌘. has hidden the chrome: display:none, so the Stage still has its figure to write */
  hidden: boolean
  /** where the Stage draws the zoom and its menu */
  zoomSlot: Ref<HTMLSpanElement>
  play: PlayFrom
  onRenameSelf: () => void
  onComments: () => void
  onPlay: () => void
  onShare: () => void
}) {
  const t = useT()
  const ground = useHeadGround(onColumn)
  const [rest, restWidth] = useWidth()
  const [shareWord, shareWidth] = useWidth()
  const tight = shareWidth > LONG_SHARE
  return (
    <header
      data-people-head=""
      data-tight={tight || undefined}
      {...ground.backdrop}
      className={cn(
        'group/head pointer-events-none absolute z-40 flex h-12 items-center justify-between pr-3 pl-4',
        /* the air inside the zoom, the comments and Play */
        tight ? '[--head-air:3px]' : '[--head-air:6px]',
        /* the ring a face stands off with is the colour behind it */
        onColumn ? '[--surface:var(--paper)]' : '[--surface:var(--head-ground)]',
        hidden && 'hidden',
      )}
      style={{ ...place, width: RIGHT_W, ...ground.style }}
    >
      <HeadFaces me={guest ? null : me} others={others} room={ROOM - restWidth} onRenameSelf={onRenameSelf} />
      <span ref={rest} className="ml-auto flex flex-none items-center">
        <span ref={zoomSlot} className="contents" />
        {!guest && <CommentsButton onOpen={onComments} />}
        <PlayButton guest={guest} from={play} onPlay={onPlay} />
        {!guest && (
          <Ground className="ml-2 group-data-tight/head:ml-0.5">
            <Button data-share="" className="press group-data-tight/head:px-2" onClick={onShare}>
              <span ref={shareWord}>{t('canvas.share')}</span>
            </Button>
          </Ground>
        )}
      </span>
    </header>
  )
}

/** The comments of the page, and how many are still open. */
function CommentsButton({ onOpen }: { onOpen: () => void }) {
  const t = useT()
  const open = useOpenThreadCount()
  const label = open ? t('canvas.commentsOpen', { open }) : t('canvas.comments')
  return (
    <Ground>
      <Tooltip label={label} side="bottom">
        <Button
          variant="bare"
          data-head-comments=""
          aria-label={label}
          className="press gap-1 px-(--head-air) font-normal text-ink tabular-nums group-data-tight/head:gap-[3px] md:px-(--head-air)"
          onClick={onOpen}
        >
          <CommentIcon />
          {open > 0 && upTo99(open)}
        </Button>
      </Tooltip>
    </Ground>
  )
}

/** Play: a glyph, or for a guest an outlined button with its word. */
function PlayButton({ guest, from, onPlay }: { guest: boolean; from: PlayFrom; onPlay: () => void }) {
  const t = useT()
  const what = from.selected ? t('canvas.presentFromFrame') : t('canvas.presentPrototype')
  return (
    <Ground className={guest ? 'ml-0.5' : undefined}>
      <Tooltip
        label={from.frame ? `${what} · ${PRESENT_SHORTCUT_HINT}` : t('canvas.addFrameToPresent')}
        side="bottom"
        align="end"
      >
        {/* a button that is off has no pointer events: the span keeps the tip */}
        <span className="inline-flex">
          <Button
            data-head-play=""
            variant={guest ? 'default' : 'bare'}
            size={guest ? 'md' : 'icon'}
            aria-label={guest ? undefined : t('canvas.presentPrototypeLabel')}
            disabled={!from.frame}
            className={cn('press', !guest && 'group-data-tight/head:w-6')}
            onClick={onPlay}
          >
            <PlayIcon />
            {guest && t('canvas.play')}
          </Button>
        </span>
      </Tooltip>
    </Ground>
  )
}
