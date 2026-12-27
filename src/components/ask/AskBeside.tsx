import {
  useCallback,
  useEffect,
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
import { closeBeside, leaveBeside, sendBeside, useAskBeside, writeBeside, type BesideLine } from '../../lib/askBeside'
import type { AskThing } from '../../lib/askThing'
import { besidePlace, besideWidth, boxRound, type BesideRoom, type BesideSide, type Box } from '../../lib/besidePlace'
import { HEAD_H, type EditorShell } from '../../lib/editorShell'
import { inspectElement, onFrameChange, type ElementInfo } from '../../lib/frameBridge'
import { useT } from '../../lib/i18n'
import { keepAskKeys } from '../../lib/keepAskKeys'
import { isComposingEnter, isTypingTarget } from '../../lib/keys'
import { pickedSelectors, useStore } from '../../lib/store'
import { resolvePointerAction } from '../../lib/tools'
import { cn } from '@/lib/utils'
import { ModelPicker } from '../ModelPicker'
import { useAllowance } from '../TeamAllowance'
import { Button } from '../ui/button'
import { Note } from '../ui/note'
import { Tag } from '../ui/tag'
import { Textarea, composerTextClass } from '../ui/textarea'

/** The field grows with the words up to this many lines, then scrolls. */
const MAX_LINES = 5

/**
 * The line that asks right beside what is picked: a tag that names it, the field and
 * Send, then the model. It stands under the thing, above it, or just above the bar
 * (besidePlace.ts), and follows it as one pans or zooms.
 */
export function AskBeside({ shell }: { shell: EditorShell }) {
  const line = useAskBeside((s) => s.line)
  return line && <Line key={line.opening} line={line} shell={shell} />
}

function Line({ line, shell }: { line: BesideLine; shell: EditorShell }) {
  const t = useT()
  const { allowance } = useAllowance()
  const boxRef = useRef<HTMLFormElement>(null)
  const fieldRef = useRef<HTMLTextAreaElement>(null)
  const { thing, text, name, error, gone, focusAt } = line
  const { side, placed } = usePlace(boxRef, thing, shell)
  const sending = !!line.sending
  useClosing(boxRef)
  useWheelThrough(boxRef)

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

  const empty = !text.trim()
  const problem = gone ? t('ask.besideGone') : error

  function submit(e?: FormEvent) {
    e?.preventDefault()
    void sendBeside(allowance)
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
      className={cn('absolute top-0 left-0 z-40', !placed && 'opacity-0')}
      onSubmit={submit}
      onKeyDown={onKeyDown}
    >
      <div className="glass-strong flex animate-enter flex-col rounded-bar">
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
            placeholder={t(thing.kind === 'page' ? 'ask.besidePlaceholderPage' : 'ask.besidePlaceholder')}
            className={cn('mt-[5px] block min-w-0 flex-1 placeholder:truncate', composerTextClass)}
            value={text}
            onChange={(e) => writeBeside(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.shiftKey || isComposingEnter(e)) return
              e.preventDefault()
              submit()
            }}
          />
          <Button
            variant="action"
            size="sm"
            type="submit"
            data-ask-beside-send=""
            disabled={empty || sending || gone}
            className="flex-none"
          >
            {t(sending ? 'ask.sending' : error && !gone ? 'ask.besideAgain' : 'ask.send')}
          </Button>
        </div>
        {problem && (
          <Note tone="error" size="sm" className="mx-3 mb-2 self-start" data-ask-beside-problem="">
            {problem}
          </Note>
        )}
        <div className="flex h-9 items-center justify-end border-t border-line px-1.5">
          <ModelPicker disabled={sending} over={boxRef} side={side === 'under' ? 'bottom' : 'top'} />
        </div>
        <span role="status" className="sr-only">
          {sending && t('ask.sending')}
        </span>
      </div>
    </form>
  )
}

/* ---- where it stands ---- */

interface Size {
  width: number
  height: number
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
  const element = thing.kind === 'element' ? thing : null
  const frameId = element?.frameId
  const selectors = useStore((s) => (element ? pickedSelectors(s).join('\n') : ''))

  const place = useCallback(() => {
    const box = boxRef.current
    const stage = box?.parentElement
    if (!box || !stage || (frameId && !corners.current)) return
    const room = roomOf(shell, { width: stage.clientWidth, height: stage.clientHeight })
    box.style.width = `${besideWidth(room.view)}px`
    const height = box.offsetHeight
    const at = besidePlace(onScreen(thing, corners.current), height, room, was.current)
    was.current = at.side
    box.style.transform = `translate(${Math.round(at.left)}px, ${Math.round(at.top)}px)`
    const now = useAskBeside.getState()
    if (now.side !== at.side || now.height !== height) useAskBeside.setState({ side: at.side, height })
    setPlaced(true)
  }, [boxRef, thing, frameId, shell])

  /* the elements themselves are the frame's to measure */
  const [measured, setMeasured] = useState(0)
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

  useLayoutEffect(place, [place, measured])
  useEffect(() => {
    const box = boxRef.current
    const off = useStore.subscribe((s, before) => {
      if (s.viewport !== before.viewport || s.canvas !== before.canvas) place()
    })
    if (!box || typeof ResizeObserver === 'undefined') return off
    const resized = new ResizeObserver(place)
    resized.observe(box)
    if (box.parentElement) resized.observe(box.parentElement)
    return () => {
      off()
      resized.disconnect()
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

/** The line, its menu and its button. */
const OWN = '[data-ask-beside], [data-model-menu], [data-model-list], [data-ask]'

/** A press anywhere else closes it and does what it does: there is nothing over the page
 *  to catch it. Only a pan leaves it open. */
function useClosing(boxRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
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
      /* the menu of the model closes first, also when the keyboard has not reached it */
      if (document.querySelector('[data-model-menu]')) return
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
  }, [boxRef])
}

/** The wheel over the line moves the canvas under it, as beside it, unless the words
 *  have something to scroll. */
function useWheelThrough(boxRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const box = boxRef.current
    if (!box) return
    const onWheel = (e: WheelEvent) => {
      const field = e.target instanceof HTMLTextAreaElement ? e.target : null
      if (field && !e.ctrlKey && !e.metaKey && field.scrollHeight > field.clientHeight + 1) return
      e.preventDefault()
      document.querySelector('.stage')?.dispatchEvent(new WheelEvent('wheel', e))
    }
    box.addEventListener('wheel', onWheel, { passive: false })
    return () => box.removeEventListener('wheel', onWheel)
  }, [boxRef])
}
