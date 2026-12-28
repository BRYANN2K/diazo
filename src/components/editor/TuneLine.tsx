import type { SlidersToPull } from '../../hooks/use-sliders-to-pull'
import { useT } from '../../lib/i18n'
import { MOD_KEY } from '../../lib/keys'
import { LINE } from './ToolLine'

/** What the line says: of the slider in the hand, or of those one could pull. */
export type TuneWords = { name: string } | SlidersToPull

function useWords(words: TuneWords): { what: string; how: string } {
  const t = useT()
  if ('name' in words) return { what: words.name, how: t('tune.letGo', { mod: MOD_KEY }) }
  const { count, hasGrips } = words
  return { what: t('tune.count', { count }), how: t(hasGrips ? 'tune.pullThing' : 'tune.pullRow', { count }) }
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
