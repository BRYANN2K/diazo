import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { drawingLock, MAX_WORDS } from '../../shared/comments'
import { frameWorldPoint } from '../../shared/frameRotation'
import { unionBox } from '../../shared/reviewInk'
import { authClient } from '../lib/auth'
import { useAskBeside } from '../lib/askBeside'
import { hasWords } from '../lib/commentWords'
import { getIdentity } from '../lib/identity'
import { useT } from '../lib/i18n'
import { binComment, giveUp, inkOf, mayTryAgain, useKept, whyWords, type Kept } from '../lib/keptComments'
import { isComposingEnter, isTypingTarget } from '../lib/keys'
import { closeWindow, leaveWindow, useMarkWindow, useShownWindow } from '../lib/markWindow'
import { WHO_COLOR } from '../lib/presence'
import { EDGE, TOOL_LINE } from '../lib/editorShell'
import { stageRoom } from '../lib/stageRoom'
import { canEditOpenCanvas, useStore } from '../lib/store'
import { thingName } from '../lib/thingName'
import { hasToolLine } from '../lib/tools'
import { cn } from '../lib/utils'
import type { WorldBox } from '../lib/viewFit'
import { WINDOW_W, placeWindow, type Place } from '../lib/windowPlace'
import { useMentionPeople } from '../hooks/use-mention-people'
import { PIN_FACE } from './CommentPopovers'
import { useAgentMention, useMentionPicker } from './MentionPicker'
import { faceLetters } from './ui/avatar'
import { Button } from './ui/button'
import { ControlScale } from './ui/control-scale'
import { IconButton } from './ui/icon-button'
import { CheckIcon, TrashIcon } from './ui/icons'
import { Textarea } from './ui/textarea'

/**
 * The window for two words, beside what one drew or clicked: the name of the
 * thing and its bin, one field, and at its foot whether the server has the words.
 * It is in the px of the screen, so it keeps its size at every zoom.
 */

/* a pin is 26px and stands on its point; the badge of a drawing is 22px, off its corner */
const PIN = 26
const BADGE = 22
/* the foot counts the letters left from here */
const FEW_LEFT = 500
/* the field grows to six lines, then scrolls */
const FIELD_MAX = 126
/* what the list of names needs under the field */
const LIST_H = 250

export function MarkWindow({ stage }: { stage: RefObject<HTMLElement | null> }) {
  const kept = useShownWindow()
  const pageId = useStore((s) => s.activePageId ?? s.canvas?.pages?.[0]?.id)
  /* a save that fails after the window closed brings it back: once the line that asks is closed,
     never on the words one is typing there */
  const asks = useAskBeside((s) => s.line !== null)
  if (asks || !kept || (pageId && kept.pageId !== pageId)) return null
  return <OpenWindow key={kept.key} kept={kept} stage={stage} />
}

function OpenWindow({ kept, stage }: { kept: Kept; stage: RefObject<HTMLElement | null> }) {
  const t = useT()
  const root = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const joining = useMarkWindow((s) => s.joining && s.open === kept)
  const asked = useMarkWindow((s) => s.asked)
  const view = useKept((s) => s.list.find((one) => one.kept === kept)) ?? kept.queue.view()
  const lock = useLiveLock(view.id, view.exists)
  const { place, above } = usePlace(kept, stage, root)
  const { text, failure } = view

  const write = (next: string) => kept.queue.write(next)
  const mentions = useMentionPicker({
    value: text,
    onChange: write,
    fieldRef: field,
    initial: view.picked,
    onPicked: (next, picked) => kept.queue.write(next, picked),
    above,
  })

  /* the field has the keyboard from the start, and again when one is sent back to it */
  useEffect(() => {
    const el = field.current
    if (!el || (asked === 0 && useMarkWindow.getState().open !== kept && isTypingTarget(document.activeElement))) return
    el.focus({ preventScroll: true })
    el.setSelectionRange(el.value.length, el.value.length)
  }, [kept, asked])

  useLayoutEffect(() => {
    const el = field.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, FIELD_MAX)}px`
  }, [text])

  useEffect(() => {
    /* anything else one presses closes it, and does its own work */
    function onPress(e: PointerEvent) {
      const target = e.target as Element
      const s = useStore.getState()
      if (root.current?.contains(target)) return
      const isPan = e.button === 1 || s.panMode || s.tool === 'hand'
      const isOnStage = !!stage.current?.contains(target)
      if (isPan && isOnStage) return
      /* the pen says itself whether its stroke joins this one (CanvasInk.tsx) */
      if (useMarkWindow.getState().joining && s.tool === 'mark' && isOnStage && !target.closest('[data-ink-ui]')) return
      closeWindow()
    }
    /* the focus may be on the page while the window is open */
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented) return
      if (root.current?.contains(e.target as Node) || isTypingTarget(e.target)) return
      if (useStore.getState().commentDrag || !closeWindow()) return
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    window.addEventListener('pointerdown', onPress, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointerdown', onPress, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [stage])

  function leave() {
    if (closeWindow()) toCanvas()
    else field.current?.focus()
  }

  function bin() {
    leaveWindow()
    if (failure) giveUp(kept)
    else binComment(kept)
    toCanvas()
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const inField = e.target === field.current
    if (inField && mentions.onKeyDown(e as unknown as KeyboardEvent<HTMLTextAreaElement>)) return e.stopPropagation()
    if (e.nativeEvent.isComposing || isComposingEnter(e)) return e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      return leave()
    }
    if (e.key === 'Enter' && inField && !e.shiftKey) {
      e.preventDefault()
      e.stopPropagation()
      /* what is not saved is tried again before anything closes */
      if (failure?.kind === 'silent') return kept.queue.retry()
      return leave()
    }
    if (e.key === 'Tab') return tabInside(e)
    /* the keys of the canvas are letters here, and ⌫ deletes nothing behind */
    if (!e.metaKey && !e.ctrlKey && !e.altKey) e.stopPropagation()
  }

  /** The field, the bin, then the button of the foot, and round again. */
  function tabInside(e: KeyboardEvent<HTMLDivElement>) {
    const stops = [...(root.current?.querySelectorAll<HTMLElement>('textarea, [data-window-stop]') ?? [])].sort(
      (a, b) => Number(a.dataset.windowStop ?? 0) - Number(b.dataset.windowStop ?? 0),
    )
    const at = stops.indexOf(document.activeElement as HTMLElement)
    const next = stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length]
    e.preventDefault()
    e.stopPropagation()
    next?.focus()
  }

  /* somebody answered, or an agent took it, while one types: the words can be read and copied */
  const why = failure?.kind === 'refused' ? failure.why : lock
  const isClosed = !!why && why !== 'long' && !mayTryAgain(why)
  /* only the field and the bin take the pen while a stroke may still join */
  const taking = joining ? 'pointer-events-auto' : undefined
  return (
    <>
      <ClickPin kept={kept} id={view.id} stage={stage} />
      <div
        ref={root}
        data-comment-ui=""
        data-mark-window={view.id}
        data-side={place?.side}
        role="dialog"
        aria-label={t('ink.window')}
        className={cn(
          'glass-strong absolute left-0 top-0 z-30 flex flex-col gap-2 rounded-panel p-3 shadow-pop',
          joining ? 'pointer-events-none' : 'cursor-default',
        )}
        /* placed before it is painted (usePlace), and never hidden: a hidden field takes no focus */
        style={{ width: WINDOW_W }}
        onKeyDown={onKeyDown}
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        /* the browser's own menu, to copy and paste */
        onContextMenu={(e) => e.stopPropagation()}
      >
        <div className="flex h-5 items-center gap-2">
          <ThingLine kept={kept} />
          <IconButton
            data-window-stop="1"
            size="inset"
            variant="danger"
            className={cn('-mr-0.5', taking)}
            aria-label={t(failure ? 'ink.giveUp' : inkOf(kept) ? 'ink.delete' : 'ink.deleteComment')}
            onClick={bin}
          >
            <TrashIcon size={14} />
          </IconButton>
        </div>
        <div className={cn('relative', taking)}>
          <ControlScale scale="page">
            <WordsField
              fieldRef={field}
              text={text}
              isReadOnly={isClosed}
              isWrong={!!failure || text.trim().length > MAX_WORDS}
              onChange={(e) => {
                write(e.target.value)
                mentions.onCaret(e)
              }}
              mentionProps={mentions.fieldProps}
            />
          </ControlScale>
          {mentions.list}
        </div>
        <Foot
          kept={kept}
          picked={mentions.picked(text)}
          why={why}
          taking={taking}
          onRetry={() => {
            /* the button goes once it is saved, and one goes on typing */
            field.current?.focus()
            kept.queue.retry()
          }}
        />
      </div>
    </>
  )
}

/** After the window the keyboard is the canvas's. */
function toCanvas() {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
}

function WordsField({
  fieldRef,
  text,
  isReadOnly,
  isWrong,
  onChange,
  mentionProps,
}: {
  fieldRef: RefObject<HTMLTextAreaElement | null>
  text: string
  isReadOnly: boolean
  isWrong: boolean
  onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void
  mentionProps: ReturnType<typeof useMentionPicker>['fieldProps']
}) {
  const t = useT()
  const canAskAgents = useStore(canEditOpenCanvas)
  return (
    <Textarea
      ref={fieldRef}
      rows={1}
      /* the wheel moves a long text, and the canvas from anywhere else */
      data-stage-scroll={text.length > 200 || text.includes('\n') ? '' : undefined}
      /* 36px with one line, like a field of a dialog */
      className="block md:py-2.25"
      aria-label={t('ink.noteLabel')}
      aria-invalid={isWrong || undefined}
      aria-describedby="mark-window-foot"
      placeholder={t(canAskAgents ? 'ink.placeholderAgents' : 'ink.placeholderPeople')}
      readOnly={isReadOnly}
      value={text}
      onChange={onChange}
      {...mentionProps}
    />
  )
}

/** The thing, then its frame when there is room for it: what does not fit wraps out of sight. */
function ThingLine({ kept }: { kept: Kept }) {
  const t = useT()
  const canvas = useStore((s) => s.canvas)
  const { drawing, comment, place } = kept
  const target = drawing?.about.targets[0] ?? comment?.targets?.[0]
  const named = canvas
    ? thingName(canvas, {
        pageId: kept.pageId,
        drawn: !!inkOf(kept),
        frameId: drawing?.about.frame?.id ?? comment?.ink?.frameId ?? comment?.frameId ?? place?.frameId,
        elementId: target?.elementId ?? comment?.elementId ?? place?.elementId,
        selector: target?.selector ?? place?.selector,
      })
    : {}
  return (
    <div data-thing-line="" className="flex h-[18px] min-w-0 flex-1 flex-wrap gap-x-1 overflow-hidden text-body">
      <span className="max-w-full truncate font-medium text-ink">{named.name ?? t('ink.drawing')}</span>
      {named.frame && <span className="whitespace-nowrap text-ink-2">{t('ink.inFrame', { name: named.frame })}</span>}
    </div>
  )
}

/** Whether the server has the words, and why not. */
function Foot({
  kept,
  picked,
  why,
  taking,
  onRetry,
}: {
  kept: Kept
  picked: readonly string[]
  why: Parameters<typeof whyWords>[0] | undefined
  taking: string | undefined
  onRetry: () => void
}) {
  const t = useT()
  const { text, saved, failure } = kept.queue.view()
  const people = useMentionPeople({ ask: false })
  const role = useAgentMention(text, picked)
  const left = MAX_WORDS - text.trim().length
  const isSaid = inkOf(kept) ? true : hasWords(text, people)
  const trouble = failure || why || left < 0
  const isTry = failure && (failure.kind === 'silent' || mayTryAgain(failure.why))
  return (
    <div id="mark-window-foot" className="flex min-h-7 items-center justify-between gap-2 text-label">
      <span role="alert" className={cn('min-w-0 text-danger', !trouble && 'hidden')}>
        {failure && t('ink.notSaved')}
        {failure && (why || left < 0) && '. '}
        {left < 0 ? t('ink.tooLong', { count: -left }) : why ? whyWords(why) : null}
      </span>
      {/* one region that stays, so that a screen reader hears each "Saved" once */}
      <span role="status" className={cn('flex min-w-0 items-center gap-1 text-ink-2', trouble && 'hidden')}>
        {!trouble && saved && isSaid && (
          <>
            <CheckIcon size={14} />
            {t('ink.saved')}
          </>
        )}
      </span>
      {isTry ? (
        <Button data-window-stop="2" variant="action" size="sm" className={taking} onClick={onRetry}>
          {t('ink.tryAgain')}
        </Button>
      ) : !trouble && left <= FEW_LEFT ? (
        <span className="text-ink-2">{t('ink.lettersLeft', { count: left })}</span>
      ) : (
        !trouble &&
        role && (
          <span className="min-w-0 truncate font-medium text-ink">{t('stage.willPickUp', { name: role.name })}</span>
        )
      )}
    </div>
  )
}

/** Why its words stay as they are now, as far as this page knows. */
function useLiveLock(id: string, exists: boolean) {
  const comments = useStore((s) => s.comments)
  const reviews = useStore((s) => s.reviews)
  const { data: session } = authClient.useSession()
  const comment = exists ? comments.find((c) => c.id === id) : undefined
  if (!comment || !session) return undefined
  const lock = drawingLock(comment, comments, reviews.find((r) => r.id === comment.reviewId)?.status, session.user.id)
  return lock === 'click' ? 'author' : lock
}

/** The pin a click will have, until the comment has its own. */
function ClickPin({ kept, id, stage }: { kept: Kept; id: string; stage: RefObject<HTMLElement | null> }) {
  const pin = useRef<HTMLDivElement>(null)
  const { data: session } = authClient.useSession()
  const isThere = useStore((s) => s.comments.some((c) => c.id === id))
  const shows = !inkOf(kept) && !isThere
  useEffect(() => {
    if (!shows) return
    return followView(stage, () => {
      const box = boxOnStage(kept)
      if (pin.current) pin.current.style.transform = `translate(${box.x}px, ${box.y}px)`
    })
  }, [kept, shows, stage])
  if (!shows) return null
  return (
    <div
      ref={pin}
      data-click-pin=""
      aria-hidden
      className={cn(PIN_FACE, 'pointer-events-none absolute left-0 top-0 z-20')}
      style={{ background: WHO_COLOR.you }}
    >
      {faceLetters(session?.user.name || getIdentity().name, 'you')}
    </div>
  )
}

/* ---- where it stands ---- */

/** What the window must leave in sight, in the px of the stage. */
function boxOnStage(kept: Kept): WorldBox {
  const { viewport, canvas } = useStore.getState()
  const toStage = ({ x, y }: { x: number; y: number }) => ({
    x: x * viewport.zoom + viewport.x,
    y: y * viewport.zoom + viewport.y,
  })
  const ink = inkOf(kept)
  if (ink) {
    const corner = toStage(ink.bbox)
    const drawn = { ...corner, width: ink.bbox.width * viewport.zoom, height: ink.bbox.height * viewport.zoom }
    /* the badge hangs off the top left corner, three quarters of it out; the line has a width */
    const badge = { x: corner.x - BADGE, y: corner.y - BADGE, width: BADGE + 6, height: BADGE + 6 }
    const line = { x: drawn.x - 4, y: drawn.y - 4, width: drawn.width + 8, height: drawn.height + 8 }
    return unionBox([line, badge])
  }
  const { x = 0, y = 0, frameId } = kept.place ?? {}
  const frame = canvas?.frames.find((f) => f.id === frameId)
  const at = toStage(frame ? frameWorldPoint({ x, y }, frame) : { x, y })
  return { x: at.x - PIN / 2, y: at.y - PIN / 2, width: PIN, height: PIN }
}

function inkOnStage(kept: Kept) {
  const { viewport } = useStore.getState()
  const points = inkOf(kept)?.strokes.flatMap((s) => s.points) ?? []
  return points.map((p) => ({ x: p.x * viewport.zoom + viewport.x, y: p.y * viewport.zoom + viewport.y }))
}

/** Call `apply` now, and whenever the view, the frames or the room change. */
function followView(stage: RefObject<HTMLElement | null>, apply: () => void): () => void {
  apply()
  const stop = useStore.subscribe((s, prev) => {
    if (s.viewport !== prev.viewport || s.canvas !== prev.canvas || s.tool !== prev.tool) apply()
  })
  const resize = new ResizeObserver(apply)
  if (stage.current) resize.observe(stage.current)
  /* a column opened, closed or dragged: the page writes what they cover there */
  const chrome = stage.current?.closest('[style*="--chrome-left"]')
  const columns = new MutationObserver(apply)
  if (chrome) columns.observe(chrome, { attributes: true, attributeFilter: ['style'] })
  return () => {
    stop()
    resize.disconnect()
    columns.disconnect()
  }
}

/** The room the window has: what the columns and the bar leave, and the line of the tool
 *  on the bar, which takes a second line between two columns. */
function windowRoom(stage: HTMLElement) {
  const room = stageRoom(stage)
  if (!hasToolLine(useStore.getState().tool)) return room
  const drawn = document.querySelector<HTMLElement>('[data-bar-dock] [data-tool-line]')?.offsetHeight ?? 0
  return { ...room, height: Math.max(1, room.height - Math.max(TOOL_LINE, drawn + EDGE)) }
}

function usePlace(kept: Kept, stage: RefObject<HTMLElement | null>, root: RefObject<HTMLDivElement | null>) {
  const [place, setPlace] = useState<{ side: Place['side']; above: boolean } | null>(null)
  const side = useRef<Place['side'] | undefined>(undefined)
  /* one more stroke changes the shape beside which it stands */
  const shape = inkOf(kept)?.bbox
  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    const apply = () => {
      if (!stage.current) return
      const room = windowRoom(stage.current)
      const next = placeWindow({
        thing: boxOnStage(kept),
        room,
        height: el.offsetHeight,
        before: side.current,
        ink: inkOnStage(kept),
      })
      side.current = next.side
      el.style.transform = `translate(${Math.round(next.left)}px, ${Math.round(next.top)}px)`
      const above = next.top + el.offsetHeight + LIST_H > room.top + room.height && next.top - room.top > LIST_H / 2
      setPlace((p) => (p?.side === next.side && p.above === above ? p : { side: next.side, above }))
    }
    const stop = followView(stage, apply)
    const grows = new ResizeObserver(apply)
    grows.observe(el)
    return () => {
      stop()
      grows.disconnect()
    }
  }, [kept, shape, stage, root])
  return { place, above: place?.above ?? false }
}
