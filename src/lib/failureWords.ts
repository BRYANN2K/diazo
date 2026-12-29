import { DESKTOP_AWAY_REASON } from '../../shared/localAgent'
import type { Translate } from './i18n'

/** What the server wrote of a failure, in the reader's language where it is a
 *  sentence of ours that has one. Also for the line of a thread that repeats it. */
export const failureWords = (said: string, t: Translate): string =>
  said === DESKTOP_AWAY_REASON ? t('runs.desktopAway') : said
