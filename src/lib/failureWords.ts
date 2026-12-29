import { DESKTOP_AWAY_REASON } from '../../shared/localAgent'
import { outOfTurnsAgent } from '../../shared/outOfTurns'
import type { Translate } from './i18n'

/** What the server wrote of a failure, in the reader's language where it is a
 *  sentence of ours that has one. Also for the line of a thread that repeats it. */
export function failureWords(said: string, t: Translate): string {
  if (said === DESKTOP_AWAY_REASON) return t('runs.desktopAway')
  const agent = outOfTurnsAgent(said)
  return agent ? t('runs.outOfTurns', { agent }) : said
}
