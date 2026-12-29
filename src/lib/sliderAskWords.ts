import { MAX_SLIDERS } from '../../shared/sliders'
import type { AskState, SliderAsk, WhyNot } from './askForSlider'
import { failureWords } from './failureWords'
import { t as translate, type Translate } from './i18n'

/* What a request for a slider says of itself, in its row and to a screen reader. */

/** Why no slider came, in words for a person. */
export function whyInWords(t: Translate, why: WhyNot, agent: string): string {
  switch (why.kind) {
    case 'said':
      return failureWords(why.text, t) || t('tune.askSilent', { name: agent })
    case 'stopped':
      return why.by ? t('tune.askStoppedBy', { name: why.by }) : t('tune.askStopped')
    case 'full':
      return t('tune.askFull', { count: MAX_SLIDERS })
    case 'unread':
      return t('tune.askUnread', { name: agent })
    case 'partly':
      return t('tune.askPartly', { have: why.have, of: why.of })
  }
}

/** The state of one that waits: whose turn it is. */
export function waitInWords(
  t: Translate,
  { words }: SliderAsk,
  { is, agent }: Extract<AskState, { is: 'next' | 'making' }>,
) {
  if (words === null) return t(is === 'next' ? 'tune.makesThemNext' : 'tune.makesThem', { name: agent })
  return t(is === 'next' ? 'tune.makesNext' : 'tune.makes', { name: agent })
}

export const noSlider = (t: Translate, words: string | null) =>
  words === null ? t('tune.noneYet') : t('tune.noSliderFor', { words })

/** What is said as a request moves, or null for what is only its turn that comes. */
export function saidOf(ask: SliderAsk, state: AskState, before: string | undefined): string | null {
  const t = translate
  const { words } = ask
  const isWaiting = (is: string | undefined) => is === 'next' || is === 'making'
  switch (state.is) {
    case 'next':
    case 'making':
      if (isWaiting(before)) return null
      return [...(words === null ? [] : [words]), waitInWords(t, ask, state)].join('. ')
    case 'asks':
      return `${noSlider(t, words)}. ${state.question.text}`
    case 'plan':
      return [...(words === null ? [] : [words]), t('tune.planWaits')].join('. ')
    case 'over':
      return `${noSlider(t, words)}. ${whyInWords(t, state.why, state.agent)}`
    case 'here':
      return words === null ? t('tune.someCame') : t('tune.oneCame', { words })
    default:
      return null
  }
}
