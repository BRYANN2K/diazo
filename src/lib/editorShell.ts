import { fitColumn } from './panelWidths'
import type { StageInsets } from './viewFit'

/* The shell of the editor on a computer, in px from the window's edges
   (docs/design/interface.md, "The editor"). The stage always fills the window
   and the chrome lies over it, so what is on the page keeps its place on the
   screen whatever opens or closes. What the chrome leaves free is worked out
   here and nowhere else: the camera, the bar, the rulers and the notices all
   read this. */

/** the air round a floating column, and round its head */
export const EDGE = 12
/** the head of each column */
export const HEAD_H = 48
/** the head at the right, always this wide */
export const HEAD_W = 268
/** what the canvas keeps free under the heads */
const HEAD_AIR = 4
export const SETTINGS_W = 288
export const RULER_PX = 20
/* the bar: 44px tall, 16px off the bottom; what stands on it starts 12px higher */
export const BAR_BOTTOM = 16
const BAR_H = 44
export const ABOVE_BAR = BAR_BOTTOM + BAR_H + 12
/** the line of a tool, with the air under it */
export const TOOL_LINE = 32 + 12
/** what the bar and what stands on it keep from a column or the window's edge */
const BAR_AIR = 8
/* with less room than this for the bar, the line of a path tightens, so that its sentence
   keeps a letter and its "…" */
const SHORT_ROOM = 312
/* the narrowest canvas the left column squeezes, while its minimum allows */
const CANVAS_MIN = 320

export interface ShellState {
  /** the window's width */
  viewport: number
  docked: boolean
  leftOpen: boolean
  /** the width somebody chose for the left column */
  leftWidth: number
  rightOpen: boolean
  rulers: boolean
  /** what the Motion timeline takes off the bottom */
  bottom: number
  /** the bar's own width, before anything cuts it; 0 until it is measured */
  barWidth: number
}

export interface EditorShell {
  /** the left column, open or not: its head keeps this place */
  column: { left: number; top: number; bottom: number; width: number; max: number }
  /** the head at the right, which nothing moves */
  head: { top: number; right: number }
  /** how far the floating chrome steps in past the rulers */
  step: number
  /** what the columns take of the canvas at each side, rulers left out */
  sides: { left: number; right: number }
  /** where the canvas itself starts at each side: docked, beside the columns;
   *  floating, at the window's edges */
  canvas: { left: number; right: number }
  /** what covers the stage at each edge */
  insets: StageInsets
  /** the bar's middle, and the widest thing that can stand there clear of the columns */
  bar: { middle: number; room: number }
  /** the widest line that can stand on the bar, and whether that is short */
  line: { room: number; short: boolean }
}

export function editorShell(state: ShellState): EditorShell {
  const { viewport, docked, leftOpen, leftWidth, rightOpen, bottom } = state
  const ruler = state.rulers ? RULER_PX : 0
  const step = docked ? 0 : ruler
  /** what one side takes: a column, and the air round a floating one */
  const side = (open: boolean, width: number) => {
    if (docked) return open ? width : 0
    return open ? EDGE + width + EDGE : EDGE
  }
  const fitLeft = (right: boolean) =>
    fitColumn(leftWidth, viewport, side(true, 0) + side(right, SETTINGS_W) + ruler + CANVAS_MIN)

  const column = fitLeft(rightOpen)
  const sides = { left: step + side(leftOpen, column.width), right: side(rightOpen, SETTINGS_W) }
  const between = { from: sides.left, to: viewport - sides.right }
  /* with the two columns open, whatever is open now */
  const bothOpen = {
    from: step + side(true, fitLeft(true).width),
    to: viewport - side(true, SETTINGS_W),
  }
  const bar = placeBar(state.barWidth, bothOpen, between)
  const air = docked ? 0 : EDGE
  const short = bar.room < SHORT_ROOM

  return {
    column: {
      left: docked ? 0 : step + EDGE,
      top: docked ? 0 : step + EDGE,
      bottom: docked ? 0 : EDGE,
      ...column,
    },
    head: { top: step + air, right: air },
    step,
    sides,
    canvas: docked ? sides : { left: 0, right: 0 },
    insets: {
      top: step + air + HEAD_H + HEAD_AIR,
      right: sides.right,
      bottom: bottom + ABOVE_BAR,
      left: sides.left + (docked ? ruler : 0),
    },
    bar,
    /* where it is short, the air a floating column has round it is enough */
    line: { room: bar.room + (short && !docked ? 2 * BAR_AIR : 0), short },
  }
}

interface Span {
  from: number
  to: number
}

const middleOf = ({ from, to }: Span) => (from + to) / 2

/** The bar stands in the middle of the room there is when both columns are
 *  open, so it holds still when one closes; where it does not fit there, in
 *  the middle of the room there is. */
function placeBar(barWidth: number, bothOpen: Span, between: Span): { middle: number; room: number } {
  const fits = bothOpen.to - bothOpen.from >= barWidth + 2 * BAR_AIR
  const middle = middleOf(fits ? bothOpen : between)
  return { middle, room: 2 * (Math.min(middle - between.from, between.to - middle) - BAR_AIR) }
}
