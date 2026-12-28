import { create } from 'zustand'
import { isSameValue, readSliders, type Slider } from '../../shared/sliders'
import type { Frame } from '../../shared/types'
import { buildLayerTree } from './layers'
import { sliderIn } from './sliderSaves'
import { useStore } from './store'

/**
 * What agents did to the sliders of the open canvas while this tab watched. The
 * room says who writes a frame, and the HTML does not say when, so it is noted
 * here as it comes: a slider that an agent has moved, or added to a frame that
 * was already there, until one has picked the frame and let it go.
 *
 * A drawing that arrives in pieces loses its sliders and gets them back. It is
 * compared once it is over, with the frame from before it began, and meanwhile
 * the frame has the sliders it had.
 */

interface Move {
  /** the agent */
  by: string
  /** the value it wrote, as text */
  text: string
}
interface Drawing {
  by: string
  /** the HTML from before the drawing began; null when this tab came in the middle */
  before: string | null
  /** the HTML whose sliders the frame has until the drawing is over */
  shown: string
}
interface AgentMoves {
  /** by frame, then by variable */
  moves: Readonly<Record<string, Readonly<Record<string, Move>>>>
  drawings: Readonly<Record<string, Drawing>>
}

export const useAgentMoves = create<AgentMoves>(() => ({ moves: {}, drawings: {} }))

/** The agent that has just moved this slider, by its name. */
export function moverOf({ moves }: AgentMoves, frameId: string, slider: Slider): string | undefined {
  const move = moves[frameId]?.[slider.variable]
  return move && isSameValue(slider, move.text, slider.text) ? move.by : undefined
}

/* one drawing may go on in another way at once: played back, then written in pieces */
const SAME_DRAWING_MS = 1_000
const ended = new Map<string, { before: string | null; at: number }>()

const frameNow = (frameId: string) => useStore.getState().canvas?.frames.find((frame) => frame.id === frameId)

function without<T>(record: Readonly<Record<string, T>>, key: string): Record<string, T> {
  const { [key]: _gone, ...rest } = record
  return rest
}

function setMoves(frameId: string, moves: Readonly<Record<string, Move>>) {
  useAgentMoves.setState((s) => ({
    moves: Object.keys(moves).length ? { ...s.moves, [frameId]: moves } : without(s.moves, frameId),
  }))
}

/** Note what the agent `by` moved or added between two versions of a frame. A value that a person set is never its
 *  own, also when they set it between two pieces of one drawing: the server keeps those from every agent. */
function compare(frameId: string, before: string, after: string, by: string) {
  const sliders = readSliders(after).sliders.filter(({ setBy }) => setBy === null)
  if (!sliders.length) return
  const old = new Map(readSliders(before).sliders.map((slider) => [slider.variable, slider]))
  const isMoved = (slider: Slider) => {
    const was = old.get(slider.variable)
    return !!was && !(was.kind === slider.kind && isSameValue(slider, was.text, slider.text))
  }
  const added = sliders.filter((slider) => !old.has(slider.variable))
  /* a frame that was empty is drawn from nothing: these are the first values it has */
  const wasThere = added.length > 0 && buildLayerTree(before).length > 0
  const noted = [...sliders.filter(isMoved), ...(wasThere ? added : [])]
  if (!noted.length) return
  const moves = noted.map((slider): [string, Move] => [slider.variable, { by, text: slider.text }])
  setMoves(frameId, { ...useAgentMoves.getState().moves[frameId], ...Object.fromEntries(moves) })
}

/** An agent wrote a frame, in one go or a piece of a drawing. Before the page has it. */
export function agentWrote(frame: Pick<Frame, 'id' | 'html'>, by: string) {
  const old = frameNow(frame.id)
  if (!old || old.htmlDeferred || old.html === frame.html || frame.id in useAgentMoves.getState().drawings) return
  compare(frame.id, old.html, frame.html, by)
}

const hasSlidersOf = (html: string, older: string) => {
  const names = new Set(readSliders(html).sliders.map((slider) => slider.variable))
  return readSliders(older).sliders.every((slider) => names.has(slider.variable))
}

/** A drawing begins. The page still has the frame from before it. */
export function agentBegan(frameId: string, by: string) {
  const { drawings } = useAgentMoves.getState()
  const frame = frameNow(frameId)
  if (!frame || frameId in drawings) return
  const last = ended.get(frameId)
  const goesOn = last && Date.now() - last.at < SAME_DRAWING_MS
  const before = goesOn ? last.before : frame.htmlDeferred ? null : frame.html
  const shown = before !== null && !hasSlidersOf(frame.html, before) ? before : frame.html
  useAgentMoves.setState({ drawings: { ...drawings, [frameId]: { by, before, shown } } })
}

/** A drawing is over, and the page has the finished frame. */
export function agentEnded(frameId: string) {
  const { drawings } = useAgentMoves.getState()
  const drawing = drawings[frameId]
  if (!drawing) return
  useAgentMoves.setState({ drawings: without(drawings, frameId) })
  ended.set(frameId, { before: drawing.before, at: Date.now() })
  const frame = frameNow(frameId)
  if (frame && drawing.before !== null) compare(frameId, drawing.before, frame.html, drawing.by)
}

/** The room says which frames are drawn, as this tab comes in or comes back. */
export function agentsDrawing(streams: Readonly<Record<string, { name: string }>>) {
  const { drawings } = useAgentMoves.getState()
  for (const frameId of Object.keys(drawings)) if (!(frameId in streams)) agentEnded(frameId)
  const came = Object.entries(streams).flatMap(([frameId, { name }]): [string, Drawing][] => {
    const frame = frameNow(frameId)
    return !frame || frameId in drawings ? [] : [[frameId, { by: name, before: null, shown: frame.html }]]
  })
  if (came.length) useAgentMoves.setState((s) => ({ drawings: { ...s.drawings, ...Object.fromEntries(came) } }))
}

/* ---- what puts an end to a note ---- */

/** The frames that were picked alone: their sliders were on the screen. */
const picked = new Set<string>()

useStore.subscribe((now, prev) => {
  if (now.canvas?.id !== prev.canvas?.id) {
    picked.clear()
    ended.clear()
    useAgentMoves.setState({ moves: {}, drawings: {} })
    return
  }
  if (now.selectedIds !== prev.selectedIds) letGo(now.selectedIds)
  if (now.canvas !== prev.canvas) dropChanged()
})

function letGo(selectedIds: readonly string[]) {
  for (const frameId of picked)
    if (!selectedIds.includes(frameId)) {
      picked.delete(frameId)
      setMoves(frameId, {})
    }
  if (selectedIds.length === 1) picked.add(selectedIds[0]!)
}

/** Once a person has set another value, the agent did not do it last, also when ⌘Z brings its value back. */
function dropChanged() {
  const { moves, drawings } = useAgentMoves.getState()
  for (const [frameId, noted] of Object.entries(moves)) {
    if (frameId in drawings) continue
    const html = frameNow(frameId)?.html ?? ''
    const kept = Object.entries(noted).filter(([variable, { text }]) => {
      const slider = sliderIn(html, variable)
      return slider && isSameValue(slider, text, slider.text)
    })
    if (kept.length < Object.keys(noted).length) setMoves(frameId, Object.fromEntries(kept))
  }
}
