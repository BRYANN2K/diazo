import { useCallback, useEffect, useMemo, useState } from 'react'
import { isDecidable, type ReviewDecision, type Run, type RunEvent, type RunFrame } from '../../shared/runs'
import { historyEpoch } from '../lib/history'
import { withUndone } from '../lib/runFrames'
import {
  decideFrames,
  decisionProblem,
  EditedSinceError,
  holdUndo,
  isRefused,
  readRunFrames,
  recordDecided,
} from '../lib/runReview'
import { useStore } from '../lib/store'

/** A decision refused because these frames changed after the run. */
export interface ReviewConflict {
  names: readonly string[]
  /** the same decision again, over those edits */
  force: () => void
}

/** A decision on its way: on one frame, or on every one still pending. */
export interface Deciding {
  decision: ReviewDecision
  frameId?: string
}

export interface RunReview {
  /** the frames the run created or changed; empty until they are read */
  frames: readonly RunFrame[]
  /** they are being read for the first time */
  loading: boolean
  /** they could not be read: `retry` asks again */
  failed: boolean
  retry: () => void
  /** decide on one frame, or on every one still pending; what was made for the
   *  last one goes with it */
  decide: (decision: ReviewDecision, frameId?: string) => void
  /** what was pressed, until it is done */
  deciding: Deciding | undefined
  busy: boolean
  /** the last decision did not go through, in words; it can be taken again */
  problem: string | undefined
  conflict: ReviewConflict | null
  dropConflict: () => void
}

/** How long an edit settles before the frames are read again. */
const EDITED_MS = 1000

/** Calls `onEdited` once somebody writes over one of these frames, or deletes
 *  it: what the run left is a version then, and a revert would lose the edit. */
function useEdits(frameIds: string, onEdited: () => void) {
  useEffect(() => {
    if (!frameIds) return
    const ids = new Set(frameIds.split(' '))
    const written = () =>
      new Map(useStore.getState().canvas?.frames.flatMap((f) => (ids.has(f.id) ? [[f.id, f.updatedAt] as const] : [])))
    let read = written()
    let timer: number | undefined
    const stop = useStore.subscribe((s, prev) => {
      if (timer !== undefined || s.canvas?.frames === prev.canvas?.frames) return
      const now = written()
      if ([...read].every(([id, at]) => now.get(id) === at)) return
      timer = window.setTimeout(() => {
        timer = undefined
        read = written()
        onEdited()
      }, EDITED_MS)
    })
    return () => {
      stop()
      window.clearTimeout(timer)
    }
  }, [frameIds, onEdited])
}

/**
 * The frames a run left and the decisions on them (docs/runs.md, Review):
 * read once the run can be decided on, and again after each decision the room
 * tells and after an edit to one of them.
 */
export function useRunReview(run: Run | undefined, events: readonly RunEvent[]): RunReview {
  const [loaded, setLoaded] = useState<{ runId: string; frames: RunFrame[] } | null>(null)
  const [failed, setFailed] = useState(false)
  const [reads, setReads] = useState(0)
  const [deciding, setDeciding] = useState<Deciding>()
  const [problem, setProblem] = useState<string>()
  const [conflict, setConflict] = useState<ReviewConflict | null>(null)
  const readAgain = useCallback(() => setReads((n) => n + 1), [])

  const runId = run?.id
  const state = run?.state
  const left = run !== undefined && run.frameIds.length > 0 && (isDecidable(run.state) || run.outcome !== undefined)
  const decisions = events.filter((event) => event.type === 'review_decision').length
  useEffect(() => {
    if (!runId || !left) return
    let live = true
    readRunFrames(runId)
      .then((frames) => {
        if (!live) return
        setLoaded({ runId, frames })
        setFailed(false)
      })
      .catch(() => live && setFailed(true))
    return () => {
      live = false
    }
  }, [runId, left, state, decisions, reads])

  const here = left && loaded !== null && loaded.runId === runId ? loaded : undefined
  const read = here?.frames ?? NO_FRAMES
  const back = useStore((s) => (runId ? s.undone[runId] : undefined))
  const frames = useMemo(() => withUndone(read, back), [read, back])
  useEdits(
    frames
      .filter(({ decision, exists, editedSince }) => decision === 'pending' && exists && !editedSince)
      .map(({ frameId }) => frameId)
      .join(' '),
    readAgain,
  )

  async function send(asked: Deciding, force: boolean) {
    if (!run) return
    const { decision, frameId } = asked
    setDeciding(asked)
    setProblem(undefined)
    const chosen = frameId ? { chosen: [frameId] } : {}
    const since = historyEpoch()
    const work = decideFrames(run, read, { decision, force, ...chosen }).then((decided) => {
      if (decided) recordDecided([decided], { since })
      return decided
    })
    holdUndo(work)
    try {
      const decided = await work
      if (decided) setLoaded({ runId: run.id, frames: decided.frames })
      else readAgain()
    } catch (err) {
      if (err instanceof EditedSinceError) setConflict({ names: err.names, force: () => void send(asked, true) })
      else if (isRefused(err)) {
        /* somebody else decided first, or the run moved on: what is true now
           takes the place of what was pressed */
        useStore.getState().pushNotice(decisionProblem(err))
        readAgain()
      } else {
        console.error(err)
        setProblem(decisionProblem(err))
      }
    }
    setDeciding(undefined)
  }

  return {
    frames,
    loading: left && !here && !failed,
    failed: left && failed,
    retry: () => {
      setFailed(false)
      readAgain()
    },
    decide: (decision, frameId) => void send({ decision, ...(frameId ? { frameId } : {}) }, false),
    deciding,
    busy: deciding !== undefined,
    problem: left ? problem : undefined,
    conflict,
    dropConflict: () => setConflict(null),
  }
}

const NO_FRAMES: readonly RunFrame[] = []
