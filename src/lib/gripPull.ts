import { frameDesignPoint, type TurnedRect } from '../../shared/frameRotation'
import { movedTo, standingAt, type NumberSlider } from '../../shared/sliders'
import { swallowClick } from '@/components/tune/use-number-pull'
import { clientToWorld } from './commentMove'
import { tryGrip, type GripShape } from './frameBridge'
import { pathOf, staysWithin, valueNear, valuesToTry, type PathPoint, type Point } from './gripPath'
import { useStore } from './store'

/* One pull of a thing on the canvas, from the press to the moment it is let go. It
   has the steps and the keys of the row (use-number-pull.ts); what differs is where
   the value comes from: the place of the hand, not how far it went sideways. */

/** how far a hand goes before a press is a pull */
const TRAVEL_PX = 3
/** a thing that goes less far than this on the screen is pulled as the line of a row */
export const NEAR_PX = 24
/** the length of that line */
const LINE_PX = 240
/** two places of the path are as near as each other, to this */
const SLACK_PX = 3
const MODIFIERS = new Set(['Shift', 'Alt', 'Meta', 'Control'])

/** What shows while one pulls. */
export interface PullMarks {
  /** where the thing can go; empty when it hardly moves */
  path: readonly PathPoint[]
  /** where the agent had left it */
  outline: GripShape | null
}

export interface GripPull {
  stage: HTMLElement
  /** the frame as it is now: it may move under the hand */
  frame: () => TurnedRect & { id: string }
  /** the slider as it is now */
  slider: () => NumberSlider
  /** the value that shows at the press */
  from: string
  onMarks: (marks: PullMarks) => void
  onShow: (text: string) => void
  onKeep: (text: string) => void
  onGiveBack: () => void
  /** it is over, whatever became of the value */
  onEnd: () => void
}

/** Pull from this press on. Returns what lets go of the thing and keeps its value. */
export function pullGrip(press: PointerEvent, pull: GripPull): () => void {
  const { stage, from } = pull
  const { pointerId } = press
  const inFrame = (at: { clientX: number; clientY: number }) =>
    frameDesignPoint(clientToWorld(at.clientX, at.clientY), pull.frame())
  const zoom = () => useStore.getState().viewport.zoom
  /* how far the hand went, at the speed of its keys: in the frame, and along a line */
  const went: Point = { x: 0, y: 0 }
  let along = 0
  let [lastX, lastY] = [press.clientX, press.clientY]
  let last = inFrame(press)
  /* null until the frame has said where the thing can go */
  let path: readonly PathPoint[] | null = null
  let value = standingAt(pull.slider(), from)
  let start: Point | null = null
  let text = from
  let stride = 1
  let isPulling = false
  let isLetGo = false
  let isOver = false
  let cursor: HTMLStyleElement | null = null
  let marks: GripShape | null = null

  const slider = pull.slider()
  void tryGrip(pull.frame().id, slider.variable, valuesToTry(slider), slider.left).then((trial) => {
    if (isOver) return
    const places = pathOf(trial?.places ?? [])
    const isLine = places.length < 2 || staysWithin(places, NEAR_PX / zoom())
    path = isLine ? [] : places
    start = trial?.places[0] ?? null
    if (isPulling) showMarks(trial?.outline ?? null)
    else marks = trial?.outline ?? null
    if (isPulling) show()
    if (isLetGo) finish()
  })
  function showMarks(outline: GripShape | null) {
    marks = outline
    pull.onMarks({ path: path ?? [], outline })
  }
  function begin() {
    isPulling = true
    stage.setPointerCapture(pointerId)
    cursor = document.createElement('style')
    cursor.textContent = '* { cursor: default !important; user-select: none !important; }'
    document.head.append(cursor)
    if (path) showMarks(marks)
  }
  /* the value for the place of the hand, once there is a path to read it on */
  function show() {
    if (!path) return
    const now = pull.slider()
    const { min, max } = now
    if (path.length && start) {
      value = valueNear(path, { x: start.x + went.x, y: start.y + went.y }, value, SLACK_PX / zoom())
    } else {
      value = Math.min(max, Math.max(min, value + (along / LINE_PX) * (max - min)))
      along = 0
    }
    const next = movedTo(now, from, value, stride)
    if (next === text) return
    text = next
    pull.onShow(next)
  }
  function move(e: PointerEvent) {
    if (e.pointerId !== pointerId || isLetGo) return
    /* the button went up where the page did not hear it */
    if (!(e.buttons & 1)) return letGo()
    if (!isPulling && Math.hypot(e.clientX - press.clientX, e.clientY - press.clientY) < TRAVEL_PX) return
    if (!isPulling) begin()
    const speed = e.altKey ? 0.1 : 1
    const at = inFrame(e)
    went.x += (at.x - last.x) * speed
    went.y += (at.y - last.y) * speed
    along += (e.clientX - lastX - (e.clientY - lastY)) * speed
    last = at
    lastX = e.clientX
    lastY = e.clientY
    stride = e.shiftKey ? 10 : 1
    show()
  }
  /* the hand is off the thing: nothing of it listens any more, but the value may wait for the path */
  function release() {
    window.removeEventListener('pointermove', move, true)
    window.removeEventListener('pointerup', up, true)
    window.removeEventListener('pointercancel', up, true)
    stage.removeEventListener('lostpointercapture', up)
    window.removeEventListener('blur', letGo)
    window.removeEventListener('contextmenu', noMenu, true)
    cursor?.remove()
    if (stage.hasPointerCapture(pointerId)) stage.releasePointerCapture(pointerId)
  }
  function end() {
    isOver = true
    release()
    window.removeEventListener('keydown', onKey, true)
    pull.onEnd()
  }
  function finish() {
    if (isOver) return
    end()
    if (!isPulling) return
    if (text === from) pull.onGiveBack()
    else pull.onKeep(text)
  }
  function letGo() {
    if (isLetGo) return
    /* a hand faster than the frame: its value is still to come */
    if (!isPulling || path) return finish()
    isLetGo = true
    release()
  }
  function up(e: PointerEvent) {
    if (e.pointerId !== pointerId) return
    letGo()
    if (e.type === 'pointerup') swallowClick()
  }
  function onKey(e: KeyboardEvent) {
    if (MODIFIERS.has(e.key)) return
    /* ⌫ or a tool would change the page under the hand */
    e.stopPropagation()
    if (e.key !== 'Escape') return
    e.preventDefault()
    end()
    if (isPulling) pull.onGiveBack()
  }
  function noMenu(e: Event) {
    e.preventDefault()
    e.stopPropagation()
  }
  window.addEventListener('pointermove', move, true)
  window.addEventListener('pointerup', up, true)
  window.addEventListener('pointercancel', up, true)
  stage.addEventListener('lostpointercapture', up)
  window.addEventListener('blur', letGo)
  window.addEventListener('contextmenu', noMenu, true)
  window.addEventListener('keydown', onKey, true)
  return finish
}
