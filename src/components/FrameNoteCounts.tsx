import { MARK_INTENTS } from '../../shared/reviewInk'
import { titlePart } from '../hooks/use-title-fit'
import { useT, type Translate } from '../lib/i18n'
import type { NoteCounts, NoteKind } from '../lib/noteCounts'
import { TITLE_LEVEL, type TitleLevel } from '../lib/titleFit'
import { cn } from '../lib/utils'

const KINDS: readonly NoteKind[] = ['drawing', ...MARK_INTENTS]
const LABEL = {
  drawing: 'ink.countDrawing',
  fix: 'ink.countFix',
  keep: 'ink.countKeep',
  idea: 'ink.countIdea',
} as const
const FILL: Record<NoteKind, string> = {
  drawing: 'bg-tag text-on-tag',
  fix: 'bg-fix text-on-review',
  keep: 'bg-keep text-on-review',
  idea: 'bg-idea text-on-review',
}
/* on a small frame what to keep gives way first, then the ideas; the drawings and what to fix stay */
const LEAVES: Partial<Record<NoteKind, TitleLevel>> = { keep: TITLE_LEVEL.noKeep, idea: TITLE_LEVEL.noIdea }

/** "3 drawings, 2 to fix, 1 to keep, 1 idea" */
export function noteCountWords(t: Translate, counts: NoteCounts): string {
  return KINDS.flatMap((kind) => {
    const count = counts[kind]
    return count ? [t(LABEL[kind], { count })] : []
  }).join(', ')
}

/** What is drawn on a frame, on its title line: a white figure on black for the
 *  drawings, and one per intent on the colour of its mark for a review (230). The words, all of them, are under the pointer. */
export function NoteCountList({ counts, level = TITLE_LEVEL.words }: { counts: NoteCounts; level?: TitleLevel }) {
  const t = useT()
  const words = noteCountWords(t, counts)
  const shown = KINDS.filter((kind) => counts[kind] && level < (LEAVES[kind] ?? Infinity))
  if (shown.length === 0) return null
  return (
    <span data-frame-note-counts="" title={words} className="flex flex-none gap-x-1.5 text-caption">
      <span className="sr-only">{words}</span>
      {shown.map((kind) => (
        <span
          key={kind}
          data-note-count={kind}
          aria-hidden
          className={cn('grid h-4.5 min-w-4.5 place-items-center rounded-tag px-1 font-medium', FILL[kind])}
          {...titlePart({ leaves: LEAVES[kind] })}
        >
          {counts[kind]}
        </span>
      ))}
    </span>
  )
}
