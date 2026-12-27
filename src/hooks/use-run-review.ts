import { useEffect, useState } from 'react'
import { isDecidable, type ReviewDecision, type Run, type RunEvent, type RunFrame } from '../../shared/runs'
import { ApiError, api, errorMessage } from '../lib/api'
import { recordServerChange } from '../lib/history'
import { useT } from '../lib/i18n'
import { keepRow } from '../lib/runSync'
import { useStore } from '../lib/store'

/** A decision the server refused because these frames changed after the run. */
export interface ReviewConflict {
  names: string[]
  /** the same decision again, over those edits */
  force: () => void
}

export interface RunReview {
  /** the frames the run created or changed; empty until they are read */
  frames: readonly RunFrame[]
  /** they could not be read: `retry` asks again */
  failed: boolean
  retry: () => void
  busy: boolean
  /** decide on one frame, or on every one still pending */
  decide: (decision: ReviewDecision, frameId?: string) => void
  conflict: ReviewConflict | null
  dropConflict: () => void
}

/** The names a 409 lists, when it is about frames edited since the run. */
function conflictNames(err: unknown): string[] | undefined {
  const listed = err instanceof ApiError && err.status === 409 ? err.body.conflicts : undefined
  return Array.isArray(listed) ? listed.map((c: { name?: unknown }) => String(c.name ?? '')) : undefined
}

/**
 * The frames a run left and the decisions on them (docs/runs.md, Review):
 * read once the run can be decided on, and again after each decision the room
 * tells. What a revert put back or removed is one undo step here.
 */
export function useRunReview(run: Run | undefined, events: readonly RunEvent[]): RunReview {
  const t = useT()
  const [loaded, setLoaded] = useState<{ runId: string; frames: RunFrame[] } | null>(null)
  const [failed, setFailed] = useState(false)
  const [reads, setReads] = useState(0)
  const [busy, setBusy] = useState(false)
  const [conflict, setConflict] = useState<ReviewConflict | null>(null)

  const runId = run?.id
  const state = run?.state
  const left = run !== undefined && run.frameIds.length > 0 && (isDecidable(run.state) || run.outcome !== undefined)
  const decisions = events.filter((event) => event.type === 'review_decision').length
  useEffect(() => {
    if (!runId || !left) return
    let live = true
    api
      .getRunFrames(runId)
      .then((res) => {
        if (!live) return
        setLoaded({ runId, frames: res.frames })
        setFailed(false)
      })
      .catch(() => live && setFailed(true))
    return () => {
      live = false
    }
  }, [runId, left, state, decisions, reads])

  async function send(decision: ReviewDecision, frameId: string | undefined, force: boolean) {
    if (!runId) return
    setBusy(true)
    try {
      const result = await keepRow(
        runId,
        api.decideRunFrames(runId, { decision, force, ...(frameId ? { frameId } : {}) }),
      )
      const s = useStore.getState()
      const taken = result.restored.filter(({ frame }) => s.refreshFrame(frame))
      recordServerChange(taken, result.deleted)
      /* a list read again meanwhile, after somebody else's decision, is newer */
      setLoaded((held) => (held === loaded ? { runId, frames: result.frames } : held))
    } catch (err) {
      const names = conflictNames(err)
      if (names) setConflict({ names, force: () => void send(decision, frameId, true) })
      else {
        /* somebody else decided first, or the run moved on: show what is true now */
        useStore.getState().pushNotice(errorMessage(err, t('panels.runDecisionFailed')))
        setReads((n) => n + 1)
      }
    }
    setBusy(false)
  }

  return {
    frames: left && loaded && loaded.runId === runId ? loaded.frames : NO_FRAMES,
    failed: left && failed,
    retry: () => setReads((n) => n + 1),
    busy,
    decide: (decision, frameId) => void send(decision, frameId, false),
    conflict,
    dropConflict: () => setConflict(null),
  }
}

const NO_FRAMES: readonly RunFrame[] = []
