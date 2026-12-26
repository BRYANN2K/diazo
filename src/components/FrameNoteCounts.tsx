import { MARK_INTENTS, type MarkIntent } from '../../shared/reviewInk'
import { useT } from '../lib/i18n'
import { useNoteCounts, type NoteCounts } from '../lib/noteCounts'
import { cn } from '../lib/utils'

const LABEL = { fix: 'ink.countFix', keep: 'ink.countKeep', idea: 'ink.countIdea' } as const
const FILL: Record<MarkIntent, string> = { fix: 'bg-fix', keep: 'bg-keep', idea: 'bg-idea' }

/** What a review has on a frame, after its name: one white figure per intent on
 *  the colour of its mark (230). The words are under the pointer. */
export function FrameNoteCounts({ frameId }: { frameId: string }) {
  const counts = useNoteCounts(frameId)
  return counts ? <NoteCountList counts={counts} /> : null
}

export function NoteCountList({ counts }: { counts: NoteCounts }) {
  const t = useT()
  const items = MARK_INTENTS.flatMap((intent) => {
    const count = counts[intent]
    return count ? [{ intent, count, words: t(LABEL[intent], { count }) }] : []
  })
  const words = items.map((item) => item.words)
  return (
    <span
      data-frame-note-counts=""
      title={words.join(', ')}
      /* it never shrinks, so the name is what an ellipsis cuts. On a frame too
         narrow even for the digits, a whole one wraps out of the line rather
         than lose its edge: the 12px are the status dot and its gap */
      className="flex h-[1.45em] max-w-[calc(100%-12px)] shrink-0 overflow-hidden font-mono text-caption"
    >
      <span className="sr-only">{words.join(', ')}</span>
      <span data-note-count-digits="" aria-hidden className="flex min-w-0 flex-wrap gap-x-1">
        {items.map((item) => (
          <span
            key={item.intent}
            className={cn(
              'grid h-[1.45em] min-w-[1.45em] place-items-center rounded-tag px-1 font-medium text-on-review',
              FILL[item.intent],
            )}
          >
            {item.count}
          </span>
        ))}
      </span>
    </span>
  )
}
