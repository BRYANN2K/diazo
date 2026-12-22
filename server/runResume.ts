import type { RunEvent } from '../shared/runs.ts'
import * as runs from './runs.ts'

/**
 * A run started over after the process running it stopped (docs/runs.md,
 * Resume). The new attempt starts fresh, from the canvas as it is now, but
 * its first turn is told what the attempt before it did: the frames it
 * touched, its last steps and its last words, read from the run's events.
 * What the cut attempts drew also counts as the work of the one that ends it.
 */

/** At most this many of a long attempt's events feed the note: its tail. */
const NOTE_EVENTS = 4_000
const MAX_FRAMES = 12
const MAX_STEPS = 6
const MAX_WORDS = 400

export interface AttemptHistory {
  /** resumes in a row since the run last went to the queue another way */
  resumes: number
  /** the note for the attempt about to start, when it is a resumed one */
  note?: string
}

type StateEvent = Extract<RunEvent, { type: 'state' }>

const isState = (event: RunEvent): event is StateEvent => event.type === 'state'

/** How many times in a row the run went back to the queue as a resume. A
 *  retry, a hand-off or a released claim starts the count again. */
export function resumesInARow(events: readonly RunEvent[]): number {
  let count = 0
  for (const event of events) {
    if (!isState(event) || event.payload.to !== 'queued') continue
    count = event.payload.resumed ? count + 1 : 0
  }
  return count
}

/**
 * The note for the attempt that starts after the run's last resume, built
 * from the events between the move before it and that resume. Undefined when
 * the run's last trip to the queue was not a resume.
 */
export function previousAttemptNote(events: readonly RunEvent[]): string | undefined {
  const queued = events.filter((e): e is StateEvent => isState(e) && e.payload.to === 'queued')
  const resume = queued.at(-1)
  if (!resume?.payload.resumed) return undefined
  const before = queued.at(-2)
  const attempt = events.filter((e) => e.seq > (before?.seq ?? 0) && e.seq < resume.seq)

  const frames = new Map<string, { name?: string; created?: boolean }>()
  for (const event of attempt) {
    if (event.type !== 'frame_touched') continue
    const seen = frames.get(event.payload.frameId) ?? {}
    frames.set(event.payload.frameId, {
      ...seen,
      ...(event.payload.name ? { name: event.payload.name } : {}),
      ...(event.payload.created ? { created: true } : {}),
    })
  }
  const ends = new Map<string, boolean>()
  for (const event of attempt) if (event.type === 'step_end') ends.set(event.payload.stepId, event.payload.ok)
  const steps = attempt
    .flatMap((event) => (event.type === 'step_start' ? [event.payload] : []))
    .slice(-MAX_STEPS)
    .map((step) => {
      const ok = ends.get(step.stepId)
      return `${step.summary} (${ok === undefined ? 'did not finish' : ok ? 'done' : 'failed'})`
    })
  const words = attempt
    .flatMap((event) => (event.type === 'text' ? [event.payload.delta] : []))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()

  const lines = [
    'This request was started before and cut off: the process running it stopped before it finished. ' +
      'Start over from the canvas as it is now. Keep what the earlier attempt already did, check it, ' +
      'and do not redo it.',
  ]
  if (frames.size > 0) {
    const listed = [...frames].slice(0, MAX_FRAMES).map(([id, f]) => {
      const label = f.name
        ? `“${f.name}” (${id}${f.created ? ', created' : ''})`
        : `${id}${f.created ? ' (created)' : ''}`
      return label
    })
    const more = frames.size > MAX_FRAMES ? ` and ${frames.size - MAX_FRAMES} more` : ''
    lines.push(`- Frames it touched: ${listed.join(', ')}${more}`)
  } else lines.push('- Frames it touched: none')
  if (steps.length > 0) lines.push(`- Its last steps: ${steps.join('; ')}`)
  if (words) lines.push(`- Its last words: “${words.length > MAX_WORDS ? `…${words.slice(-MAX_WORDS)}` : words}”`)
  return lines.join('\n')
}

/**
 * The frames a run touched since it last went to the queue another way than a
 * resume: opened, retried, handed off or answered. Whatever another execution
 * did since then was cut off, and the one at work now carries it on. What came
 * before does not count: the answer to a question asks for more than what was
 * drawn when it was asked.
 */
export async function touchedSinceAsked(runId: string): Promise<{ since: number; frameIds: ReadonlySet<string> }> {
  const events = await runs.readEventsOfTypes(runId, ['state', 'frame_touched'])
  const asked = events.filter((e) => isState(e) && e.payload.to === 'queued' && !e.payload.resumed).at(-1)
  const touched = events.flatMap((e) =>
    e.type === 'frame_touched' && e.seq > (asked?.seq ?? 0) ? [e.payload.frameId] : [],
  )
  return { since: asked?.at ?? 0, frameIds: new Set(touched) }
}

/** A run's resume count and, for a resumed attempt, its note. */
export async function attemptHistory(runId: string): Promise<AttemptHistory> {
  const states = await runs.readEventsOfTypes(runId, ['state'])
  const resumes = resumesInARow(states)
  if (resumes === 0) return { resumes }
  const resume = states.filter((e) => isState(e) && e.payload.to === 'queued').at(-1)
  const before = (resume?.seq ?? 0) + 1
  /* every frame it touched, and the tail of what it said and did: a long
     attempt streams thousands of text events */
  const frames = await runs.readEventsOfTypes(runId, ['frame_touched'], { before })
  const tail = await runs.readEventsOfTypes(runId, ['step_start', 'step_end', 'text'], { before, last: NOTE_EVENTS })
  const merged = [...new Map([...states, ...frames, ...tail].map((e) => [e.seq, e])).values()].sort(
    (a, b) => a.seq - b.seq,
  )
  const note = previousAttemptNote(merged)
  return { resumes, ...(note ? { note } : {}) }
}
