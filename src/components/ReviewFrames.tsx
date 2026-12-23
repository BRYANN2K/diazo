import { useCallback, useMemo, useRef, useState } from 'react'
import type { ReviewDecision, Run, RunFrame } from '../../shared/runs'
import { useFrameSides } from '@/hooks/use-frame-sides'
import { useKeepFocus } from '@/hooks/use-keep-focus'
import type { Deciding, RunReview } from '@/hooks/use-run-review'
import { useSize } from '@/hooks/use-size'
import { cn } from '@/lib/utils'
import { isCanvasElement } from '../lib/drawing'
import { changeWords, frameChange } from '../lib/frameChange'
import type { Size } from '../lib/framePair'
import { FramePreviewCache } from '../lib/framePreviews'
import { goToFrame } from '../lib/goTo'
import { isPending, splitFrames } from '../lib/runFrames'
import { useT, type Translate } from '../lib/i18n'
import { useStore } from '../lib/store'
import { CompareFrames } from './CompareFrames'
import { FrameImage } from './FrameImage'
import { FramePair, LEFT_EDGE, NoPicture } from './FramePair'
import { FrameFate, onItsWay, wayBack } from './RunFrames'
import { Button } from './ui/button'
import { Skeleton } from './ui/skeleton'

/* The frames a run left, to look at before anything is decided. One it changed
   is open, as it was before the run and as the run left it, with what changed
   said in a line; a click shows the two as large as the window allows. One it
   made is looked at on the canvas, beside this: alone it is a line, among
   others a small picture that goes there. Where the panel covers the canvas (a
   phone) the picture is a large one. It asks for one decision, on the lot: a
   frame's own are under the pointer, for who wants to tell them apart, and the
   components made for a page go with it. A run that was stopped or failed asks
   nothing: its frames can only be put back. */

/** The most frames read to say what changed in them. The others are when they
 *  are opened: a run may have been over the whole canvas. */
const READ_AHEAD = 12
/** Narrower than this, the pictures go over the words. */
const NARROW = 480
/** The rows shown of a run that went over more frames than that and one. */
const SHOWN = 3

const SIDE: Size = { width: 180, height: 180 }
const THUMB: Size = { width: 72, height: 45 }

/** The list's own small pictures (FrameImage). */
const thumbs = new FramePreviewCache(undefined, 120, 8 * 1024 * 1024)

export interface ReviewFramesProps {
  run: Run
  review: Pick<RunReview, 'frames' | 'loading' | 'decide' | 'deciding'>
  canEdit: boolean
  /** what decides on them all, or on the only one, stands elsewhere */
  footElsewhere?: boolean
  /** every frame has its row from the start, the components too */
  all?: boolean
}

export function ReviewFrames({ run, review, canEdit, footElsewhere = false, all = false }: ReviewFramesProps) {
  const t = useT()
  const components = useStore((s) => s.canvas?.components)
  const { screens, parts } = useMemo(() => splitFrames(review.frames, components), [review.frames, components])
  const [whole, setWhole] = useState(all)
  /* what was made for a page goes with it, for as long as the page waits */
  const folded = !all && parts.length > 0 && screens.some(isPending)
  const frames = folded ? screens : [...screens, ...parts]
  const pending = frames.filter(isPending)
  const [measure, { width }] = useSize()
  const narrow = width > 0 && width < NARROW

  /* the first one nobody has decided on, until the person opens another; what
     they decide on gives its place to the next */
  const [picked, setPicked] = useState<Pick<RunFrame, 'frameId' | 'decision'>>()
  const isPicked = ({ frameId, decision }: RunFrame) => frameId === picked?.frameId && decision === picked.decision
  const opens = ({ change }: RunFrame) => change !== 'created' || narrow
  const open = frames.find(isPicked) ?? pending.find(opens)
  const rows = whole || frames.length <= SHOWN + 1 ? frames : frames.filter((frame, i) => i < SHOWN || frame === open)

  /* the keyboard goes on to the next one there is to decide on; with none left
     the panel takes it back */
  const listRef = useRef<HTMLDivElement>(null)
  const goOn = useCallback(() => listRef.current?.querySelector<HTMLElement>('[data-frame-decides]')?.focus(), [])
  useKeepFocus(listRef, goOn)

  const keeps = run.state === 'needs_review'
  const several = pending.length > 1
  const withParts = folded ? t('panels.runFrameParts', { count: parts.length }) : ''
  const { deciding } = review
  /* a second press while the first is on its way does nothing; the button keeps
     the keyboard until its frame is decided on */
  const decide = (decision: ReviewDecision, frameId?: string) => {
    if (!deciding) review.decide(decision, frameId)
  }
  const [only] = frames.length === 1 && !all && !narrow ? pending : []
  return (
    <div ref={listRef} data-run-frames="" className="min-w-0">
      <div ref={measure} className="flex min-w-0 flex-col gap-1">
        {review.loading && <FramesLoading />}
        <ul aria-label={t('panels.runFrames')} className="m-0 flex list-none flex-col gap-1 p-0">
          {only?.change === 'created' ? (
            <NewFrame
              frame={only}
              withParts={withParts}
              keeps={keeps}
              deciding={deciding}
              {...(canEdit ? { onDecide: decide } : {})}
            />
          ) : (
            rows.map((frame, i) => (
              <FrameRow
                key={frame.frameId}
                frame={frame}
                open={frame === open}
                reads={i < READ_AHEAD}
                narrow={narrow}
                width={width}
                keeps={keeps}
                deciding={deciding}
                /* the only one there is to decide on is the turn's blue action */
                main={!several}
                withParts={several ? '' : withParts}
                onOpen={() => (opens(frame) ? setPicked(frame) : goToFrame(frame.frameId))}
                {...(canEdit && !(footElsewhere && !several) ? { onDecide: decide } : {})}
                {...(canEdit ? { onDecideLarge: decide } : {})}
              />
            ))
          )}
        </ul>
        {rows.length < frames.length && (
          <Button
            variant="bare"
            size="sm"
            data-frames-more=""
            aria-expanded={false}
            className="h-7 self-start px-2 text-meta font-normal text-ink-3 hover:bg-fill hover:text-ink"
            onClick={() => setWhole(true)}
          >
            {t('panels.runFramesMore', { count: frames.length - rows.length })}
          </Button>
        )}
        {canEdit && several && !footElsewhere && (
          <div className="flex min-w-0 items-center gap-1.5 py-2">
            {keeps && (
              <Button
                variant="action"
                data-run-keep-all=""
                onClick={() => decide('keep')}
                {...onItsWay(deciding, 'keep')}
              >
                {t('panels.runKeepAll')}
              </Button>
            )}
            <Button
              variant={keeps ? 'ghost' : 'default'}
              data-run-revert-all=""
              onClick={() => decide('revert')}
              {...onItsWay(deciding, 'revert')}
            >
              {t('panels.runRevertAll')}
            </Button>
            {withParts && <span className="ml-auto min-w-0 truncate text-meta text-ink-3">{withParts}</span>}
          </div>
        )}
      </div>
    </div>
  )
}

type Decide = (decision: ReviewDecision, frameId?: string) => void

/** Their place while they are read: what comes is as tall, most of the time. */
function FramesLoading() {
  const t = useT()
  return (
    <div role="status" className="flex h-9 items-center justify-between gap-3">
      <span className="sr-only">{t('panels.runFramesLoading')}</span>
      <Skeleton className="h-3.5 w-40 max-w-full" />
      <Skeleton className="h-7 w-32 rounded-pill" />
    </div>
  )
}

/** The one frame a run made. It is on the canvas beside this, whole: a line
 *  says what it is, and takes the decision. */
function NewFrame({
  frame,
  withParts,
  keeps,
  deciding,
  onDecide,
}: Pick<RowProps, 'frame' | 'withParts' | 'keeps' | 'deciding' | 'onDecide'>) {
  const t = useT()
  const words = aboutFrame(frame, '', withParts, t)
  return (
    <li data-run-frame={frame.decision} className="flex h-9 min-w-0 items-center gap-2.5">
      <FrameName frame={frame} link className="max-w-[55%] flex-none" />
      <span title={words} className="min-w-0 flex-1 truncate text-meta text-ink-3">
        {words}
      </span>
      {onDecide && (
        <span className="flex flex-none items-center gap-1.5">
          <Decision frame={frame} keeps={keeps} main deciding={deciding} onDecide={onDecide} />
        </span>
      )}
    </li>
  )
}

/** What is said of a frame beside its name; `change` for one that was there
 *  before. */
function aboutFrame(frame: RunFrame, change: string, withParts: string, t: Translate): string {
  const pending = isPending(frame)
  return [
    frame.editedSince && pending ? t('replay.editedSince') : '',
    frame.change === 'created' ? t('panels.runFrameCreated') : change,
    pending ? withParts : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

interface RowProps {
  frame: RunFrame
  open: boolean
  /** its two states are read before it is opened, for the words */
  reads: boolean
  narrow: boolean
  /** the list's */
  width: number
  keeps: boolean
  /** the decision on its way, on this one or another */
  deciding: Deciding | undefined
  /** the only one there is to decide on */
  main: boolean
  /** the components that go with it, in words */
  withParts: string
  /** shows it: here, or on the canvas */
  onOpen: () => void
  /** absent for who can only read, or where the foot decides */
  onDecide?: Decide
  /** the same, in the large view */
  onDecideLarge?: Decide
}

function FrameRow(props: RowProps) {
  const { frame, open, reads, narrow, width, keeps, deciding, main, withParts } = props
  const { onOpen, onDecide, onDecideLarge } = props
  const t = useT()
  const [large, setLarge] = useState(false)
  const created = frame.change === 'created'
  const pending = isPending(frame)
  /* a frame that was made has no words to work out: only the open one is read */
  const sides = useFrameSides(frame, open || (reads && !created && frame.exists))
  const { before, after } = sides
  const change = useMemo(() => (before && after ? changeWords(frameChange(before, after), t) : ''), [before, after, t])
  const words = aboutFrame(frame, change, withParts, t)
  const reading = !created && (before === undefined || after === undefined) && (open || reads)

  const box = narrow ? narrowBox(width, created) : SIDE
  const there = frame.exists || !!before || !!after
  const decision = pending ? (
    onDecide &&
    (open || !narrow) && <Decision frame={frame} keeps={keeps} main={main} deciding={deciding} onDecide={onDecide} />
  ) : (
    <FrameFate frame={frame} />
  )
  /* out of sight until the pointer or the keyboard is on the row; a finger
     opens it first */
  const quiet = pending && !main && 'opacity-0 transition-opacity duration-fast group-focus-within/row:opacity-100'
  const onRow = pending && !main && !open && 'pointer-coarse:hidden'
  const opener = openerLabel(frame, open, t)
  return (
    <li
      data-run-frame={frame.decision}
      data-open={open || undefined}
      className={cn(
        'group/row relative flex min-w-0 rounded-control',
        open ? 'bg-fill p-2' : 'items-center gap-3 px-2',
        open && (narrow ? 'flex-col gap-2' : 'gap-3.5'),
        !open && (main && pending ? 'bg-fill py-2' : 'h-13 hover:bg-fill'),
      )}
    >
      {/* one button for the row and then for its pictures, so that opening it
          from the keyboard leaves the keyboard on it */}
      <div className={cn('flex-none', open && 'relative self-start')}>
        {open ? (
          <FramePair sides={sides} created={created} box={box} pending={pending} />
        ) : (
          <FrameThumb frameId={frame.frameId} pending={pending} />
        )}
        {there && (
          <Button
            variant="bare"
            size="auto"
            data-frame-open=""
            {...(created ? {} : open ? { 'aria-haspopup': 'dialog' } : { 'aria-expanded': false })}
            aria-label={opener}
            title={open || created ? opener : [frame.name, words].filter(Boolean).join(' · ')}
            className={cn(
              'absolute inset-0 min-h-0 bg-transparent p-0 hover:bg-transparent active:scale-100',
              open && 'rounded-tag',
              open && !created && 'cursor-zoom-in',
            )}
            /* one it made is looked at on the canvas */
            onClick={() => (!open ? onOpen() : created ? goToFrame(frame.frameId) : setLarge(true))}
          />
        )}
      </div>
      <div className={cn('flex min-w-0 flex-1', open && !narrow ? 'flex-col pt-0.5' : 'items-center gap-3')}>
        <div className="flex min-w-0 flex-1 flex-col">
          <FrameName frame={frame} link={open} />
          {reading ? (
            <Skeleton className="mt-1 h-3 w-32 max-w-full" />
          ) : (
            <span
              title={open ? words : undefined}
              className={cn('text-meta text-ink-3', open ? 'line-clamp-3 break-words' : 'truncate')}
            >
              {words}
            </span>
          )}
        </div>
        <div
          className={cn(
            /* over the row's button */
            'relative flex flex-none items-center gap-1.5',
            open && !narrow && 'mt-2 self-end',
            quiet,
            quiet && 'group-hover/row:opacity-100 pointer-coarse:opacity-100',
            onRow,
          )}
        >
          {decision}
        </div>
      </div>
      {large && (
        <CompareFrames name={frame.name} about={words} sides={sides} pending={pending} onClose={() => setLarge(false)}>
          {pending && onDecideLarge && (
            <Decision
              frame={frame}
              keeps={keeps}
              main
              large
              deciding={deciding}
              onDecide={(decided, frameId) => {
                setLarge(false)
                onDecideLarge(decided, frameId)
              }}
            />
          )}
        </CompareFrames>
      )}
    </li>
  )
}

/** Half the list for each side, all of it for a frame alone. */
function narrowBox(width: number, created: boolean): Size {
  const room = Math.max(120, width - 16)
  return created ? { width: room, height: 220 } : { width: Math.floor((room - 8) / 2), height: 220 }
}

function openerLabel({ name, change }: RunFrame, open: boolean, t: Translate): string {
  if (change === 'created') return t('panels.activityGoTo', { name })
  return t(open ? 'panels.runFrameCompareName' : 'panels.runFrameShow', { name })
}

/** Its name; on the open one, the way to it on the canvas. */
function FrameName({ frame, link, className }: { frame: RunFrame; link: boolean; className?: string }) {
  const t = useT()
  const text = cn('block max-w-full truncate text-left text-body font-medium', className ?? 'self-start')
  if (!link || !frame.exists)
    return <span className={cn(text, frame.exists ? 'text-ink' : 'text-ink-3')}>{frame.name}</span>
  return (
    <Button
      variant="link"
      size="inline"
      title={t('panels.activityGoTo', { name: frame.name })}
      className={text}
      onClick={() => goToFrame(frame.frameId)}
    >
      {frame.name}
    </Button>
  )
}

/** The frame as it is now, as wide as a word. */
function FrameThumb({ frameId, pending }: { frameId: string; pending: boolean }) {
  const frame = useStore((s) => s.canvas?.frames.find((one) => one.id === frameId))
  const drawn = frame && Math.min(THUMB.height, (THUMB.width * frame.height) / Math.max(1, frame.width))
  return (
    <span
      style={THUMB}
      className={cn('grid place-items-center overflow-hidden rounded-tag', pending ? LEFT_EDGE : 'shadow-ring')}
    >
      <NoPicture className="col-start-1 row-start-1" />
      {frame && (
        <span className="relative col-start-1 row-start-1 w-full overflow-hidden" style={{ height: drawn }}>
          <FrameImage
            frame={frame}
            ext={isCanvasElement(frame.html) ? 'png' : 'jpg'}
            shownWidth={THUMB.width}
            cache={thumbs}
          />
        </span>
      )}
    </span>
  )
}

/** Keep it, or take it back. In the large view the main one is last, as in
 *  every dialog. */
function Decision({
  frame,
  keeps,
  main,
  large = false,
  deciding,
  onDecide,
}: Pick<RowProps, 'frame' | 'keeps' | 'main' | 'deciding'> & { large?: boolean; onDecide: Decide }) {
  const t = useT()
  const size = large ? 'lg' : 'sm'
  const waits = {
    keep: onItsWay(deciding, 'keep', frame.frameId),
    revert: onItsWay(deciding, 'revert', frame.frameId),
  }
  const keep = keeps && (
    <Button
      key="keep"
      size={size}
      variant={main ? 'action' : 'ghost'}
      data-frame-decides="keep"
      aria-label={t('panels.runKeepFrame', { name: frame.name })}
      onClick={() => onDecide('keep', frame.frameId)}
      {...waits.keep}
      className={cn('min-w-16', waits.keep.className)}
    >
      {t('panels.runKeep')}
    </Button>
  )
  const revert = (
    <Button
      key="revert"
      size={size}
      variant={keeps ? 'ghost' : 'default'}
      data-frame-decides="revert"
      onClick={() => onDecide('revert', frame.frameId)}
      {...wayBack(frame, t)}
      {...waits.revert}
      className={cn('min-w-18', waits.revert.className)}
    />
  )
  return large ? [revert, keep] : [keep, revert]
}
