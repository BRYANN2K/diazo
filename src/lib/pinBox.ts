import type { CommentPlace } from '../../shared/commentPlace'
import type { Beside } from '../hooks/use-window-place'
import { INK_PX, inkLines } from './inkShape'
import { useStore } from './store'
import type { DrawnInk } from './tipPlace'
import type { WorldBox } from './viewFit'

/** A pin is 24px at every zoom, round but for the corner at its bottom left. */
export const PIN = 24
/* half the width of the ink, and a little air */
const LINE = 4

function onStage(p: { x: number; y: number }) {
  const { viewport } = useStore.getState()
  return { x: p.x * viewport.zoom + viewport.x, y: p.y * viewport.zoom + viewport.y }
}

/** The pin of a comment, in the px of the stage. */
export function pinOnStage({ point, strokes }: CommentPlace): WorldBox {
  const at = onStage(point)
  /* the pin of a click is on its point, the one of a drawing off the corner of its ink */
  return strokes
    ? { x: at.x, y: at.y - PIN, width: PIN, height: PIN }
    : { x: at.x - PIN / 2, y: at.y - PIN / 2, width: PIN, height: PIN }
}

/** What was drawn, in the px of the stage. Nothing for a click. */
export function inkOnStage({ strokes }: CommentPlace): DrawnInk | undefined {
  if (!strokes) return undefined
  const { zoom } = useStore.getState().viewport
  return {
    lines: inkLines(strokes, zoom).map((line) => line.map(onStage)),
    half: (INK_PX / 2) * Math.max(1, zoom),
  }
}

/** What a window stands beside for a comment: its ink and its pin, in the px of the stage. */
export function besideComment(place: CommentPlace): Beside {
  const pin = pinOnStage(place)
  if (!place.strokes) return { thing: pin }
  const ink = place.strokes.flatMap((s) => s.points).map(onStage)
  const left = Math.min(...ink.map((p) => p.x)) - LINE
  const bottom = Math.max(...ink.map((p) => p.y)) + LINE
  /* the pin is over the top right corner, so the two make one box */
  return {
    thing: { x: left, y: pin.y, width: pin.x + pin.width - left, height: bottom - pin.y },
    ink,
    least: pin,
  }
}
