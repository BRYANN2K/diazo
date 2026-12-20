import {
  boxOf,
  isMarkColor,
  isMarkIntent,
  roundBox,
  simplifyStroke,
  toLocal,
  unionBox,
  type InkBox,
  type InkPoint,
  type InkStroke,
  type MarkInk,
  type MarkIntent,
  type MarkRef,
  type MarkTarget,
} from '../shared/reviewInk.ts'
import type { MarkInput } from './actions.ts'

/** What a mark's frame must offer: where it sits now and its revision. */
export interface MarkFrame {
  id: string
  x: number
  y: number
  updatedAt: number
}

const MAX_STROKES = 40
const MAX_POINTS = 2_000
const MAX_TARGETS = 12
const MAX_REFS = 8
const MAX_NOTE = 2_000
const MAX_TEXT = 300

type Parsed = MarkInput | { error: string }

export interface MarkPatch {
  note?: string
  intent?: MarkIntent
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function point(value: unknown): InkPoint | null {
  return isRecord(value) && finite(value.x) && finite(value.y) ? { x: value.x, y: value.y } : null
}

function box(value: unknown): InkBox | null {
  if (!isRecord(value)) return null
  const { x, y, width, height } = value
  return finite(x) && finite(y) && finite(width) && finite(height) && width >= 0 && height >= 0
    ? roundBox({ x, y, width, height })
    : null
}

function shortText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, MAX_TEXT) : undefined
}

function stroke(value: unknown): InkStroke | null {
  if (!isRecord(value) || (value.kind !== 'pen' && value.kind !== 'arrow') || !Array.isArray(value.points)) return null
  if (!value.points.length || value.points.length > MAX_POINTS) return null
  const points = value.points.map(point)
  if (points.some((p) => p === null)) return null
  const clean = points as InkPoint[]
  /* an arrow is its two ends; a pen is kept to the detail a reader can see */
  return value.kind === 'arrow'
    ? { kind: 'arrow', points: [clean[0]!, clean[clean.length - 1]!] }
    : { kind: 'pen', points: simplifyStroke(clean, 0.75) }
}

function target(value: unknown, frameOf: (id: string) => MarkFrame | undefined): MarkTarget | null {
  if (!isRecord(value) || typeof value.frameId !== 'string' || !frameOf(value.frameId)) return null
  if (value.kind !== 'element' && value.kind !== 'image-region') return null
  if (value.relation !== 'encloses' && value.relation !== 'crosses' && value.relation !== 'points') return null
  const bbox = box(value.bbox)
  if (!bbox) return null
  const elementId = shortText(value.elementId)
  const selector = shortText(value.selector)
  const tag = shortText(value.tag)
  const text = shortText(value.text)
  return {
    frameId: value.frameId,
    kind: value.kind,
    relation: value.relation,
    ...(elementId ? { elementId } : selector ? { selector } : {}),
    ...(tag ? { tag: tag.toLowerCase().slice(0, 40) } : {}),
    ...(text ? { text: text.slice(0, 80) } : {}),
    bbox,
  }
}

function ref(value: unknown, frameOf: (id: string) => MarkFrame | undefined): MarkRef | null {
  if (!isRecord(value) || typeof value.frameId !== 'string' || !frameOf(value.frameId)) return null
  const region = box(value.region)
  if (!region) return null
  return { frameId: value.frameId, region, ...(value.image === true ? { image: true } : {}) }
}

/**
 * A mark as a browser sent it, checked and completed. The strokes are world
 * points; the bounds, the frame-local copy and the frame revision are worked
 * out here from the frame as the server holds it, never taken on trust.
 * Targets and refs come from the browser (only it has the live DOM) and are
 * kept to known shapes on frames of this canvas.
 */
export function parseMarkInput(body: unknown, frameOf: (id: string) => MarkFrame | undefined): Parsed {
  if (!isRecord(body)) return { error: 'body required' }
  if (typeof body.pageId !== 'string' || !body.pageId) return { error: 'pageId required' }
  if (!isMarkColor(body.color)) return { error: 'color must be red, green or blue' }
  if (!Array.isArray(body.strokes) || !body.strokes.length || body.strokes.length > MAX_STROKES)
    return { error: `strokes must hold 1 to ${MAX_STROKES} strokes` }
  const strokes = body.strokes.map(stroke)
  if (strokes.some((s) => s === null)) return { error: 'every stroke needs a kind (pen or arrow) and points' }
  const clean = strokes as InkStroke[]
  if (body.intent !== undefined && !isMarkIntent(body.intent)) return { error: 'intent must be fix, keep or idea' }
  if (body.note !== undefined && typeof body.note !== 'string') return { error: 'note must be text' }
  const frame = typeof body.frameId === 'string' ? frameOf(body.frameId) : undefined
  if (body.frameId !== undefined && !frame) return { error: 'frame not found on this canvas' }
  const bbox = roundBox(unionBox(clean.map((s) => boxOf(s.points))))
  const local = frame ? clean.map((s) => toLocal(s.points, frame)) : undefined
  const ink: MarkInk = {
    color: body.color,
    strokes: clean,
    bbox,
    ...(frame && local
      ? {
          frameId: frame.id,
          frameVersion: frame.updatedAt,
          local,
          localBbox: roundBox(unionBox(local.map((points) => boxOf(points)))),
        }
      : {}),
  }
  const targets = (Array.isArray(body.targets) ? body.targets.slice(0, MAX_TARGETS) : [])
    .map((t) => target(t, frameOf))
    .filter((t): t is MarkTarget => t !== null)
  const refs = (Array.isArray(body.refs) ? body.refs.slice(0, MAX_REFS) : [])
    .map((r) => ref(r, frameOf))
    .filter((r): r is MarkRef => r !== null)
  return {
    pageId: body.pageId,
    ink,
    ...(isMarkIntent(body.intent) ? { intent: body.intent } : {}),
    targets,
    refs,
    ...(typeof body.note === 'string' ? { note: body.note.slice(0, MAX_NOTE) } : {}),
  }
}

/** A draft mark's edit: a new note, a new intent, or both. */
export function parseMarkPatch(body: unknown): MarkPatch | { error: string } {
  if (!isRecord(body)) return { error: 'body required' }
  const patch: MarkPatch = {}
  if (body.note !== undefined) {
    if (typeof body.note !== 'string') return { error: 'note must be text' }
    patch.note = body.note.slice(0, MAX_NOTE)
  }
  if (body.intent !== undefined) {
    if (!isMarkIntent(body.intent)) return { error: 'intent must be fix, keep or idea' }
    patch.intent = body.intent
  }
  if (patch.note === undefined && patch.intent === undefined) return { error: 'note or intent required' }
  return patch
}
