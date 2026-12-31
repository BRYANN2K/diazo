import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type Ref,
} from 'react'
import type { WorkState } from '../../shared/agentWork'
import { canvasPages } from '../../shared/pages'
import { openIdeas } from '../../shared/questions'
import { isOnItsInk } from '../../shared/reviewInk'
import type { ElementComment } from '../../shared/types'
import { saidByColour, wordsOf } from '../lib/aboutComment'
import { useAgentWork, workName } from '../lib/agentWork'
import { authClient } from '../lib/auth'
import { DRAG_THRESHOLD_PX, clientToWorld, dropComment, type Point } from '../lib/commentMove'
import { pageThreads } from '../lib/comments'
import { hasNoConnection } from '../lib/connection'
import { closeDoneMenu, openDoneMenu, useDoneMenu } from '../lib/doneMenu'
import { gesture } from '../lib/gesture'
import { opensCard } from '../lib/ideaCard'
import { getIdentity } from '../lib/identity'
import { useLocale, useT } from '../lib/i18n'
import { commentOf, inkOf, placeOfKept, toldRows, unsentWith, useKept, type Kept } from '../lib/keptComments'
import { closeWindow, useMarkWindow } from '../lib/markWindow'
import { closeThread, isOnOpenPage, openThread, useOpenThread } from '../lib/openThread'
import { PIN, PIN_FACE } from '../lib/pinBox'
import { holdPin, pinOver, releasePin } from '../lib/pinDrag'
import { placeOf, useThings } from '../lib/pinPlaces'
import { meantPin } from '../lib/pinTouch'
import { pointing, stopPointing } from '../lib/pointedComment'
import { WHO_COLOR, useWhoWrote, type Who } from '../lib/presence'
import { useSliderHand } from '../lib/sliderHand'
import { solveComment, tellProblem } from '../lib/solveComment'
import { useSolvedPins } from '../lib/solvedPins'
import { stageRoom } from '../lib/stageRoom'
import { canCommentOpenCanvas, canEditOpenCanvas, useStore } from '../lib/store'
import { resolvePointerAction } from '../lib/tools'
import { cn } from '../lib/utils'
import { useIsMobile } from '../hooks/use-mobile'
import { AgentSquare } from './AgentLine'
import { CommentMenuContent, openMenuByKey } from './CommentMenu'
import { DoneMenuContent } from './DoneMenu'
import { IN_PIN_LAYER } from './PinLayer'
import { PinTip } from './PinTip'
import { faceLetters } from './ui/avatar'
import { ContextMenu, ContextMenuTrigger } from './ui/context-menu'
import { CheckIcon } from './ui/icons'
import { Pressable } from './ui/pressable'
import { Tooltip } from './ui/tooltip'

/**
 * The pins of the page: one for each open comment, clicked or drawn, and a black one for each
 * that an agent solved and this person has not seen (src/lib/solvedPins.ts). They are one
 * layer over the frames, so that no edge of a frame cuts one and no frame covers it.
 * It comes before the frames in the page, for the keyboard, in the order of the list;
 * the newest is painted over the others. Each keeps its size through `--zoom`, so the
 * view moves without drawing one of them again.
 */

/** The place of a `pin-point`, a point of the canvas. */
const pointAt = ({ x, y }: Point) => ({ '--pin-x': x, '--pin-y': y }) as CSSProperties
/* what an agent solved: black with a white tick in both themes, and a white edge so that it
   shows on a dark page too */
const DONE_FACE = 'border-on-tag bg-tag text-on-tag'
/* two ideas of an agent wait for a choice: two letters, WIDE_PIN across */
const WIDE = 'w-10'
const TWO_IDEAS = 'A B'
/* a click has its pin on its point; a drawing has its own off the corner of its ink */
const ON_POINT = 'absolute -left-3 -top-3'
const OFF_CORNER = 'absolute bottom-0 left-0'
/* under the pointer or with the focus, over the others */
const LIFTED = { '--lifted': IN_PIN_LAYER.lifted } as CSSProperties

const letter = (name: string, who: Who) => faceLetters(name, who).slice(0, 1)

export function CommentPins({ layer }: { layer?: Ref<HTMLDivElement> }) {
  const canvas = useStore((s) => s.canvas)
  const comments = useStore((s) => s.comments)
  const activePageId = useStore((s) => s.activePageId)
  /* ⇧C hides them; Mark shows them */
  const isShown = useStore((s) => s.viewOptions.comments || s.tool === 'mark')
  const openId = useOpenThread((s) => s.id)
  const done = useSolvedPins((s) => s.ids)
  const draggedId = useStore((s) => s.commentDrag?.id)
  const byFrame = useThings((s) => s.byFrame)
  /* a page that is written moves no pin, and may have lost a thing when it is over */
  const streams = useStore((s) => s.streams)
  const whoOf = useWhoWrote()
  const work = useAgentWork()
  const t = useT()
  const pageId = canvas && (activePageId ?? canvasPages(canvas)[0]!.id)
  const pins = useMemo(() => {
    if (!canvas) return []
    return pageThreads(comments, canvas, pageId).flatMap(({ root, replies }) => {
      if (root.resolvedAt && root.id !== openId && !done.has(root.id)) return []
      const place = placeOf(canvas, root, byFrame)
      return place && !place.hidden ? [{ root, replies, at: place.point }] : []
    })
  }, [canvas, comments, pageId, byFrame, openId, done, streams]) // eslint-disable-line react-hooks/exhaustive-deps -- placeOf reads them
  useRequestedThread()
  /* the pin being dragged stays: the drag is its own */
  const shown = pins.filter(({ root }) => isShown || root.id === openId || root.id === draggedId)

  return (
    /* `data-comment-ui`: the tools leave it its own cursors, and do not draw in it */
    <div
      ref={layer}
      data-comment-ui=""
      data-comment-pins=""
      className="pointer-events-none absolute left-0 top-0 z-[22]"
      /* a menu of a pin is drawn elsewhere, but React tells its presses here: with the Hand, the Stage would
         take the pointer from it */
      onPointerDown={(e) => !e.currentTarget.contains(e.target as Node) && e.stopPropagation()}
    >
      {shown.map(({ root, replies, at }, i) => {
        const itsWork = work.get(root.id)
        return (
          <Pin
            /* one that was put elsewhere lands there */
            key={isOnItsInk(root) ? root.id : keyAt(root.id, root)}
            root={root}
            answers={replies.length}
            agentSays={itsWork && workName(itsWork, t)}
            who={whoOf(root)}
            x={at.x}
            y={at.y}
            rank={shown.length - i}
            isOpen={root.id === openId}
            isDone={done.has(root.id)}
            ideasFrom={ideasFrom(root, replies)}
          />
        )
      })}
      {isShown && <UnsentPins pageId={pageId} />}
      <UnsavedPins pageId={pageId} />
      {shown.map(({ root, replies, at }) => {
        const itsWork = work.get(root.id)
        return (
          itsWork &&
          root.id !== draggedId && (
            <PinSquare
              key={root.id}
              is={itsWork.is}
              at={at}
              isDrawn={isOnItsInk(root)}
              isOpen={root.id === openId}
              isWide={!!ideasFrom(root, replies)}
            />
          )
        )
      })}
      <DraggedPin is={draggedId ? work.get(draggedId)?.is : undefined} />
    </div>
  )
}

/* on the top right corner of its pin, 3px out of it on both sides */
const SQUARE_ON_POINT = 'absolute left-[5px] -top-[15px]'
const SQUARE_OFF_CORNER = 'absolute left-[17px] -top-[27px]'
/* and of a wide one */
const SQUARE_PAST_IDEAS = 'translate-x-4'

/** Where a comment stands with its agent, at the corner of its pin. It is over every pin that is
 *  not open, so that a neighbour never hides it. The name of the pin says it to a reader. */
function PinSquare({
  is,
  at,
  isDrawn,
  isOpen,
  isWide,
}: {
  is: WorkState
  at: Point
  isDrawn: boolean
  isOpen: boolean
  isWide: boolean
}) {
  return (
    <div
      data-pin-square=""
      className="pin-point"
      style={{ ...pointAt(at), zIndex: isOpen ? IN_PIN_LAYER.open : IN_PIN_LAYER.lifted }}
    >
      <AgentSquare is={is} className={cn(isDrawn ? SQUARE_OFF_CORNER : SQUARE_ON_POINT, isWide && SQUARE_PAST_IDEAS)} />
    </div>
  )
}

/** The agent whose two ideas wait for a choice. */
const ideasFrom = ({ resolvedAt }: ElementComment, replies: readonly ElementComment[]) =>
  resolvedAt ? undefined : openIdeas(replies)?.from

const keyAt = (id: string, { x, y }: { x?: number; y?: number }) => `${id}@${x},${y}`

const howAsked = ({ from, byKeyboard, naming }: NonNullable<ReturnType<typeof useStore.getState>['threadRequest']>) =>
  from ? { from, byKeyboard, ...(naming ? { naming } : {}) } : {}

/** A link, or a row of the list, asks for a thread. It opens once its page shows. */
function useRequestedThread() {
  const requested = useStore((s) => s.threadRequest)
  const isHere = useStore((s) => !!s.threadRequest && isOnOpenPage(s.threadRequest.id))
  useEffect(() => {
    if (!requested || !isHere) return
    const s = useStore.getState()
    s.clearThreadRequest()
    if (s.comments.some((c) => c.id === requested.id && !c.resolvedAt)) openThread(requested.id, howAsked(requested))
  }, [requested, isHere])
}

interface PinProps {
  root: ElementComment
  answers: number
  /** where it stands with its agent, in words */
  agentSays: string | undefined
  who: Who
  x: number
  y: number
  rank: number
  isOpen: boolean
  /** an agent solved it: it waits to be seen */
  isDone?: boolean
  /** an agent gave two ideas for it, and nobody took one yet */
  ideasFrom?: string | undefined
  /** the server does not have it: this browser does */
  unsent?: Kept
  isRefused?: boolean
}

const Pin = memo(function Pin({
  root,
  answers,
  agentSays,
  who,
  x,
  y,
  rank,
  isOpen,
  isDone,
  ideasFrom,
  unsent,
  isRefused,
}: PinProps) {
  const t = useT()
  const isDragged = useStore((s) => s.commentDrag?.id === root.id)
  /* the square of a slider on it has the pointer, and says its own name */
  const isUnderGrip = useSliderHand((s) => s.isOver)
  /* what an agent solved stays where the change was asked */
  const press = usePinPress(root, isOpen, !!unsent || !!isDone)
  useEffect(() => () => stopPointing(root.id), [root.id])
  const pointed = pointing(root.id)
  const said = saidByColour(root, t)
  const { locale } = useLocale()
  const words = useStore((s) => wordsOf(s.canvas, root, t, locale))
  const isPhone = useIsMobile()
  /* a click on what an agent did opens a menu for who can edit */
  const hasMenu = useStore(canEditOpenCanvas) && !!isDone
  const isMenuOpen = useDoneMenu((s) => s.id === root.id)
  const label = [
    `${root.from}: ${said ? `${said}: ` : ''}${words}`,
    root.onlyYou && t('ink.onlyYou'),
    answers && t('stage.replies', { count: answers }),
    agentSays,
    ideasFrom && t('stage.twoIdeasFrom', { agent: ideasFrom }),
    isDone && t('stage.threadSolved', { name: root.resolvedBy ?? '' }),
    unsent && t(isRefused ? 'ink.notSaved' : isPhone ? 'ink.savedPhone' : 'ink.savedComputer'),
  ]

  return (
    <div
      className={cn('pin-point', !isOpen && 'hover:z-(--lifted)! focus-within:z-(--lifted)!')}
      style={{ ...pointAt({ x, y }), zIndex: isOpen ? IN_PIN_LAYER.open : rank, ...LIFTED }}
    >
      <ContextMenu onOpenChange={(open) => (open ? press.abandon() : closeDoneMenu())}>
        <Tooltip
          tip={<PinTip root={root} who={who} answers={answers} isDone={isDone} {...(unsent ? { unsent } : {})} />}
          disabled={isOpen || isMenuOpen || isDragged || isUnderGrip}
        >
          {/* its name says it all, so a reader does not hear the tip after it */}
          <ContextMenuTrigger asChild aria-describedby={undefined} disabled={!!unsent || root.onlyYou}>
            <Pressable
              data-comment-pin={root.id}
              data-who={who}
              data-unsent={unsent ? (isRefused ? 'refused' : 'late') : undefined}
              data-pin-done={isDone ? '' : undefined}
              layout="inline"
              focus="ring"
              aria-label={label.filter(Boolean).join('. ')}
              aria-haspopup={hasMenu ? 'menu' : 'dialog'}
              aria-expanded={isOpen || isMenuOpen}
              className={cn(
                PIN_FACE,
                ideasFrom && WIDE,
                isOnItsInk(root) ? OFF_CORNER : ON_POINT,
                /* a finger touches 44px of it */
                isPhone && 'before:absolute before:-inset-2.75',
                'pointer-events-auto touch-none animate-[pin-pop_450ms_var(--spring-pop)_both]',
                isRefused && 'text-body text-on-ink',
                /* where it comes from: a dashed black edge, with a white line round it for a dark page */
                isDragged && 'border-dashed border-(--tag) text-transparent',
                isDone && DONE_FACE,
              )}
              style={
                isDragged
                  ? { background: 'none', boxShadow: '0 0 0 1px var(--on-tag)' }
                  : isDone
                    ? undefined
                    : { background: isRefused ? 'var(--danger)' : WHO_COLOR[who] }
              }
              {...pointed}
              onFocus={(e) => {
                pointed.onFocus(e)
                if (e.currentTarget.matches(':focus-visible')) bringToView({ x, y })
              }}
              onPointerDown={press.onPointerDown}
              onKeyDown={openMenuByKey}
              /* its own menu, and not the one of the canvas behind it */
              onContextMenu={(e) => e.stopPropagation()}
              /* the pointer is read above; this is a key, or a reader */
              onClick={(e) => e.detail === 0 && toggle(root.id, isOpen, true)}
            >
              {isDone ? <CheckIcon size={14} /> : isRefused ? '!' : ideasFrom ? TWO_IDEAS : letter(root.from, who)}
            </Pressable>
          </ContextMenuTrigger>
        </Tooltip>
        {isMenuOpen ? (
          <DoneMenuContent root={root} />
        ) : (
          <CommentMenuContent
            root={root}
            onOpen={(byKeyboard) => openThread(root.id, { byKeyboard })}
            onSolve={() => void solveComment(root.id).catch(tellProblem)}
          />
        )}
      </ContextMenu>
    </div>
  )
})

function toggle(id: string, isOpen: boolean, byKeyboard = false) {
  const pin = !isOpen && useSolvedPins.getState().ids.has(id) && canEditOpenCanvas(useStore.getState()) && pinOf(id)
  if (pin) return openDoneMenu(id, pin)
  if (isOpen && unsentWith(id)) closeWindow()
  else if (isOpen) closeThread()
  else openThread(id, { byKeyboard, asCard: opensCard(id) })
}

const pinOf = (id: string) => document.querySelector<HTMLElement>(`[data-comment-pin="${CSS.escape(id)}"]`)

/** The keyboard reached a pin out of sight: the view goes to it. */
function bringToView({ x, y }: Point) {
  const { viewport, requestFlyToPoint } = useStore.getState()
  const room = stageRoom()
  const at = { x: x * viewport.zoom + viewport.x, y: y * viewport.zoom + viewport.y }
  const isSeen =
    at.x - PIN >= room.left &&
    at.y - PIN >= room.top &&
    at.x + PIN <= room.left + room.width &&
    at.y + PIN <= room.top + room.height
  if (!isSeen) requestFlyToPoint(x, y)
}

/** A press on a pin: a click opens or closes its thread, a drag takes a clicked one
 *  somewhere else, and with the hand the view moves from under it. The drag hides the
 *  pin, whose ghost rides the pointer; on release the thread is on whatever is under
 *  it (src/lib/commentMove.ts), and Esc puts it back. */
function usePinPress(root: ElementComment, isOpen: boolean, isUnsent: boolean) {
  const canMove = useStore(canCommentOpenCanvas) && !isOnItsInk(root) && !isUnsent
  /* a press under way, dropped when its pin goes: solved by somebody, hidden with ⇧C */
  const underWay = useRef<(() => void) | null>(null)
  const abandon = () => underWay.current?.()
  useEffect(() => () => underWay.current?.(), [])

  function onPointerDown(e: ReactPointerEvent<HTMLButtonElement>) {
    const { tool, panMode } = useStore.getState()
    const isPan =
      resolvePointerAction({
        tool,
        target: 'frame',
        button: e.button,
        pointerType: e.pointerType,
        spaceHeld: panMode,
      }) === 'pan'
    /* the Stage moves the view; with the Hand, a press that stays still is a click */
    if (!isPan) e.stopPropagation()
    if (e.button !== 0 || panMode) return
    abandon()
    const from = { x: e.clientX, y: e.clientY }
    const meant = meantPin(e.currentTarget, from.x, from.y).dataset.commentPin ?? root.id
    const { pointerId } = e
    let isMoving = false
    if (!isPan) e.currentTarget.setPointerCapture(pointerId)

    const stop = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', cancel)
      releasePin()
      document.body.style.cursor = ''
      underWay.current = null
    }
    function cancel() {
      stop()
      if (isMoving) useStore.getState().setCommentDrag(null)
    }
    function onMove(ev: PointerEvent) {
      if (ev.pointerId !== pointerId) return
      if (!isMoving) {
        if (Math.abs(ev.clientX - from.x) + Math.abs(ev.clientY - from.y) <= DRAG_THRESHOLD_PX) return
        /* it is not a click any more */
        if (isPan || !canMove || hasNoConnection()) return stop()
        isMoving = true
        holdPin(cancel)
        document.body.style.cursor = 'grabbing'
      }
      const at = clientToWorld(ev.clientX, ev.clientY)
      useStore.getState().setCommentDrag({ id: root.id, ...at })
      pinOver(at)
    }
    function onUp(ev: PointerEvent) {
      if (ev.pointerId !== pointerId) return
      stop()
      /* one of two fingers on a pin meant the page, not the pin */
      if (gesture.pinching) return
      if (!isMoving) return toggle(meant, meant === root.id ? isOpen : useOpenThread.getState().id === meant)
      /* the ghost stays until the move has landed, or was refused, so the pin never
         flashes back to its old place first */
      void dropComment(root, clientToWorld(ev.clientX, ev.clientY)).finally(() =>
        useStore.getState().setCommentDrag(null),
      )
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', cancel)
    underWay.current = cancel
  }
  return { onPointerDown, abandon }
}

/** The pins of what this browser keeps and the server does not have: they open the window. */
function UnsentPins({ pageId }: { pageId: string | null }) {
  const canvas = useStore((s) => s.canvas)
  const comments = useStore((s) => s.comments)
  const byFrame = useThings((s) => s.byFrame)
  const kept = useKept((s) => s.list)
  const open = useMarkWindow((s) => s.open)
  const from = useMyName()
  if (!canvas) return null
  return toldRows(kept, canvas.id).map(({ id, exists, failure, kept: one }) => {
    if (exists || comments.some((c) => c.id === id)) return null
    const place = placeOfKept(one, byFrame)
    if (!place || place.hidden || place.pageId !== pageId) return null
    return (
      <Pin
        key={one.key}
        root={commentOf(one, from)}
        answers={0}
        agentSays={undefined}
        who="you"
        x={place.point.x}
        y={place.point.y}
        rank={IN_PIN_LAYER.unsaved}
        isOpen={open === one}
        unsent={one}
        isRefused={failure !== null}
      />
    )
  })
}

function useMyName(): string {
  const { data: session } = authClient.useSession()
  const [me] = useState(getIdentity)
  return session?.user.name || me.name
}

/** The pin of a comment that is on its way to the server, in its place. */
function UnsavedPins({ pageId }: { pageId: string | null }) {
  const canvas = useStore((s) => s.canvas)
  const comments = useStore((s) => s.comments)
  const byFrame = useThings((s) => s.byFrame)
  const kept = useKept((s) => s.list)
  const name = useMyName()
  if (!canvas) return null
  const told = new Set(toldRows(kept, canvas.id).map((row) => row.kept))
  return kept.map(({ id, exists, gone, kept: one }) => {
    if (exists || gone || one.comment || told.has(one) || comments.some((c) => c.id === id)) return null
    const place = placeOfKept(one, byFrame)
    if (!place || place.hidden || place.pageId !== pageId) return null
    const isDrawn = !!inkOf(one)
    return (
      <div
        key={isDrawn ? id : keyAt(id, one.place ?? {})}
        aria-hidden
        {...(isDrawn ? { 'data-drawn-pin': '' } : { 'data-click-pin': '' })}
        className="pin-point"
        style={{ ...pointAt(place.point), zIndex: IN_PIN_LAYER.unsaved }}
      >
        <span className={cn(PIN_FACE, isDrawn ? OFF_CORNER : ON_POINT)} style={{ background: WHO_COLOR.you }}>
          {letter(name, 'you')}
        </span>
      </div>
    )
  })
}

/** The pin that is being dragged, under the pointer. */
function DraggedPin({ is }: { is: WorkState | undefined }) {
  const drag = useStore((s) => s.commentDrag)
  const root = useStore((s) => s.comments.find((c) => c.id === s.commentDrag?.id))
  const isWide = useStore((s) => {
    const dragged = s.comments.find((c) => c.id === s.commentDrag?.id)
    const replies = s.comments.filter((c) => c.parentId === dragged?.id)
    return !!dragged && !!ideasFrom(dragged, replies)
  })
  const whoOf = useWhoWrote()
  if (!drag || !root) return null
  const who = whoOf(root)
  return (
    <div data-comment-drag="" className="pin-point" style={{ ...pointAt(drag), zIndex: IN_PIN_LAYER.open }}>
      <span className={cn(PIN_FACE, ON_POINT, 'shadow-pop', isWide && WIDE)} style={{ background: WHO_COLOR[who] }}>
        {isWide ? TWO_IDEAS : letter(root.from, who)}
      </span>
      {is && <AgentSquare is={is} className={cn(SQUARE_ON_POINT, isWide && SQUARE_PAST_IDEAS)} />}
    </div>
  )
}
