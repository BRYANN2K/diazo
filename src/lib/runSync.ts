import { isWorkOver, ROOM_REVIEWS_MAX, type Run, type RunEvent } from '../../shared/runs'
import { ApiError, api, errorMessage } from './api'
import { t } from './i18n'
import { useStore } from './store'
import { missingAfter } from './runs'

/* Keeping a run's events whole (docs/runs.md): the room sends each event
   once, live; whatever came before the client joined, or fell in a gap while
   it was away, is read over REST from the last seq it holds. Both land in the
   store merged by seq, so a page and a live event that overlap count once. */

/** Pages read per catch-up at most; a run longer than this catches up on its next gap. */
const MAX_PAGES = 10

const syncing = new Set<string>()
/** a gap seen while a catch-up was already reading: read once more after it */
const again = new Set<string>()

/** The newest seq the client holds of a run (0 for none). */
function lastHeld(runId: string): number {
  return useStore.getState().runEvents[runId]?.at(-1)?.seq ?? 0
}

/** Read what the client misses of a run, page by page, until it holds every
 *  event the server had when it asked. `tail` also reads past the newest
 *  event held: after a reconnect, the end of the story is what is missing. */
export async function syncRun(runId: string, { tail = false } = {}): Promise<void> {
  if (syncing.has(runId)) {
    again.add(runId)
    return
  }
  syncing.add(runId)
  try {
    let after = missingAfter(useStore.getState(), runId) ?? (tail ? lastHeld(runId) : undefined)
    for (let page = 0; page < MAX_PAGES && after !== undefined; page++) {
      const res = await api.getRun(runId, after)
      const s = useStore.getState()
      s.upsertRun(res.run)
      s.addRunEvents(runId, res.events)
      /* an empty page means the server holds nothing past `after` */
      if (!res.events.length) break
      after = res.nextAfter ?? missingAfter(useStore.getState(), runId)
    }
  } catch (err) {
    console.error('[runs] could not read the run', runId, err)
  } finally {
    syncing.delete(runId)
    if (again.delete(runId)) void syncRun(runId)
  }
}

/** Waiting runs asked for past what `init` carries: the list's own cap. */
const BACKLOG_READ = 200

/** The room's `init`: the rows replace the client's, and every run at work or
 *  waiting on an answer reads the events it is missing; one waiting for its
 *  review reads them when it is shown. */
export function receiveRuns(canvasId: string, runs: readonly Run[]) {
  useStore.getState().setRuns([...runs])
  const held = useStore.getState().runEvents
  for (const run of runs) if (!isWorkOver(run.state) || held[run.id]) void syncRun(run.id, { tail: true })
  if (runs.filter((run) => run.state === 'needs_review').length >= ROOM_REVIEWS_MAX) void readBacklog(canvasId)
}

/** The reviews `init` left out, so none is out of reach. */
async function readBacklog(canvasId: string) {
  try {
    const waiting = await api.listRunPage(canvasId, { filter: 'needs_me', limit: BACKLOG_READ })
    const s = useStore.getState()
    if (s.canvas?.id !== canvasId) return
    const known = new Set(s.runs.map((run) => run.id))
    for (const run of waiting.runs) if (!known.has(run.id)) s.upsertRun(run)
  } catch (err) {
    console.error('[runs] could not read the reviews waiting', canvasId, err)
  }
}

/** A `run:event` from the room; a gap before it is read over REST. */
export function receiveRunEvent(event: RunEvent) {
  const s = useStore.getState()
  /* an event of a run the client has no row for yet: the row follows */
  s.addRunEvents(event.runId, [event])
  if (missingAfter(useStore.getState(), event.runId) !== undefined) void syncRun(event.runId)
}

/** Sends a person's answer to what a run asks. One that comes too late (the
 *  run went on, somebody else answered) says so and reads where it stands. */
export async function answerRun(runId: string, answer: { option: string } | { text: string }): Promise<void> {
  const s = useStore.getState()
  try {
    s.upsertRun((await api.answerRun(runId, answer)).run)
  } catch (err) {
    const late = err instanceof ApiError && err.status === 409
    s.pushNotice(late ? t('panels.runAnswerLate') : errorMessage(err, t('panels.runAnswerFailed')))
    if (late) void syncRun(runId, { tail: true })
  }
}
