import { useLayoutEffect, useState, type Ref } from 'react'
import type { Presence } from '../../../shared/types'
import { useOpenThreadCount } from '../../hooks/use-open-threads'
import type { EditorShell } from '../../lib/editorShell'
import { shareFit, upTo99 } from '../../lib/headFaces'
import { useT } from '../../lib/i18n'
import { PRESENT_SHORTCUT_HINT } from '../../lib/keys'
import { cn } from '@/lib/utils'
import { Button } from '../ui/button'
import { CommentIcon, PanelRightIcon, PlayIcon, ShareIcon } from '../ui/icons'
import { Tooltip } from '../ui/tooltip'
import { Ground, useHeadGround } from './HeadGround'
import { HeadFaces, type Me } from './HeadFaces'

/* the air at the two ends of the head, and what the button of the column takes */
const END = 12
const START = 16
const FOLD = { start: 10, width: 28, gap: 6 }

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
 * The head at the top right of the editor, on a computer: the button of the column,
 * who is here, the zoom, the comments, Play and Share. Nothing moves it. The faces have the room the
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
  onFold,
  hidden,
  zoomSlot,
  play,
  onRenameSelf,
  commentsOpen,
  onComments,
  onPlay,
  onShare,
}: {
  guest: boolean
  me: Me
  others: Presence[]
  place: EditorShell['head']
  /** its column is open under it */
  onColumn: boolean
  /** folds the column or opens it again; a guest has none, and no button */
  onFold?: () => void
  /** ⌘. has hidden the chrome: display:none, so the Stage still has its figure to write */
  hidden: boolean
  /** where the Stage draws the zoom and its menu */
  zoomSlot: Ref<HTMLSpanElement>
  play: PlayFrom
  onRenameSelf: () => void
  /** the comments are in the column, in view */
  commentsOpen: boolean
  /** opens them, and closes them again */
  onComments: () => void
  onPlay: () => void
  onShare: () => void
}) {
  const t = useT()
  const ground = useHeadGround(onColumn)
  const [rest, restWidth] = useWidth()
  const [shareWord, shareWidth] = useWidth()
  const share = shareFit(place.width, shareWidth)
  const tight = share === 'tight'
  const start = onFold ? FOLD.start : START
  const faces = place.width - start - END - (onFold ? FOLD.width + FOLD.gap : 0) - restWidth
  return (
    <header
      data-people-head=""
      data-tight={tight || undefined}
      {...ground.backdrop}
      className={cn(
        'group/head pointer-events-none absolute z-40 flex h-12 items-center',
        /* the air inside the zoom, the comments and Play */
        tight ? '[--head-air:3px]' : '[--head-air:6px]',
        /* the ring a face stands off with is the colour behind it */
        onColumn ? '[--surface:var(--paper)]' : '[--surface:var(--head-ground)]',
        hidden && 'hidden',
      )}
      style={{ ...place, paddingLeft: start, paddingRight: END, ...ground.style }}
    >
      {onFold && <FoldButton open={onColumn} onFold={onFold} />}
      <HeadFaces me={guest ? null : me} others={others} room={faces} onRenameSelf={onRenameSelf} />
      <span ref={rest} className="ml-auto flex flex-none items-center">
        <span ref={zoomSlot} className="contents" />
        {!guest && <CommentsButton on={commentsOpen} onToggle={onComments} />}
        <PlayButton guest={guest} from={play} onPlay={onPlay} />
        {!guest && (
          <Ground className="ml-2 group-data-tight/head:ml-0.5">
            <Tooltip label={share === 'glyph' ? t('canvas.share') : undefined} side="bottom" align="end">
              {share === 'glyph' ? (
                <Button data-share="" size="icon" aria-label={t('canvas.share')} className="press" onClick={onShare}>
                  <ShareIcon />
                </Button>
              ) : (
                <Button data-share="" className="press group-data-tight/head:px-2" onClick={onShare}>
                  {t('canvas.share')}
                </Button>
              )}
            </Tooltip>
            {/* the word alone, unseen: it is measured also while the glyph stands for it */}
            <span ref={shareWord} aria-hidden className="invisible absolute text-body font-medium whitespace-nowrap">
              {t('canvas.share')}
            </span>
          </Ground>
        )}
      </span>
    </header>
  )
}

/** The button of the column. It stays at its place, and its name is what it will
 *  do: said once, so no `aria-expanded` on top. */
function FoldButton({ open, onFold }: { open: boolean; onFold: () => void }) {
  const t = useT()
  const label = open ? t('editor.rightColumnFold') : t('editor.rightColumnOpen')
  return (
    <Ground className="mr-1.5 flex-none">
      <Tooltip label={label} side="bottom">
        <Button variant="bare" size="icon" data-right-toggle="" aria-label={label} className="press" onClick={onFold}>
          <PanelRightIcon />
        </Button>
      </Tooltip>
    </Ground>
  )
}

/** The comments of the page, and how many are still open. It keeps a fill while they
 *  are in view. */
function CommentsButton({ on, onToggle }: { on: boolean; onToggle: () => void }) {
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
          aria-pressed={on}
          className="press gap-1 aria-pressed:bg-fill-2 px-(--head-air) font-normal text-ink tabular-nums group-data-tight/head:gap-[3px] md:px-(--head-air)"
          onClick={onToggle}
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
