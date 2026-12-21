import type { AgentRunRecord } from './agentRuns.ts'
import type { ActivityItem, Frame, FrameVersionInfo } from './types.ts'

/**
 * Run replay: what one resident run did on a canvas. Frame versions carry
 * the run whose write filed them (the state that write replaced), so a
 * frame's oldest row tagged with the run is the frame as it was BEFORE the
 * run, and the first later row filed by anyone else holds what the run
 * left — proof the frame was written over since. A frame the run touched
 * with no row of its own was created by the run.
 */
export interface RunFrameChange {
  frameId: string
  name: string
  /** false = deleted since */
  exists: boolean
  /** the run made this frame: rolling back removes it */
  created: boolean
  /** the version holding the frame as it was before the run */
  beforeVersionId?: string
  /** the version holding the run's result, once a later write replaced it;
   *  absent = the live frame is still the run's result */
  afterVersionId?: string
  /** someone (a person, another run) wrote over the run's result */
  editedSince: boolean
}

export interface RunTimeline {
  runId: string
  /** absent when the ledger row is gone or the run is still going */
  run?: AgentRunRecord
  /** the run's activity lines, oldest first */
  events: ActivityItem[]
  frames: RunFrameChange[]
}

export interface RollbackResult {
  /** each restored frame and the state the rollback replaced (the undo copy),
   *  with the version it was filed as */
  restored: { frame: Frame; replaced: Pick<Frame, 'html' | 'width' | 'height'>; replacedVersionId?: string }[]
  /** frames the run created, as they were when the rollback removed them */
  deleted: Frame[]
}

/** What a rollback refuses without confirmation: frames written over since. */
export interface RollbackConflict {
  conflicts: Pick<RunFrameChange, 'frameId' | 'name'>[]
}

/** What a run noted of its work on a frame as it wrote it (server/
 *  runFrames.ts), rather than what the versions alone let one infer. */
export interface NotedChange {
  /** the ids its writes carry: one per execution that served it, and its own */
  ids: readonly string[]
  created: boolean
  beforeVersionId?: string
  afterVersionId?: string
}

/** The change one run made to one frame, from that frame's version rows and,
 *  when the run kept one, its own note of the change. */
export function frameChange(
  run: string | NotedChange,
  frame: { id: string; name: string; exists: boolean },
  versions: readonly FrameVersionInfo[],
  runStartedAt?: number,
): RunFrameChange {
  const noted = typeof run === 'string' ? undefined : run
  const ids = new Set(typeof run === 'string' ? [run] : run.ids)
  const isOwn = (v: FrameVersionInfo) => v.runId !== undefined && ids.has(v.runId)
  const ordered = [...versions].sort((a, b) => a.savedAt - b.savedAt)
  const own = ordered.filter(isOwn)
  const before = noted ? ordered.find((v) => v.id === noted.beforeVersionId) : own[0]
  const others = ordered.filter((v) => !isOwn(v) && (!before || v.savedAt > before.savedAt))
  /* the run's own writes happen after it starts; a state someone else filed
     later than the run's last own row (or than the run's start, for a frame
     it created) is a write over its result */
  const after = Math.max(runStartedAt ?? 0, own.at(-1)?.savedAt ?? 0)
  const later = others.find((v) => v.savedAt >= after)
  const afterVersionId = noted?.afterVersionId ?? later?.id
  return {
    frameId: frame.id,
    name: frame.name,
    exists: frame.exists,
    created: noted ? noted.created : !before,
    ...(before ? { beforeVersionId: before.id } : {}),
    ...(afterVersionId ? { afterVersionId } : {}),
    /* with a note of where the run began, an edit made between two of its own
       writes counts too: going back would lose it */
    editedSince: noted ? others.length > 0 : !!later,
  }
}
