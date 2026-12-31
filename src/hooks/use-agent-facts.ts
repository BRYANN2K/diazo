import type { OutsideAgent } from '../../shared/outsideAgents'
import { lastHereWords } from '../lib/askAgent'
import { useClock } from '../lib/clock'
import { useT } from '../lib/i18n'
import { useMyself, whoIs } from '../lib/presence'

/** What is said of an outside agent where one can ask it: "here now" or when it was last here,
 *  empty when nobody knows, and who connected it. */
export function useAgentFacts({ isHere, lastAt, owners }: OutsideAgent): { when: string; connected?: string } {
  const t = useT()
  const me = useMyself()
  const when = useClock((now) =>
    isHere ? t('stage.askHereNow') : lastAt === undefined ? '' : lastHereWords(lastAt, now, t),
  )
  const names = owners.map((owner) => (whoIs(owner, me) === 'you' ? t('stage.askYou') : owner.name)).join(', ')
  return { when, ...(names ? { connected: t('stage.askConnectedBy', { names }) } : {}) }
}
