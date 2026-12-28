import { chatThreadId } from '../../shared/chat'
import { DEFAULT_ROLE_ID, roleName } from '../../shared/agents'
import { isWorkOver, openAsk, type Run, type RunEvent, type RunQuestionPayload } from '../../shared/runs'
import type { ChatMessage } from '../../shared/types'
import { stoppedBy } from './askRun'

/**
 * One request for a slider, from the first letter until the slider is there. What the
 * browser alone knows is a step, which it keeps. What the server knows is never kept: it
 * is read again each time from the run, so a row never says something else than Agent.
 * No React and no store: who sends it and who keeps it is sliderAsks.ts.
 */

/** What it is asked for: the frames that are picked, or a page. */
export type AskPlace =
  | { kind: 'frames'; frameIds: readonly string[] }
  /** with the frames it had when one asked */
  | { kind: 'page'; pageId: string; frameIds: readonly string[] }

export type AskStep = 'written' | 'sending' | 'refused' | 'sent'

export interface SliderAsk {
  /** also the id of its line in the conversation: sent twice, it is one request */
  id: string
  place: AskPlace
  /** what one typed. Null for "Give me some" */
  words: string | null
  step: AskStep
  /** why it could not be sent, in one line */
  error?: string | undefined
  /** when it was last touched */
  at: number
}

/** What is known around a request that was sent. */
export interface AskFacts {
  runs: readonly Run[]
  runEvents: Readonly<Record<string, readonly RunEvent[]>>
  chat: readonly ChatMessage[]
  /** The variables that have a row, null while nobody has read the frame, undefined once it is gone. */
  slidersOf: (frameId: string) => readonly string[] | null | undefined
}

/** Why no slider came. */
export type WhyNot =
  /** the words of the agent, or what went wrong. Empty: it said nothing */
  | { kind: 'said'; text: string }
  | { kind: 'stopped'; by: string | undefined }
  /** the frame has as many as it can */
  | { kind: 'full' }
  /** it wrote one that cannot be pulled */
  | { kind: 'unread' }
  /** only some of the frames have it */
  | { kind: 'partly'; have: number; of: number }

export type AskState =
  | { is: 'written' | 'sending' | 'refused' }
  | { is: 'next' | 'making'; agent: string }
  | { is: 'asks'; agent: string; runId: string; question: RunQuestionPayload }
  | { is: 'plan'; agent: string }
  | { is: 'over'; agent: string; why: WhyNot }
  /** nothing to show: it is there, or its story is not here yet, or there is no frame left to have it */
  | { is: 'here' | 'reading' | 'gone' }

/** The agent that takes these requests today: the one of the menu in Agent. */
export const SLIDER_AGENT = roleName(DEFAULT_ROLE_ID)

export const placeKey = (place: AskPlace): string =>
  place.kind === 'page' ? `p:${place.pageId}` : `f:${[...place.frameIds].sort().join(',')}`

export function askState(ask: SliderAsk, facts: AskFacts): AskState {
  if (ask.step !== 'sent') return { is: ask.step }
  const left = ask.place.frameIds.filter((id) => facts.slidersOf(id) !== undefined)
  const run = runOf(ask, facts.runs)
  /* the room tells the line first, then its run */
  if (!run) return left.length ? { is: 'making', agent: SLIDER_AGENT } : { is: 'gone' }
  const events = facts.runEvents[run.id] ?? []
  const { agent, state } = run
  const isOver = isWorkOver(state)
  if (!left.length) return { is: 'gone' }

  const cover = coverOf(left, events, facts.slidersOf)
  /* after "Give me some" there may be another one: it goes on until the work ends */
  if (cover === left.length && (ask.words !== null || isOver)) return { is: 'here' }
  /* the row of a run moves before its events do. A row that shows stays as it was for that moment; after a reload
     there is none yet, and nothing shows until they are here */
  const late: AskState = events.length ? { is: 'making', agent } : { is: 'reading' }
  if (isOver) {
    if (!isTold(run, events)) return late
    return cover === null ? { is: 'reading' } : { is: 'over', agent, why: whyNot(ask, run, events, facts, cover, left) }
  }
  if (state === 'needs_input') {
    const open = openAsk(events)
    if (!open) return late
    return open.type === 'question'
      ? { is: 'asks', agent, runId: run.id, question: open.payload }
      : { is: 'plan', agent }
  }
  return { is: isBehind(run, facts.runs) ? 'next' : 'making', agent }
}

export const runOf = (ask: Pick<SliderAsk, 'id'>, runs: readonly Run[]): Run | undefined =>
  runs.find((run) => run.chatMessageId === ask.id)

/** The page has every event of it: the last move they tell is the one of its row. */
export function isTold(run: Run, events: readonly RunEvent[]): boolean {
  const moves = events.flatMap((event) => (event.type === 'state' ? [event.payload.to] : []))
  return moves.at(-1) === run.state
}

/** One run at a time works on a canvas: another one is at it, or was there first. Two requests may be read
 *  together at the start, and the older one is drawn first. */
function isBehind(run: Run, runs: readonly Run[]): boolean {
  return runs.some(({ id, kind, state, createdAt }) => {
    if (id === run.id) return false
    if (run.state === 'queued') return state === 'running' || (state === 'queued' && createdAt < run.createdAt)
    /* an outside agent works beside, not before */
    return state === 'running' && kind === 'chat' && createdAt < run.createdAt
  })
}

/** In how many of these frames is the slider that the run added. For several, the one that most of them have.
 *  Null while one of them has not been read. */
function coverOf(frameIds: readonly string[], events: readonly RunEvent[], slidersOf: AskFacts['slidersOf']) {
  const added = new Set<string>()
  for (const event of events) {
    if (event.type !== 'sliders' || !frameIds.includes(event.payload.frameId)) continue
    for (const variable of event.payload.added) added.add(variable)
  }
  if (!added.size) return 0
  const rows = frameIds.map(slidersOf)
  if (rows.includes(null)) return null
  return Math.max(...[...added].map((variable) => rows.filter((row) => row?.includes(variable)).length))
}

function whyNot(
  ask: SliderAsk,
  run: Run,
  events: readonly RunEvent[],
  facts: AskFacts,
  cover: number,
  left: readonly string[],
): WhyNot {
  if (cover > 0) return { kind: 'partly', have: cover, of: left.length }
  if (run.state === 'stopped') return { kind: 'stopped', by: stoppedBy(events) }
  if (run.state === 'failed') return { kind: 'said', text: run.error ?? '' }
  const puts = events.flatMap((event) => (event.type === 'sliders' ? [event.payload] : []))
  const skipped = puts.filter((put) => left.includes(put.frameId) && put.skipped.length).at(-1)
  if (skipped) return { kind: skipped.isFull ? 'full' : 'unread' }
  return { kind: 'said', text: lastWords(ask.id, facts.chat) }
}

/** The last thing the agent said in the conversation of this request, as plain words. */
function lastWords(threadId: string, chat: readonly ChatMessage[]): string {
  /* newest first */
  const line = chat.find((one) => one.agent && chatThreadId(one) === threadId && one.text.trim())
  const last = line?.text
    .split('\n')
    .map((part) => part.trim())
    .filter((part) => /\p{L}/u.test(part))
    .at(-1)
  return plainWords(last ?? '')
}

/** It is shown as text: the marks of a list, of a title, of a link and of what is bold are left out. */
const plainWords = (text: string) =>
  text
    .replace(/^(?:[-*+>#]+|\d+\.)\s+/, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|`)(.+?)\1/g, '$2')
    .trim()
