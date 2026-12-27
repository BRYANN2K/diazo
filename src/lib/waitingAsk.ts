/**
 * An ask that waits for an outside agent (docs/runs.md, Outside agents): since when, what one
 * reads once nobody has come for ten minutes or its agent was disconnected, and which comments
 * can be given to Diazo. The run and the line of a comment both read it here.
 */
import { askedAt, type AgentWork } from '../../shared/agentWork'
import { isResident, whoHas } from '../../shared/asks'
import type { Review } from '../../shared/reviewInk'
import { isOutsideAsk, type Run } from '../../shared/runs'
import type { ElementComment } from '../../shared/types'
import { askedAgo } from './agentWork'
import type { Translate } from './i18n'
import type { State } from './store'

const MINUTE = 60_000

/** How long an ask waits before one reads that nobody has come. */
export const NOBODY_CAME_MS = 10 * MINUTE

/** How long, in whole words: "24 minutes". */
export function waitedWords(ms: number, t: Translate): string {
  const minutes = Math.floor(ms / MINUTE)
  const hours = Math.floor(minutes / 60)
  if (minutes < 1) return t('stage.lessThanAMinute')
  if (hours < 1) return t('stage.forMinutes', { count: minutes })
  if (hours < 24) return t('stage.forHours', { count: hours })
  return t('stage.forDays', { count: Math.floor(hours / 24) })
}

/* ---- a run ---- */

/** Since when this run waits for its agent: the ask, or the moment it went back to waiting.
 *  Undefined for any other run. */
export function waitsSince(run: Run, reviews: readonly Pick<Review, 'id' | 'sentAt'>[]): number | undefined {
  if (!isOutsideAsk(run) || run.state !== 'queued') return undefined
  return reviews.find(({ id }) => id === run.asked?.id)?.sentAt ?? run.createdAt
}

/** What one reads of a run whose agent did not come. */
export interface NobodyCame {
  is: 'quiet' | 'disconnected'
  /** "Claude Code has not looked yet" */
  title: string
  /** "Your 3 comments have waited 24 minutes." */
  detail: string
}

/** Undefined while there is nothing to say: its agent has ten minutes. */
export function nobodyCame(
  run: Run,
  { since, now, meId }: { since: number | undefined; now: number; meId: string | undefined },
  t: Translate,
): NobodyCame | undefined {
  if (since === undefined || !run.asked) return undefined
  const isGone = run.asked.disconnected === true
  if (!isGone && now - since < NOBODY_CAME_MS) return undefined
  const { agent, owner } = run
  const count = run.asked.comments.filter(({ is }) => is === 'on' || is === 'next').length
  const isMine = (!!meId && owner.userId === meId) || !owner.name.trim()
  const whose = { count, owner: owner.name.trim(), time: waitedWords(now - since, t) }
  if (isGone)
    return {
      is: 'disconnected',
      title: t('stage.wasDisconnected', { agent }),
      detail: t(isMine ? 'stage.yoursStay' : 'stage.theirsStay', whose),
    }
  return {
    is: 'quiet',
    title: t('stage.notLookedYet', { agent }),
    detail: t(isMine ? 'stage.yoursWaited' : 'stage.theirsWaited', whose),
  }
}

/** The comments of this run that still wait for its agent: those that one gives to Diazo. */
export function leftWaiting({ asked }: Run, comments: readonly ElementComment[]): string[] {
  return comments
    .filter((c) => !c.parentId && asked !== undefined && c.reviewId === asked.id && whoHas(c).is === 'waiting')
    .map((c) => c.id)
}

/** "Noé gave the comments to Diazo", for a run that ended so. */
export const givenWords = ({ asked, state }: Run, t: Translate): string | undefined =>
  state === 'stopped' && asked?.given
    ? t('stage.gaveThemTo', { name: asked.given.by, agent: asked.given.to })
    : undefined

/* ---- one comment ---- */

/** Whether this comment waits for an outside agent: it can be given to Diazo. */
export const waitsOutside = ({ is, agent }: AgentWork): boolean => is === 'waiting' && !isResident(agent)

interface Wait {
  at: number
  /** its agent had begun, then went quiet or was disconnected */
  after?: 'quiet' | 'disconnected'
}

/** Since when a comment waits, and after what. */
export function waitSaid(work: AgentWork, { runs, reviews }: Pick<State, 'runs' | 'reviews'>): Wait {
  const run = runs.find((one) => one.asked !== undefined && one.asked.id === work.request.reviewId)
  const at = askedAt(work, reviews)
  if (!run || run.state !== 'queued') return { at }
  if (run.asked?.disconnected) return { at, after: 'disconnected' }
  return run.attempt > 1 ? { at, after: 'quiet' } : { at }
}

/** The line under "Waiting for Claude Code". Empty while there is nothing to say: `isAlways`
 *  tells the time from the first minute. */
export function waitWords(
  { at, after }: Wait,
  { now, isAlways }: { now: number; isAlways: boolean },
  t: Translate,
): string {
  if (after === 'disconnected') return t('stage.itWasDisconnected')
  if (!isAlways && now - at < NOBODY_CAME_MS) return ''
  return after === 'quiet' ? t('stage.itWentQuiet', { time: waitedWords(now - at, t) }) : askedAgo(at, now, t)
}
