import { changesOf, lastOf, type KnownChange } from '../../shared/changedThings'
import { isGoneFrom, readPage } from '../../shared/pageThings'
import type { ElementComment } from '../../shared/types'
import { lastHereWords } from './askAgent'
import type { Translate } from './i18n'
import { useStore } from './store'

/** Who changed a thing of an open comment last. The server notes it (server/changedThings.ts);
 *  nothing is said while its page is being written, nor of a thing that left it. */
export const useChange = (comment: ElementComment): KnownChange | undefined => {
  const isAway = useStore(({ canvas, streams }) =>
    comment.targets?.some(({ changed }) => changed?.by)
      ? comment.targets
          .map((target) => {
            const frame = canvas?.frames.find((f) => f.id === target.frameId)
            if (!frame || target.frameId in streams) return 'x'
            const page = frame.htmlDeferred ? undefined : readPage(frame.html)
            return isGoneFrom(target, () => page) ? 'x' : '-'
          })
          .join('')
      : '',
  )
  return comment.resolvedAt ? undefined : lastOf(changesOf(comment, (_, i) => isAway[i] !== '-'))
}

const MINUTE = 60_000

/** "5 min ago" within the hour, also past midnight; then as for whoever was here. */
export function changedWhen(at: number, now: number, t: Translate): string {
  const minutes = Math.floor(Math.max(0, now - at) / MINUTE)
  if (minutes < 1) return t('stage.changedNow')
  if (minutes < 60) return t('stage.changedMinutes', { count: minutes })
  return lastHereWords(at, now, t)
}
