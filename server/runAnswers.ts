import type { AskContext } from '../shared/askContext.ts'
import type { RunEvent } from '../shared/runs.ts'
import { contextLines } from './askContext.ts'
import * as runs from './runs.ts'

/**
 * What a run asked the person and what they said, for the turn that carries
 * on after an answer (docs/runs.md, Questions and plans). An ask's thread
 * holds the same lines among the others, a card's run is their only place;
 * this names them, with the options the person chose from, so the agent goes
 * on from the answer and does not ask again.
 */

/** Questions, plans and answers read back for one run: its last ones. */
const EXCHANGES_READ = 24

function asked(event: RunEvent, who: string): string | undefined {
  if (event.type === 'question') {
    const { text, options, suggested } = event.payload
    const offered = options ? ` (options: ${options.map((option) => `"${option}"`).join(', ')})` : ''
    return `${who} asked: "${text}"${offered}${suggested ? `, suggesting "${suggested}"` : ''}`
  }
  if (event.type === 'plan') {
    const { summary, screens } = event.payload
    return `${who} proposed a plan: "${summary}"${screens.length ? ` (screens: ${screens.join(', ')})` : ''}`
  }
  return undefined
}

/** One run's exchanges as lines, oldest first; empty when nobody answered.
 *  `who` asked: the agent reading them, unless another one takes over. */
export function answeredLines(events: readonly RunEvent[], who = 'You'): string[] {
  if (!events.some((event) => event.type === 'answer')) return []
  return events.flatMap((event) => {
    if (event.type !== 'answer') return asked(event, who) ?? []
    const { by, text, option, questionId, context } = event.payload
    const did = option ? 'picked' : questionId ? 'answered' : 'replied'
    const about = contextLines(runs.getRun(event.runId)?.canvasId ?? '', context)
    return `${by ?? 'The person'} ${did}: "${text}"${about.length ? `, pointing at ${about.join('; ')}` : ''}`
  })
}

const exchangesOf = (runId: string) =>
  runs.readEventsOfTypes(runId, ['question', 'plan', 'answer'], { last: EXCHANGES_READ })

const listed = (lines: readonly string[]) => lines.map((line) => `  - ${line}`).join('\n')

/** What was asked and answered about a card, for the outside agent that
 *  claims it: part of the request it reads. */
export async function answersBrief(runId: string): Promise<string> {
  const lines = answeredLines(await exchangesOf(runId), 'Diazo')
  return lines.length ? `Already asked and answered about this card:\n${listed(lines)}` : ''
}

/** The section of the first message about the answers these asks got. */
export async function answersNote(items: readonly { label: string; runId: string }[]): Promise<string> {
  const notes: string[] = []
  for (const { label, runId } of items) {
    const lines = answeredLines(await exchangesOf(runId))
    if (lines.length) notes.push(`- ${label}:\n${listed(lines)}`)
  }
  if (!notes.length) return ''
  return (
    'Answers you were waiting for. Carry on from the last one: it settles what you asked, so do not ask it ' +
    `again, and a reply to a plan asks you for a changed plan:\n${notes.join('\n')}`
  )
}

/** What the person pointed at in the answers these runs got. */
export async function answerContexts(runIds: readonly string[]): Promise<AskContext[]> {
  const exchanges = await Promise.all(runIds.map(exchangesOf))
  return exchanges.flat().flatMap((event) => (event.type === 'answer' && event.payload.context) || [])
}
