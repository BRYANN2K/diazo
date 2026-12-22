import { isOpen, isWorkOver, type PendingFrames, type Run, type RunFrame } from '../../shared/runs'
import type { Presence } from '../../shared/types'

/* What the agents' runs say of each frame, for its label and its look: the
   agent draws it, waits for an answer about it, or left it to be reviewed. */

export interface DraftingNote {
  kind: 'drafting'
  agent: string
  step?: { index: number; total: number }
}

export type FrameNote = DraftingNote | { kind: 'waiting' | 'created' | 'changed'; agent: string }

/** A frame being drawn, and by whom. */
export interface DraftedFrame {
  frameId: string
  agent: string
}

/** The part of the store the notes are read from. */
export interface FrameNoteSource {
  /** newest first */
  runs: readonly Run[]
  pendingFrames: PendingFrames
  presences: Readonly<Record<string, Presence>>
  streams: Readonly<Record<string, { name: string }>>
}

/** A frame a run created or changed, or one somebody just decided on (null). */
export interface PendingMark {
  runId: string
  frameId: string
  change: RunFrame['change'] | null
}

export function markPending(pending: PendingFrames, { runId, frameId, change }: PendingMark): PendingFrames {
  const { [frameId]: _before, ...others } = pending[runId] ?? {}
  return { ...pending, [runId]: change ? { ...others, [frameId]: change } : others }
}

/** What a frame says while `agent` draws it, with the step its run is at. */
export function drafting(agent: string, run: Run | undefined): DraftingNote {
  const { index, total } = run?.progress ?? {}
  return { kind: 'drafting', agent, ...(index && total ? { step: { index, total } } : {}) }
}

/** Each frame's note. Later writes win: a frame being drawn says so before
 *  anything else, a question goes before a review, a newer run before an older. */
function notesOf({ runs, pendingFrames, presences, streams }: FrameNoteSource): Map<string, FrameNote> {
  const notes = new Map<string, FrameNote>()
  const open = runs.filter((run) => isOpen(run.state))
  const oldestFirst = [...open].reverse()
  for (const run of oldestFirst)
    for (const [frameId, kind] of Object.entries(pendingFrames[run.id] ?? {}))
      notes.set(frameId, { kind, agent: run.agent })
  for (const run of oldestFirst)
    if (run.state === 'needs_input')
      for (const frameId of run.frameIds) notes.set(frameId, { kind: 'waiting', agent: run.agent })

  const runOn = (frameId: string, agent: string) =>
    open.find((run) => run.state === 'running' && run.agent === agent && run.frameIds.includes(frameId))
  /* an agent's presence stays on the frame it wrote last, between two writes too */
  for (const { kind, name, activeFrameId } of Object.values(presences)) {
    const run = kind === 'agent' && activeFrameId ? runOn(activeFrameId, name) : undefined
    if (activeFrameId && run) notes.set(activeFrameId, drafting(name, run))
  }
  for (const [frameId, { name }] of Object.entries(streams)) notes.set(frameId, drafting(name, runOn(frameId, name)))
  return notes
}

function sameNote(a: FrameNote, b: FrameNote): boolean {
  if (a.kind !== b.kind || a.agent !== b.agent) return false
  if (a.kind !== 'drafting' || b.kind !== 'drafting') return true
  return a.step?.index === b.step?.index && a.step?.total === b.step?.total
}

/** The frames a run made and has not finished with: an empty one is about to
 *  be filled, where an empty frame a person made stays as it is. */
function unfinishedOf({ runs, pendingFrames }: FrameNoteSource): Set<string> {
  const atWork = runs.filter((run) => !isWorkOver(run.state))
  const made = atWork.flatMap((run) => Object.entries(pendingFrames[run.id] ?? {}))
  return new Set(made.flatMap(([frameId, change]) => (change === 'created' ? [frameId] : [])))
}

function draftedOf(notes: ReadonlyMap<string, FrameNote>): DraftedFrame[] {
  return [...notes].flatMap(([frameId, { kind, agent }]) => (kind === 'drafting' ? [{ frameId, agent }] : []))
}

function sameDrafted(a: readonly DraftedFrame[], b: readonly DraftedFrame[]): boolean {
  return a.length === b.length && a.every((at, i) => at.frameId === b[i]!.frameId && at.agent === b[i]!.agent)
}

/* every frame on the stage asks for its note at every store change: the notes
   are worked out once per change of what they are read from, and a note that
   says the same stays the same object, so its frame does not render again */
let read: FrameNoteSource | undefined
let notes: ReadonlyMap<string, FrameNote> = new Map()
let unfinished: ReadonlySet<string> = new Set()
let drafted: readonly DraftedFrame[] = []

function readNotes(source: FrameNoteSource): void {
  const { runs, pendingFrames, presences, streams } = source
  const fresh =
    read?.runs === runs &&
    read.pendingFrames === pendingFrames &&
    read.presences === presences &&
    read.streams === streams
  if (fresh) return
  const next = notesOf(source)
  for (const [id, note] of next) {
    const before = notes.get(id)
    if (before && sameNote(before, note)) next.set(id, before)
  }
  notes = next
  unfinished = unfinishedOf(source)
  const drawn = draftedOf(next)
  if (!sameDrafted(drafted, drawn)) drafted = drawn
  read = { runs, pendingFrames, presences, streams }
}

export function frameNote(source: FrameNoteSource, frameId: string): FrameNote | undefined {
  readNotes(source)
  return notes.get(frameId)
}

/** Whether an agent is about to put a design in the frame, or does so now. */
export function awaitsDesign(source: FrameNoteSource, frameId: string): boolean {
  readNotes(source)
  return unfinished.has(frameId) || notes.get(frameId)?.kind === 'drafting'
}

/** The frames being drawn now; the same array until one starts or ends. */
export function draftedFrames(source: FrameNoteSource): readonly DraftedFrame[] {
  readNotes(source)
  return drafted
}
