import type { SlidersToPull } from '../../hooks/use-sliders-to-pull'
import { useT, type Translate } from '../../lib/i18n'
import { MOD_KEY } from '../../lib/keys'
import type { HeldSlider } from '../../lib/sliderHand'
import { Tag } from '../ui/tag'
import { LINE } from './ToolLine'

/** What the line says: of the slider in the hand, or of those one could pull. */
export type TuneWords = Pick<HeldSlider, 'name' | 'among'> | SlidersToPull

function useWords(words: TuneWords): { what: string; how: string } {
  const t = useT()
  if ('name' in words) return { what: words.name, how: howItGoes(t, words.among) }
  const { count, hasGrips } = words
  return { what: t('tune.count', { count }), how: t(hasGrips ? 'tune.pullThing' : 'tune.pullRow', { count }) }
}

/** What a pull does: to one frame, or to all that share the slider. */
function howItGoes(t: Translate, among: HeldSlider['among']): string {
  if (!among) return t('tune.letGo', { mod: MOD_KEY })
  const { count, approved } = among
  return [t('tune.framesFollow', { count }), ...(approved ? [t('tune.approvedToo', { count: approved })] : [])].join(
    ' ',
  )
}

/** The sliders of a frame, in the place and the look of a tool's line. */
export function TuneLine({ words }: { words: TuneWords }) {
  const { what, how } = useWords(words)
  return (
    <div data-tune-says={'name' in words ? 'pull' : 'sliders'} className={LINE}>
      {/* TuneLineSaid is what a screen reader hears */}
      <span aria-hidden data-tune-what="" className="max-w-1/2 flex-none truncate font-medium text-ink">
        {what}
      </span>
      <span aria-hidden data-tune-how="" className="min-w-0 truncate text-ink-2">
        {how}
      </span>
    </div>
  )
}

/** What one types in the field that asks for a slider, and what comes of it. The field says the same to a screen
 *  reader. */
export function AskSliderLine({ words, agent }: { words: string; agent: string }) {
  const t = useT()
  return (
    <div data-tune-says="ask" className={LINE}>
      {words.trim() && (
        <span aria-hidden data-tune-what="" className="max-w-1/2 min-w-8 truncate font-medium text-ink">
          {words}
        </span>
      )}
      <Tag aria-hidden tone="you" className="flex-none">
        Enter
      </Tag>
      <span aria-hidden data-tune-how="" className="min-w-0 truncate text-ink-2">
        {t('tune.askHow', { name: agent })}
      </span>
    </div>
  )
}

/** The same words for a screen reader, in a region that is always there. They have no value in them, so
 *  they are said once. */
export function TuneLineSaid({ words }: { words: TuneWords | null }) {
  return (
    <p role="status" data-tune-said="" className="sr-only">
      {words && <Said words={words} />}
    </p>
  )
}

function Said({ words }: { words: TuneWords }) {
  const { what, how } = useWords(words)
  return `${what}. ${how}`
}
