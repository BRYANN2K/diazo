import { MARK_INTENTS, type MarkIntent } from '../../shared/reviewInk'
import { titlePart } from '../hooks/use-title-fit'
import { useT, type Translate } from '../lib/i18n'
import type { NoteCounts } from '../lib/noteCounts'
import { TITLE_LEVEL, type TitleLevel } from '../lib/titleFit'
import { cn } from '../lib/utils'

const LABEL = { fix: 'ink.countFix', keep: 'ink.countKeep', idea: 'ink.countIdea' } as const
const FILL: Record<MarkIntent, string> = { fix: 'bg-fix', keep: 'bg-keep', idea: 'bg-idea' }
/* on a small frame what to keep gives way first, then the ideas; what to fix stays */
const LEAVES: Partial<Record<MarkIntent, TitleLevel>> = { keep: TITLE_LEVEL.noKeep, idea: TITLE_LEVEL.noIdea }

/** "2 to fix, 1 to keep, 1 idea" */
export function noteCountWords(t: Translate, counts: NoteCounts): string {
  return MARK_INTENTS.flatMap((intent) => {
    const count = counts[intent]
    return count ? [t(LABEL[intent], { count })] : []
  }).join(', ')
}

/** What a review has on a frame, on its title line: one white figure per intent
 *  on the colour of its mark (230). The words, all of them, are under the pointer. */
export function NoteCountList({ counts, level = TITLE_LEVEL.words }: { counts: NoteCounts; level?: TitleLevel }) {
  const t = useT()
  const words = noteCountWords(t, counts)
  const shown = MARK_INTENTS.filter((intent) => counts[intent] && level < (LEAVES[intent] ?? Infinity))
  if (shown.length === 0) return null
  return (
    <span data-frame-note-counts="" title={words} className="flex flex-none gap-x-1.5 text-caption">
      <span className="sr-only">{words}</span>
      {shown.map((intent) => (
        <span
          key={intent}
          data-note-count={intent}
          aria-hidden
          className={cn(
            'grid h-4.5 min-w-4.5 place-items-center rounded-tag px-1 font-medium text-on-review',
            FILL[intent],
          )}
          {...titlePart({ leaves: LEAVES[intent] })}
        >
          {counts[intent]}
        </span>
      ))}
    </span>
  )
}
