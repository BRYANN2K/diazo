import { useCallback, useEffect, useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from 'react'
import { factsIn } from '../../shared/commentFacts'
import { drawingLock, MAX_WORDS } from '../../shared/comments'
import { personSketch } from '../../shared/sketchWords'
import { IS_MAC } from '../lib/actions/chords'
import { aboutFacts } from '../lib/aboutComment'
import { commentToAddTo, OWN_PRESS } from '../lib/addThing'
import { authClient } from '../lib/auth'
import { useAskBeside } from '../lib/askBeside'
import { hasWords } from '../lib/commentWords'
import { useNoConnection } from '../lib/connection'
import { isSketchOpen } from '../lib/joinSketch'
import { useLocale, useT } from '../lib/i18n'
import {
  binComment,
  frameOf,
  giveUp,
  inkOf,
  isKeptSketch,
  keptView,
  mayTryAgain,
  placeOfKept,
  retry,
  targetsOf,
  useKept,
  whyWords,
  writeWords,
  type Kept,
} from '../lib/keptComments'
import { isComposingEnter, isTypingTarget } from '../lib/keys'
import { closeWindow, leaveWindow, setFull, useMarkWindow, useShownWindow } from '../lib/markWindow'
import { besideComment } from '../lib/pinBox'
import { canEditOpenCanvas, useStore } from '../lib/store'
import { thingName } from '../lib/thingName'
import { cn } from '../lib/utils'
import { WINDOW_W } from '../lib/windowPlace'
import { useHeardWords } from '../hooks/use-heard-words'
import { useNameable } from '../hooks/use-nameable'
import { useStepAside } from '../hooks/use-step-aside'
import { useWindowPlace } from '../hooks/use-window-place'
import { useAgentMention, useMentionPicker } from './MentionPicker'
import { NamedTextarea } from './NameTags'
import { SavedHere } from './UnsentLine'
import { ThingLine } from './ThingLine'
import { Button } from './ui/button'
import { ControlScale } from './ui/control-scale'
import { IconButton } from './ui/icon-button'
import { CheckIcon, MicIcon, TrashIcon } from './ui/icons'

/**
 * The window for two words, beside what one drew or clicked: the name of the
 * thing and its bin, one field, and at its foot whether the server has the words.
 * It is in the px of the screen, so it keeps its size at every zoom.
 */

/* the foot counts the letters left from here */
const FEW_LEFT = 500
/* the field grows to six lines, then scrolls */
const FIELD_MAX = 126

/** The comment whose window shows on the page one looks at, if any. */
export function useWindowHere(): Kept | null {
  const kept = useShownWindow()
  const pageId = useStore((s) => s.activePageId ?? s.canvas?.pages?.[0]?.id)
  /* a save that fails after the window closed brings it back: once the line that asks is closed,
     never on the words one is typing there */
  const asks = useAskBeside((s) => s.line !== null)
  /* its frame may be on another page since, and its own page may be gone */
  const on = kept && (placeOfKept(kept)?.pageId ?? kept.pageId)
  return asks || !kept || (pageId && on !== pageId) ? null : kept
}

interface WindowProps {
  stage: RefObject<HTMLElement | null>
  /** in the foot of a phone, and not beside its thing */
  docked?: boolean
}

export function MarkWindow({ stage, docked = false }: WindowProps) {
  const kept = useWindowHere()
  if (!kept) return null
  return <OpenWindow key={kept.key} kept={kept} stage={stage} docked={docked} />
}

function OpenWindow({ kept, stage, docked }: WindowProps & { kept: Kept; docked: boolean }) {
  const t = useT()
  const root = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const joining = useMarkWindow((s) => s.joining && s.open === kept)
  const asked = useMarkWindow((s) => s.asked)
  const view = useKept((s) => s.list.find((one) => one.kept === kept)) ?? keptView(kept)
  const lock = useLiveLock(view.id, view.exists)
  const side = useWindowPlace({ stage, root, width: WINDOW_W, shape: kept.drawing ?? kept }, () => {
    const place = docked ? null : placeOfKept(kept)
    return place && besideComment(place)
  })
  useStepAside(root, field, kept)
  const { text, failure } = view

  const put = useCallback(
    (next: string) => {
      setFull(false)
      writeWords(kept, next)
    },
    [kept],
  )
  const read = useCallback(() => keptView(kept).text, [kept])
  const mic = useHeardWords({ field, read, write: put })
  const write = (next: string) => {
    mic.typed(next)
    put(next)
  }
  const mentions = useMentionPicker({
    value: text,
    onChange: write,
    fieldRef: field,
    initial: view.picked,
    onPicked: (next, picked) => writeWords(kept, next, picked),
    anchorRef: root,
    frameId: frameOf(kept),
  })

  /* the field has the keyboard from the start, and again when one is sent back to it. On a
     phone it takes it only when one touches it */
  useEffect(() => {
    const el = field.current
    if (
      docked ||
      !el ||
      (asked === 0 && useMarkWindow.getState().open !== kept && isTypingTarget(document.activeElement))
    )
      return
    el.focus({ preventScroll: true })
    el.setSelectionRange(el.value.length, el.value.length)
  }, [kept, asked, docked])

  /* no word goes into the comment once Mark is put away, or the list takes the foot */
  const cutMic = mic.cut
  useEffect(
    () =>
      useStore.subscribe((s, prev) => {
        if ((prev.tool === 'mark' && s.tool !== 'mark') || (s.askSheetOpen && !prev.askSheetOpen)) cutMic()
      }),
    [cutMic],
  )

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
      if (root.current?.contains(target) || target.closest('[data-mention-list]')) return
      /* on a phone the pen says what a finger on the page does, so two can move it; the
         count of the head and the list it opens leave the window where it is */
      if (docked && (s.askSheetOpen || target.closest('[data-head-comments]'))) return
      if (docked && s.tool === 'mark' && e.pointerType === 'touch' && stage.current?.contains(target)) return
      const isPan = e.button === 1 || s.panMode || s.tool === 'hand'
      const isOnStage = !!stage.current?.contains(target)
      if (isPan && isOnStage) return
      /* the pen says itself whether its stroke joins this one (CanvasInk.tsx) */
      if (s.tool === 'mark' && isOnStage && (useMarkWindow.getState().joining || isPenOnSketch(e))) return
      if (commentToAddTo(e)) return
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
  }, [stage, docked])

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
      if (failure?.kind === 'silent') return retry(kept)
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
    <div
      ref={root}
      data-comment-ui=""
      data-mark-window={view.id}
      data-side={docked ? undefined : side}
      role="dialog"
      aria-label={t('ink.window')}
      className={cn(
        'flex flex-col gap-2 p-3',
        !docked && 'glass-strong absolute left-0 top-0 z-30 rounded-panel shadow-pop',
        joining ? 'pointer-events-none' : 'cursor-default',
        'data-aside:pointer-events-none data-aside:opacity-0 data-aside:**:pointer-events-none',
      )}
      /* placed before it is painted (use-window-place.ts), and never hidden: a hidden field takes no focus */
      onKeyDown={onKeyDown}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      /* the browser's own menu, to copy and paste */
      onContextMenu={(e) => e.stopPropagation()}
    >
      <div className={cn('flex items-center gap-2', docked ? '-my-1.5 min-h-11 pl-1' : 'h-5')}>
        <KeptThing kept={kept} />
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
            pieces={mentions.pieces}
            isReadOnly={isClosed}
            isWrong={!!failure || text.trim().length > MAX_WORDS}
            docked={docked}
            listening={mic.listening}
            onChange={(e) => {
              write(e.target.value)
              mentions.onCaret(e)
            }}
            mentionProps={mentions.fieldProps}
          />
        </ControlScale>
        {docked && mic.supported && !isClosed && (
          <IconButton
            data-window-mic=""
            on={mic.listening}
            aria-label={t(mic.listening ? 'editor.talkStop' : 'ask.dictate')}
            className="absolute right-0.5 bottom-0.5 size-11"
            onClick={mic.toggle}
          >
            <MicIcon size={20} className={cn(mic.listening && 'animate-pulse motion-reduce:animate-none')} />
          </IconButton>
        )}
        {mentions.list}
      </div>
      <LooksLike kept={kept} />
      <Foot
        kept={kept}
        picked={mentions.picked(text)}
        why={why}
        taking={taking}
        onRetry={() => {
          /* the button goes once it is saved, and one goes on typing */
          field.current?.focus()
          retry(kept)
        }}
      />
      {/* after the foot: the first status of the window is what the server has */}
      {docked && (
        <span role="status" className="sr-only">
          {mic.listening && t('editor.talkListening')}
        </span>
      )}
    </div>
  )
}

/** A press that the pen looks at while a sketch is open: the pen closes the window when it is
 *  not for the sketch. A second finger moves the page. */
const isPenOnSketch = (e: PointerEvent) =>
  isSketchOpen() &&
  (!e.isPrimary || (e.button === 0 && !(IS_MAC && e.ctrlKey) && !(e.target as Element).closest(OWN_PRESS)))

/** After the window the keyboard is the canvas's. */
function toCanvas() {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
}

function WordsField({
  fieldRef,
  text,
  pieces,
  isReadOnly,
  isWrong,
  docked,
  listening,
  onChange,
  mentionProps,
}: {
  fieldRef: RefObject<HTMLTextAreaElement | null>
  text: string
  pieces: ReturnType<typeof useMentionPicker>['pieces']
  isReadOnly: boolean
  isWrong: boolean
  docked: boolean
  listening: boolean
  onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void
  mentionProps: ReturnType<typeof useMentionPicker>['fieldProps']
}) {
  const t = useT()
  const canAskAgents = useStore(canEditOpenCanvas)
  return (
    <NamedTextarea
      fieldRef={fieldRef}
      pieces={pieces}
      rows={1}
      /* the wheel moves a long text, and the canvas from anywhere else */
      data-stage-scroll={text.length > 200 || text.includes('\n') ? '' : undefined}
      /* 36px with one line, like a field of a dialog */
      /* on a phone its words stop before the microphone */
      className={cn('block', docked ? 'py-3 pr-12' : 'md:py-2.25')}
      aria-label={t('ink.noteLabel')}
      aria-invalid={isWrong || undefined}
      aria-describedby="mark-window-foot"
      placeholder={t(
        listening ? 'editor.talkListening' : canAskAgents ? 'ink.placeholderAgents' : 'ink.placeholderPeople',
      )}
      readOnly={isReadOnly}
      value={text}
      onChange={onChange}
      {...mentionProps}
    />
  )
}

/** What one drew or clicked: its name, then what the ink says of it. */
function KeptThing({ kept }: { kept: Kept }) {
  const t = useT()
  const canvas = useStore((s) => s.canvas)
  const { comment, place } = kept
  /* another window of the same person may add a thing */
  useStore((s) => s.comments)
  const targets = targetsOf(kept)
  const { locale } = useLocale()
  const frameId = frameOf(kept)
  const facts = factsIn(targets)
  const frame = canvas?.frames.find((f) => f.id === frameId)?.name
  if (isKeptSketch(kept)) return <ThingLine name={t('ink.sketch')} {...(frame ? { frame } : {})} />
  if (facts) return <ThingLine {...aboutFacts(facts, frame, locale)} />
  const target = targets?.[0]
  const named = canvas
    ? thingName(canvas, {
        pageId: kept.pageId,
        drawn: !!inkOf(kept),
        frameId,
        elementId: target?.elementId ?? comment?.elementId ?? place?.elementId,
        selector: target?.selector ?? place?.selector,
      })
    : {}
  return <ThingLine {...named} />
}

/** What a sketch looks like, as one draws it. Nothing when nobody can tell. */
function LooksLike({ kept }: { kept: Kept }) {
  const { locale } = useLocale()
  const sketch = isKeptSketch(kept) ? inkOf(kept)?.sketch : undefined
  const words = sketch && personSketch(sketch, locale)
  /* one region that stays, so that a screen reader hears each change */
  return (
    <p aria-live="polite" data-sketch-words="" className={words ? 'text-label text-ink-2' : 'sr-only'}>
      {words?.sentence}
    </p>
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
  const { text, saved, failure, here } = keptView(kept)
  const names = useNameable()
  const agent = useAgentMention(text, picked)
  const left = MAX_WORDS - text.trim().length
  const isSaid = inkOf(kept) ? true : hasWords(text, names)
  const trouble = failure || why || left < 0
  const isFull = useMarkWindow((s) => s.full) && !trouble
  const isTry = failure && (failure.kind === 'silent' || mayTryAgain(failure.why))
  const isCutOff = useNoConnection()
  /* the window says "Not saved" without a refusal only when the browser could not keep it either */
  const nowhere = failure?.kind === 'silent' ? t(isCutOff ? 'ink.whyNoAnswer' : 'ink.whyNotTaken') : null
  const reason = left < 0 ? t('ink.tooLong', { count: -left }) : why ? whyWords(why) : nowhere
  return (
    <div id="mark-window-foot" className="flex min-h-7 items-center justify-between gap-2 text-label">
      <span role="alert" className={cn('min-w-0 text-danger', !trouble && 'hidden')}>
        {failure && t('ink.notSaved')}
        {failure && reason && '. '}
        {reason}
      </span>
      {/* one region that stays, so that a screen reader hears each "Saved" once */}
      <span role="status" className={cn('flex min-w-0 items-center gap-1 text-ink-2', trouble && 'hidden')}>
        {isFull && t('ink.fullOfThings')}
        {!trouble && !isFull && (saved || here) && isSaid && (
          <>
            <CheckIcon size={14} />
            {here ? <SavedHere /> : t('ink.saved')}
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
        agent && <span className="min-w-0 truncate font-medium text-ink">{t('stage.willPickUp', { name: agent })}</span>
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
