import { cn } from '@/lib/utils'
import { askedTitleParts, isAsked } from '../../lib/askedRun'
import { useT } from '../../lib/i18n'
import type { Reader } from '../../lib/runWords'
import type { Run } from '../../../shared/runs'

/**
 * The title of a run on one line, whole under the pointer. In the title of an ask,
 * "Claude Code on Noé’s comments", only the two names give way: our words stay whole.
 * The pieces are boxes, which a screen reader would part, so it hears the sentence.
 */
export function RunTitle({ run, title, reader }: { run: Run; title: string; reader: Reader }) {
  const t = useT()
  const parts = isAsked(run) && askedTitleParts(run, reader.meId, t)
  return (
    <span
      data-run-title=""
      title={title}
      className={cn('text-body font-medium text-ink', parts ? 'relative flex min-w-0' : 'truncate')}
    >
      {parts ? (
        <>
          <span className="sr-only">{title}</span>
          {parts.map(({ text, typed }, at) => (
            <span key={at} aria-hidden className={typed ? 'min-w-0 truncate' : 'flex-none whitespace-pre'}>
              {text}
            </span>
          ))}
        </>
      ) : (
        title
      )}
    </span>
  )
}
