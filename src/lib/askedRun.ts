/**
 * The run that an ask on comments is (docs/runs.md, Outside agents), in the words of whoever
 * reads: whose comments they are, the one its agent is on, and what is left of it once a person
 * stopped it. The card above the bar, the runs, the list of comments and a thread share them.
 */
import { canBeAsked, whoHas } from '../../shared/asks'
import { isWorkOver, type AskedComment, type Run } from '../../shared/runs'
import type { ElementComment } from '../../shared/types'
import type { Translate } from './i18n'

/** An agent's run that is an ask. */
export type AskedRun = Run & Required<Pick<Run, 'asked'>>

export const isAsked = (run: Run): run is AskedRun => run.asked !== undefined

/** A piece of a title: a name that somebody typed, or words of ours. */
export type TitlePart = { text: string; typed: boolean }

/* they hold the places of the names while the sentence is made */
const AGENT = '\uE000'
const OWNER = '\uE001'

/** "Claude Code on your comments", or on somebody's, in pieces: a line with little room cuts
 *  the names and none of our words. */
export function askedTitleParts(
  { agent, owner, asked }: AskedRun,
  meId: string | undefined,
  t: Translate,
): TitlePart[] {
  const count = Math.max(asked.comments.length, 1)
  const name = owner.name.trim()
  const sentence = () => {
    if (meId && owner.userId === meId) return t('runs.onYours', { agent: AGENT, count })
    return name ? t('runs.onTheirs', { agent: AGENT, owner: OWNER, count }) : t('runs.onSome', { agent: AGENT, count })
  }
  return sentence()
    .split(/([\uE000\uE001])/)
    .filter(Boolean)
    .map((text) => {
      if (text === AGENT) return { text: agent, typed: true }
      return text === OWNER ? { text: name, typed: true } : { text, typed: false }
    })
}

/** The same in one line of text. */
export const askedTitle = (run: AskedRun, meId: string | undefined, t: Translate): string =>
  askedTitleParts(run, meId, t)
    .map(({ text }) => text)
    .join('')

/** The comment that its agent is on, or that it takes next. */
export const commentOn = ({ asked }: AskedRun): AskedComment | undefined =>
  asked.comments.find(({ is }) => is === 'on') ?? asked.comments.find(({ is }) => is === 'next')

/** "2 of 3": how far it is. Nothing for a single comment. */
export const askedStep = ({ state, progress }: AskedRun, t: Translate): string | undefined =>
  state === 'running' && progress && progress.total > 1 ? t('runs.step', { ...progress }) : undefined

/** The newest run that had this comment to do. */
function runOf(comment: ElementComment, runs: readonly Run[]): AskedRun | undefined {
  return runs
    .filter(isAsked)
    .filter(({ asked }) => asked.comments.some(({ id }) => id === comment.id))
    .reduce<AskedRun | undefined>(
      (newest, run) => (newest && newest.createdAt >= run.createdAt ? newest : run),
      undefined,
    )
}

/** What one can do about the work on a comment: stop it, or ask for it again. */
export type AskedWork = { is: 'open' | 'stopped'; run: AskedRun }

/** The run that has this comment to do now, or the one a person stopped before it was done, as
 *  long as nobody was asked for it since. */
export function askedWork(comment: ElementComment, runs: readonly Run[]): AskedWork | undefined {
  if (comment.parentId || comment.resolvedAt) return undefined
  const run = runOf(comment, runs)
  if (!run) return undefined
  if (!isWorkOver(run.state))
    return comment.reviewId === run.asked.id && !comment.failedAt ? { is: 'open', run } : undefined
  return run.asked.stopped && whoHas(comment).is === 'free' ? { is: 'stopped', run } : undefined
}

const MINUTE = 60_000

/** "after 2 min.": from the moment its agent took it. */
function afterWords({ startedAt, endedAt = startedAt }: Run, t: Translate): string {
  if (startedAt === undefined || endedAt === undefined) return t('runs.stoppedBefore')
  const minutes = Math.floor((endedAt - startedAt) / MINUTE)
  if (minutes < 1) return t('runs.stoppedAtOnce')
  return minutes < 60
    ? t('runs.stoppedMinutes', { count: minutes })
    : t('runs.stoppedHours', { count: Math.floor(minutes / 60) })
}

/** "Claude Code stopped", then "By Noé, after 2 min. Nothing changed." */
export function stoppedWords(run: AskedRun, t: Translate): { title: string; detail: string } {
  const { by = '', changed = true } = run.asked.stopped ?? {}
  const detail = t('runs.stoppedByAfter', { name: by, after: afterWords(run, t) })
  return {
    title: t('runs.agentStopped', { agent: run.agent }),
    detail: changed ? detail : `${detail} ${t('runs.nothingChanged')}`,
  }
}

/** What a stopped run left to do, and that nobody has now: what one asks for again. */
export function leftToAsk({ asked, state }: AskedRun, comments: readonly ElementComment[]): string[] {
  if (state !== 'stopped') return []
  const left = new Set(asked.comments.filter(({ is }) => is !== 'done').map(({ id }) => id))
  return comments.filter((c) => left.has(c.id) && canBeAsked(whoHas(c).is)).map((c) => c.id)
}
