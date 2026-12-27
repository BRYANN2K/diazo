import { askedTitleParts, isAsked } from '../../lib/askedRun'
import { useT } from '../../lib/i18n'
import type { Reader } from '../../lib/runWords'
import type { Run } from '../../../shared/runs'

/**
 * The title of a run on one line, inside a box that truncates. In the title of an ask,
 * "Claude Code on Noé’s comments", only the two names give way: our words stay whole.
 * The pieces are boxes, which a screen reader would part, so it hears the sentence.
 */
export function RunTitle({ run, title, reader }: { run: Run; title: string; reader: Reader }) {
  const t = useT()
  if (!isAsked(run)) return title
  return (
    <>
      <span className="sr-only">{title}</span>
      <span aria-hidden className="flex min-w-0">
        {askedTitleParts(run, reader.meId, t).map(({ text, typed }, at) => (
          <span key={at} className={typed ? 'min-w-0 truncate' : 'flex-none whitespace-pre'}>
            {text}
          </span>
        ))}
      </span>
    </>
  )
}
