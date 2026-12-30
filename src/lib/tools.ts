/* The canvas tools (bottom toolbar): what a pointer-down means depends on the
   tool, on what it landed on, and on a few modifiers. Resolved here, in one
   place, so the Stage (background) and FrameView (frames) agree on it. */

import type { PlainMessageKey } from './i18n'

export type DrawingTool = 'rectangle' | 'circle' | 'path' | 'text' | 'frame'
export type Tool = 'select' | 'hand' | 'zoom' | 'mark' | DrawingTool

export function isDrawingTool(tool: Tool): tool is DrawingTool {
  return tool === 'rectangle' || tool === 'circle' || tool === 'path' || tool === 'text' || tool === 'frame'
}

/** A tool that says how it works just above the bar. */
export type ToolWithLine = DrawingTool | 'mark'

export function hasToolLine(tool: Tool): tool is ToolWithLine {
  return isDrawingTool(tool) || tool === 'mark'
}

/** `label` is a message key: translate it where the tool is drawn. Each of `keys` takes
 *  the tool; the first is the one that a line with room for one says. */
export const TOOLS: { id: Tool; label: PlainMessageKey; keys: readonly [string, ...string[]] }[] = [
  { id: 'select', label: 'canvas.toolSelect', keys: ['V'] },
  { id: 'hand', label: 'canvas.toolHand', keys: ['H'] },
  { id: 'frame', label: 'canvas.toolFrame', keys: ['F'] },
  { id: 'rectangle', label: 'canvas.toolRectangle', keys: ['R'] },
  { id: 'circle', label: 'canvas.toolCircle', keys: ['O'] },
  { id: 'path', label: 'canvas.toolPath', keys: ['P'] },
  { id: 'text', label: 'canvas.toolText', keys: ['T'] },
  /* click a thing or draw over the page: a comment (src/components/CanvasInk.tsx) */
  { id: 'mark', label: 'canvas.toolMark', keys: ['M', 'C'] },
  /* only while Z is held, no rail button (Stage.tsx) */
  { id: 'zoom', label: 'canvas.toolZoom', keys: ['Z'] },
]

export type PointerAction =
  /** drag the viewport */
  | 'pan'
  /** drag out a selection rectangle on the background */
  | 'marquee'
  /** select and move/resize the frame under the pointer (current behaviour) */
  | 'frame-drag'
  /** zoom in on a click (out with ⌥), or onto the box a drag draws */
  | 'zoom'
  /** draw an element, on the background or inside a frame */
  | 'draw'
  /** click or draw to comment, over frames or the background (never into a frame) */
  | 'mark'
  /** nothing — the press is not ours */
  | 'none'

export interface PointerContext {
  tool: Tool
  target: 'background' | 'frame'
  /** `PointerEvent.button`: 0 = primary, 1 = middle */
  button: number
  pointerType: string
  /** the space bar is held: a temporary Hand, whatever the tool */
  spaceHeld: boolean
}

export function resolvePointerAction({ tool, target, button, pointerType, spaceHeld }: PointerContext): PointerAction {
  /* the middle button pans anywhere, in any tool */
  if (button === 1) return 'pan'
  if (button !== 0) return 'none'
  if (tool === 'hand' || spaceHeld) return 'pan'
  if (tool === 'zoom') return 'zoom'
  if (isDrawingTool(tool)) return 'draw'
  if (tool === 'mark') return 'mark'
  /* a finger on the background pans: touch has no space bar, and one-finger
     pan is how phones move around */
  if (target === 'background') return pointerType === 'touch' ? 'pan' : 'marquee'
  return 'frame-drag'
}

/** The tool a bare key press picks, or null when the key is not a tool key. */
export function toolForKey(key: string): Tool | null {
  const found = TOOLS.find((t) => t.keys.includes(key.toUpperCase()))
  return found?.id ?? null
}

/** What a press of the pen was. */
export type MarkPress =
  /** "I am talking about this": a comment on what is there */
  | 'click'
  /** ink */
  | 'stroke'
  /** ink too: the one of an "i", in the drawing it joins */
  | 'dot'
  /** the hand on a sketch */
  | 'nothing'

/** A press that goes this far draws, in px of the screen. A finger is less steady than a
 *  mouse; a pen has a point, so it has the limit of the mouse. */
const DRAWS_FROM_PX = 4
const FINGER_DRAWS_FROM_PX = 8

/**
 * The one place that tells a click from a stroke. `reach` is the farthest the press went
 * from where it began, in px of the screen: a stroke that comes back to its start is a
 * stroke. `joins` says whether a stroke begun there would join the last drawing
 * (`joinsMark`). `sketch` is there when it would join an open sketch, which waits for as long
 * as one likes: a dot only just after a stroke, then nothing in its box, where one may lay the
 * hand, and a click beside it.
 */
export function markPress({
  reach,
  pointerType,
  joins,
  sketch,
}: {
  reach: number
  pointerType: string
  joins: boolean
  sketch?: { isInBox: boolean; isJustDrawn: boolean } | null
}): MarkPress {
  if (reach >= (pointerType === 'touch' ? FINGER_DRAWS_FROM_PX : DRAWS_FROM_PX)) return 'stroke'
  if (sketch && !sketch.isJustDrawn) return sketch.isInBox ? 'nothing' : 'click'
  return joins || sketch ? 'dot' : 'click'
}
