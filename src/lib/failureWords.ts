import { DESKTOP_AWAY_REASON } from '../../shared/localAgent'
import { ANOTHER_WAY, TWO_OTHERS } from '../../shared/buttonWords'
import { outOfTurnsAgent } from '../../shared/outOfTurns'
import type { Translate } from './i18n'

/** What the server wrote of a failure, or for a button that one pressed, in the reader's
 *  language where it is a sentence of ours that has one. Also for the line of a thread that
 *  repeats it. */
export function failureWords(said: string, t: Translate): string {
  if (said === DESKTOP_AWAY_REASON) return t('runs.desktopAway')
  if (said === ANOTHER_WAY) return t('stage.anotherWaySaid')
  if (said === TWO_OTHERS) return t('stage.twoOthersSaid')
  const agent = outOfTurnsAgent(said)
  return agent ? t('runs.outOfTurns', { agent }) : said
}
