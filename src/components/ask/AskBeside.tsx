import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react'
import { MAX_CHAT_TEXT_CHARS } from '../../../shared/chat'
import { frameWorldPoint, rotateVector } from '../../../shared/frameRotation'
import type { Frame } from '../../../shared/types'
import { autosize } from '../../lib/agentUi'
import {
  attachBeside,
  clearBeside,
  closeBeside,
  dropBesideImage,
  dropBesidePick,
  focusBeside,
  leaveBeside,
  pickBeside,
  sendBeside,
  useAskBeside,
  writeBeside,
  type BesideLine,
} from '../../lib/askBeside'
import { IMAGE_TYPES, type AskAttachment } from '../../lib/askExtras'
import type { AskThing } from '../../lib/askThing'
import {
  besidePlace,
  besideWidth,
  boxRound,
  listPlace,
  type BesideRoom,
  type BesideSide,
  type Box,
  type ListSide,
} from '../../lib/besidePlace'
import { HEAD_H, type EditorShell } from '../../lib/editorShell'
import { inspectElement, onFrameChange, type ElementInfo } from '../../lib/frameBridge'
import { useT, type Translate } from '../../lib/i18n'
import { keepAskKeys } from '../../lib/keepAskKeys'
import { isComposingEnter, isTypingTarget } from '../../lib/keys'
import { showRuns } from '../../lib/runsView'
import { minuteWords } from '../../lib/runWords'
import { pickedSelectors, useStore } from '../../lib/store'
import { resolvePointerAction } from '../../lib/tools'
import { useImageDrop } from '@/hooks/use-image-drop'
import { STANDS_ABOVE, boxAboveBar } from '@/hooks/use-notice-lift'
import { cn } from '@/lib/utils'
import { DuelDialog } from '../DuelDialog'
import { ModelPicker } from '../ModelPicker'
import { SkillModal } from '../SkillModal'
import { useAllowance } from '../TeamAllowance'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Note } from '../ui/note'
import { Tag } from '../ui/tag'
import { Textarea, composerTextClass } from '../ui/textarea'
import { useActEntries, usePointEntries } from './askEntries'
import { DropHere, ExtraChips } from './AskParts'
import { AskPlus } from './AskPlus'
import { useAskMenu } from './useAskMenu'

/** The field grows with the words up to this many lines, then scrolls. */
const MAX_LINES = 5
/** Its list: which side, and how tall, is worked out as it opens (usePlace). */
const LIST = 'data-[at=above]:bottom-full data-[at=above]:mb-1.5 data-[at=below]:top-full data-[at=below]:mt-1.5'
/** the tallest a list is, in px and as a part of the window */
const LIST_MAX = 288
const LIST_SHARE = 0.4

/**
 * The line that asks right beside what is picked: a tag that names it, the field and
 * Send, what goes with the words, then "+", the skills and the model. `@` and `/` open the two lists
 * of Agent. It stands under the thing, above it, or just above the bar (besidePlace.ts),
 * and follows it as one pans or zooms.
 */
export function AskBeside({
  shell,
  onConnect,
  connecting,
}: {
  shell: EditorShell
  /** opens Connect AI, which stands over the line while `connecting` */
  onConnect: () => void
  connecting: boolean
}) {
  const line = useAskBeside((s) => s.line)
  return line && <Line key={line.opening} line={line} shell={shell} onConnect={onConnect} connecting={connecting} />
}

function Line({
  line,
  shell,
  onConnect,
  connecting,
}: {
  line: BesideLine
  shell: EditorShell
  onConnect: () => void
  connecting: boolean
}) {
  const t = useT()
  const { allowance } = useAllowance()
  const boxRef = useRef<HTMLFormElement>(null)
  const fieldRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const { thing, text, name, gone, focusAt, picks, attachments } = line
  const { side, placed } = usePlace(boxRef, thing, shell)
  const sending = !!line.sending
  const [duel, setDuel] = useState(false)
  const [newSkill, setNewSkill] = useState(false)
  const away = duel || newSkill || connecting
  useClosing(boxRef, away)
  useWheelThrough(boxRef)
  const drop = useImageDrop({ on: true, isBusy: () => sending, onFiles: attach })
  const keptId = useId()

  useEffect(() => {
    fieldRef.current?.focus({ preventScroll: true })
  }, [focusAt])
  /* the words that came back: the cursor is after them */
  useEffect(() => {
    const field = fieldRef.current
    field?.setSelectionRange(field.value.length, field.value.length)
  }, [])
  /* the words wrap elsewhere when a column is dragged */
  const width = besideWidth(roomOf(shell, { width: window.innerWidth, height: window.innerHeight }).view)
  useLayoutEffect(() => {
    if (fieldRef.current) autosize(fieldRef.current, MAX_LINES)
  }, [text, width])
  /* a window it opened closed: the words are there, and so is the cursor */
  useEffect(() => {
    if (!away) focusBeside()
  }, [away])

  const starts = {
    onAttach: () => fileRef.current?.click(),
    onDuel: () => setDuel(true),
    onConnect,
  }
  const menu = useAskMenu({
    value: text,
    onChange: writeBeside,
    fieldRef,
    points: usePointEntries(picks, pickBeside),
    acts: useActEntries({ ...starts, canEdit: true, onNewSkill: () => setNewSkill(true) }),
    foot: t('ask.listFoot'),
    place: LIST,
  })

  /* the key of a list alone asks for nothing */
  const empty = !text.trim() || /^[/@]$/.test(text.trim())
  const problem = gone ? t('ask.besideGone') : (line.attachError ?? line.error)
  const kept = line.back && !problem ? keptWords(line, t) : null

  function attach(files: FileList | File[]) {
    attachBeside(files)
    focusBeside()
  }

  function submit(e?: FormEvent) {
    e?.preventDefault()
    if (!empty) void sendBeside(allowance)
  }

  function onKeyDown(e: KeyboardEvent<HTMLFormElement>) {
    /* its menu is somewhere else in the page, and closes first */
    const own = e.currentTarget.contains(e.target as Node)
    if (own && e.key === 'Escape' && !e.nativeEvent.isComposing && !e.defaultPrevented) {
      e.preventDefault()
      e.stopPropagation()
      return leaveBeside()
    }
    keepAskKeys(e)
  }

  return (
    <form
      ref={boxRef}
      data-ask-beside=""
      data-side={side ?? undefined}
      aria-label={t('actions.askBeside')}
      className={cn('absolute top-0 left-0 z-[45]', !placed && 'opacity-0')}
      onSubmit={submit}
      onKeyDown={onKeyDown}
      {...drop.handlers}
    >
      {menu.list}
      <div className="glass-strong relative flex animate-enter flex-col rounded-bar">
        <div
          className="flex cursor-text items-start gap-2 py-2 pr-2 pl-3"
          onMouseDown={(e) => {
            /* the whole of it is the field, not only its line of text */
            if (e.target instanceof Element && e.target.closest('button, textarea')) return
            e.preventDefault()
            fieldRef.current?.focus()
          }}
        >
          {/* named in the label of the field too, for a screen reader */}
          <Tag tone="you" title={name} data-ask-beside-tag="" className="mt-[5px] max-w-2/5 flex-none">
            <span className="truncate">{name}</span>
          </Tag>
          <Textarea
            ref={fieldRef}
            variant="bare"
            rows={1}
            maxLength={MAX_CHAT_TEXT_CHARS}
            readOnly={sending}
            aria-label={t('ask.besideLabel', { name })}
            aria-describedby={kept ? keptId : undefined}
            placeholder={t(thing.kind === 'page' ? 'ask.besidePlaceholderPage' : 'ask.besidePlaceholder')}
            className={cn('mt-[5px] block min-w-0 flex-1 placeholder:truncate', composerTextClass)}
            value={text}
            onChange={(e) => {
              writeBeside(e.target.value)
              menu.onCaret(e)
            }}
            onPaste={(e) => {
              const files = pastedImages(e.clipboardData)
              if (!files.length) return
              e.preventDefault()
              attach(files)
            }}
            onKeyDown={(e) => {
              if (menu.onKeyDown(e)) return
              if (e.key !== 'Enter' || e.shiftKey || isComposingEnter(e)) return
              e.preventDefault()
              submit()
            }}
            {...menu.fieldProps}
          />
          <Button
            variant="action"
            size="sm"
            type="submit"
            data-ask-beside-send=""
            disabled={empty || sending || gone}
            className="flex-none"
          >
            {t(sending ? 'ask.sending' : line.error && !gone ? 'ask.besideAgain' : 'ask.send')}
          </Button>
        </div>
        {problem && (
          <Note tone="error" size="sm" className="mx-3 mb-2 self-start" data-ask-beside-problem="">
            {problem}
          </Note>
        )}
        {kept && (
          <p id={keptId} data-ask-beside-kept="" className="mx-3 mb-2 text-body text-ink-2">
            {kept}
          </p>
        )}
        {(picks.length > 0 || attachments.length > 0) && (
          <div
            data-ask-beside-extras=""
            /* three lines of them, then it scrolls: the words stay near the thing */
            className="mx-3 mb-2 flex max-h-[90px] flex-wrap gap-1.5 overflow-y-auto overscroll-contain"
          >
            <ExtraChips
              picks={picks}
              attachments={attachments}
              disabled={sending}
              className="max-w-[200px]"
              onDropPick={(pick) => {
                dropBesidePick(pick)
                focusBeside()
              }}
              onDropImage={(image) => {
                dropBesideImage(image)
                focusBeside()
              }}
            />
          </div>
        )}
        <div className="flex h-9 items-center justify-between gap-2 border-t border-line px-1.5">
          <Input
            ref={fileRef}
            type="file"
            accept={IMAGE_TYPES}
            multiple
            hidden
            tabIndex={-1}
            onChange={(e) => {
              attach(e.target.files ?? [])
              e.target.value = '' // the same file can be picked again once removed
            }}
          />
          <span className="mr-auto flex flex-none items-center gap-1">
            <AskPlus
              starts={starts}
              fieldRef={fieldRef}
              onSign={menu.openList}
              disabled={sending}
              side={side === 'under' ? 'bottom' : 'top'}
            />
            <Button
              variant="ghost"
              size="sm"
              data-ask-beside-skills=""
              disabled={sending}
              /* the keyboard stays in the field */
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => menu.openList('/')}
            >
              {t('ask.listSkills')}
            </Button>
          </span>
          <ModelPicker
            disabled={sending}
            over={boxRef}
            side={side === 'under' ? 'bottom' : 'top'}
            onCompare={() => setDuel(true)}
          />
        </div>
        {drop.over && <DropHere className="inset-0 rounded-bar" />}
        <span role="status" className="sr-only">
          {sending ? t('ask.sending') : menu.said}
        </span>
        <PicturesSaid attachments={attachments} />
      </div>
      {newSkill && <SkillModal canvasId={line.canvasId} name={null} onClose={() => setNewSkill(false)} />}
      {duel && (
        <DuelDialog
          canvasId={line.canvasId}
          brief={text}
          onClose={() => setDuel(false)}
          onStarted={() => {
            showRuns(line.canvasId)
            clearBeside()
          }}
        />
      )}
    </form>
  )
}

/** "Kept from 14:02", with its day when it is not today's; and that the pictures did not
 *  stay, when there were some. */
function keptWords({ at, lost, attachments }: BesideLine, t: Translate): string {
  const time = minuteWords(at, Date.now())
  return lost && !attachments.length ? t('ask.keptWithout', { time, count: lost }) : t('ask.keptFrom', { time })
}

/** The pictures of a paste, unless it has words of its own, as a cell of a sheet does:
 *  those are what one pastes. A file copied in the Finder has its name for words. */
function pastedImages(data: DataTransfer): File[] {
  const images = [...data.files].filter((file) => file.type.startsWith('image/'))
  const names = [...data.files].map((file) => file.name)
  const typed = data.getData('text/plain').split(/[\r\n]+/)
  return typed.every((words) => !words.trim() || names.includes(words.trim())) ? images : []
}

/** Says the name of each picture that arrives to a screen reader. */
function PicturesSaid({ attachments }: { attachments: AskAttachment[] }) {
  const t = useT()
  const [seen, setSeen] = useState(attachments)
  const [added, setAdded] = useState('')
  if (seen !== attachments) {
    const fresh = attachments.filter((one) => !seen.some(({ preview }) => preview === one.preview))
    setSeen(attachments)
    setAdded(fresh.map(({ file }) => file.name).join(', '))
  }
  return (
    <span role="status" className="sr-only">
      {added && t('ask.added', { name: added })}
    </span>
  )
}

/* ---- where it stands ---- */

interface Size {
  width: number
  height: number
}

/** What stands above the bar, where it is when no line lifts it, in px of the stage. */
function stackOf(stage: HTMLElement): Box[] {
  const dock = stage.querySelector<HTMLElement>('[data-bar-dock]')
  if (!dock) return []
  /* CanvasPage lifts it by this much while the line stands just above the bar */
  const lifted = parseFloat(stage.style.getPropertyValue('--asks-on-bar')) || 0
  const { top: stageTop } = stage.getBoundingClientRect()
  return [...dock.querySelectorAll<HTMLElement>(STANDS_ABOVE)]
    .filter((el) => el.offsetHeight > 0 && !el.matches('[data-beside-place], [data-ask-hint]'))
    .map((el) => {
      const box = boxAboveBar(el, dock)
      const top = window.innerHeight - stageTop - box.top + lifted
      return {
        left: window.innerWidth - box.left,
        right: window.innerWidth - box.right,
        top,
        bottom: top + el.offsetHeight,
      }
    })
}

/** What the columns, the bar and the heads leave of a stage of this size. */
function roomOf({ shows, column, head, bar }: EditorShell, { width, height }: Size): BesideRoom {
  const view = { left: shows.left, top: shows.top, right: width - shows.right, bottom: height - shows.bottom }
  return {
    view,
    middle: bar.middle,
    heads: [
      { left: column.left, top: column.top, right: column.left + column.width, bottom: column.top + HEAD_H },
      { left: width - head.right - head.width, top: head.top, right: width - head.right, bottom: head.top + HEAD_H },
    ],
  }
}

/** The corners of an element, turned or not, in the px of its frame. */
function cornersOf({ rect, box = rect, geometry }: ElementInfo) {
  const middle = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
  return [-1, 1].flatMap((across) =>
    [-1, 1].map((down) => {
      const arm = rotateVector({ x: (across * box.width) / 2, y: (down * box.height) / 2 }, geometry.rotation ?? 0)
      return { x: middle.x + arm.x, y: middle.y + arm.y }
    }),
  )
}

interface Point {
  x: number
  y: number
}

const frameCorners = ({ width, height }: Pick<Frame, 'width' | 'height'>): Point[] => [
  { x: 0, y: 0 },
  { x: width, y: 0 },
  { x: 0, y: height },
  { x: width, y: height },
]

/**
 * Puts the line where it stands and keeps it there: straight into its style on each step
 * of the camera, as the Stage does for the world. `side` is where it stands, `placed`
 * false until the frame has said where the element is.
 */
function usePlace(boxRef: RefObject<HTMLElement | null>, thing: AskThing, shell: EditorShell) {
  const side = useAskBeside((s) => s.side)
  const [placed, setPlaced] = useState(false)
  /** the corners of what is picked, in the px of its frame; null until they are known */
  const corners = useRef<Point[] | null>(null)
  const was = useRef<BesideSide | null>(null)
  const listWas = useRef<ListSide | null>(null)
  const element = thing.kind === 'element' ? thing : null
  const frameId = element?.frameId
  const selectors = useStore((s) => (element ? pickedSelectors(s).join('\n') : ''))

  const place = useCallback(() => {
    const box = boxRef.current
    const stage = box?.parentElement
    if (!box || !stage || (frameId && !corners.current)) return
    const room = { ...roomOf(shell, { width: stage.clientWidth, height: stage.clientHeight }), stack: stackOf(stage) }
    box.style.width = `${besideWidth(room.view)}px`
    const height = box.offsetHeight
    const at = besidePlace(onScreen(thing, corners.current), height, room, was.current)
    was.current = at.side
    box.style.transform = `translate(${Math.round(at.left)}px, ${Math.round(at.top)}px)`
    const list = box.querySelector<HTMLElement>('[data-ask-menu]')
    if (list) {
      /* its line is not in what it scrolls */
      const full = list.scrollHeight + list.offsetHeight - list.clientHeight
      const wanted = Math.min(full, LIST_MAX, stage.clientHeight * LIST_SHARE)
      const spot = listPlace(at, height, wanted, room, listWas.current)
      list.dataset.at = spot.side
      list.style.maxHeight = `${spot.height}px`
      listWas.current = spot.side
    } else listWas.current = null
    const now = useAskBeside.getState()
    if (now.side !== at.side || now.height !== height) useAskBeside.setState({ side: at.side, height })
    setPlaced(true)
  }, [boxRef, thing, frameId, shell])

  /* the elements themselves are the frame's to measure */
  const [, setMeasured] = useState(0)
  useEffect(() => {
    if (!frameId) return
    let latest = 0
    let left = false
    const measure = () => {
      const turn = ++latest
      const all = selectors.split('\n').filter(Boolean)
      void Promise.all(all.map((selector) => inspectElement(frameId, selector))).then((infos) => {
        if (left || turn !== latest) return
        const found = infos.flatMap((info) => (info ? cornersOf(info) : []))
        /* a frame off screen has nobody to ask: what it said last still holds */
        if (found.length || !corners.current) corners.current = found
        setMeasured((count) => count + 1)
      })
    }
    measure()
    const off = onFrameChange(frameId, measure)
    return () => {
      left = true
      off()
    }
  }, [frameId, selectors])

  /* also when a list opens, or has other rows */
  useLayoutEffect(place)
  useEffect(() => {
    const box = boxRef.current
    const off = useStore.subscribe((s, before) => {
      if (s.viewport !== before.viewport || s.canvas !== before.canvas) place()
    })
    if (!box || typeof ResizeObserver === 'undefined') return off
    const resized = new ResizeObserver(place)
    resized.observe(box)
    if (box.parentElement) resized.observe(box.parentElement)
    /* a card, the chip of a review or the line of a tool comes or goes */
    const dock = box.parentElement?.querySelector('[data-bar-dock]')
    const inside = new MutationObserver(place)
    if (dock) {
      resized.observe(dock)
      inside.observe(dock, { subtree: true, childList: true })
    }
    return () => {
      off()
      resized.disconnect()
      inside.disconnect()
    }
  }, [boxRef, place])

  return { side, placed }
}

/** The upright box round the thing, in the px of the stage; null when there is none. */
function onScreen(thing: AskThing, corners: Point[] | null): Box | null {
  const { canvas, viewport } = useStore.getState()
  if (!canvas || thing.kind === 'page') return null
  const ids = thing.kind === 'frames' ? thing.ids : [thing.frameId]
  const world = canvas.frames
    .filter((frame) => ids.includes(frame.id))
    .flatMap((frame) =>
      (thing.kind === 'frames' ? frameCorners(frame) : (corners ?? [])).map((point) => frameWorldPoint(point, frame)),
    )
  return boxRound(world.map(({ x, y }) => ({ x: x * viewport.zoom + viewport.x, y: y * viewport.zoom + viewport.y })))
}

/* ---- what closes it ---- */

/** The menus of the line. */
const MENUS = '[data-model-menu], [data-ask-plus-menu]'
/** The line, its menus and its button. */
const OWN = `[data-ask-beside], ${MENUS}, [data-model-list], [data-ask]`

/** A press anywhere else closes it and does what it does: there is nothing over the page
 *  to catch it. Only a pan leaves it open, and `away`, a window that it opened itself:
 *  what one does there is not a press beside the line. */
function useClosing(boxRef: RefObject<HTMLElement | null>, away: boolean) {
  useEffect(() => {
    if (away) return
    let timer = 0
    const closeAfter = () => (timer = window.setTimeout(closeBeside))
    /* the wall that says that no task is left stands over it */
    const isOwn = (target: EventTarget | null) =>
      useStore.getState().limitWall || (target instanceof Element && !!target.closest(OWN))

    function onPress(e: PointerEvent) {
      if (isOwn(e.target)) return
      const { tool, panMode } = useStore.getState()
      if (e.target instanceof Element && e.target.closest('.stage')) {
        const { button, pointerType } = e
        const action = resolvePointerAction({ tool, target: 'frame', button, pointerType, spaceHeld: panMode })
        if (action !== 'pan') closeBeside()
        return
      }
      /* above the bar, what stands on the line comes down when it goes: not under the
         pointer that presses it */
      window.addEventListener('pointerup', closeAfter, { capture: true, once: true })
    }
    /* another field or a dialog has the keyboard */
    function onFocus(e: FocusEvent) {
      if (isOwn(e.target)) return
      if (isTypingTarget(e.target) || (e.target instanceof Element && e.target.closest('[role="dialog"]')))
        closeBeside()
    }
    /* a press inside a frame that is being used never reaches the page */
    function onBlur() {
      if (document.activeElement instanceof HTMLIFrameElement) closeBeside()
    }
    /* Esc with the keyboard on the canvas, after a pan: the line first, the pick next */
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      const { target } = e
      if (boxRef.current?.contains(target as Node) || isTypingTarget(target)) return
      if (target instanceof Element && target.closest('[role="menu"], [role="dialog"]')) return
      /* its menu closes first, also when the keyboard has not reached it */
      if (document.querySelector(MENUS)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      leaveBeside()
    }
    window.addEventListener('pointerdown', onPress, true)
    window.addEventListener('focusin', onFocus)
    window.addEventListener('blur', onBlur)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pointerup', closeAfter, true)
      window.removeEventListener('pointerdown', onPress, true)
      window.removeEventListener('focusin', onFocus)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [boxRef, away])
}

/** The wheel over the line moves the canvas under it, as beside it, unless the words or
 *  what goes with them have something to scroll. Over a list it is the list's. */
function useWheelThrough(boxRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const box = boxRef.current
    if (!box) return
    const onWheel = (e: WheelEvent) => {
      const zooms = e.ctrlKey || e.metaKey
      const over = e.target instanceof Element ? e.target : null
      if (!zooms && over?.closest('[data-ask-menu]')) return
      const own = over?.closest('textarea, [data-ask-beside-extras]')
      if (own && !zooms && own.scrollHeight > own.clientHeight + 1) return
      e.preventDefault()
      document.querySelector('.stage')?.dispatchEvent(new WheelEvent('wheel', e))
    }
    box.addEventListener('wheel', onWheel, { passive: false })
    return () => box.removeEventListener('wheel', onWheel)
  }, [boxRef])
}
