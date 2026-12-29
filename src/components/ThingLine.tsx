import { useT } from '../lib/i18n'
import type { About } from '../lib/aboutComment'

/** The thing a comment is about, then what the ink says of it, on one line: the name is
 *  cut first. With nothing to say of it, its frame comes when there is room for it, and
 *  what does not fit wraps out of sight. */
export function ThingLine({ name, says, frame }: About) {
  const t = useT()
  if (says)
    return (
      <div data-thing-line="" className="flex h-[18px] min-w-0 flex-1 gap-x-1.5 overflow-hidden text-body">
        <span className="min-w-[4ch] shrink-[9999] truncate font-medium text-ink">{name}</span>
        <span className="min-w-0 truncate text-ink-2">{says}</span>
      </div>
    )
  return (
    <div data-thing-line="" className="flex h-[18px] min-w-0 flex-1 flex-wrap gap-x-1 overflow-hidden text-body">
      <span className="max-w-full truncate font-medium text-ink">{name ?? t('ink.drawing')}</span>
      {frame && <span className="whitespace-nowrap text-ink-2">{t('ink.inFrame', { name: frame })}</span>}
    </div>
  )
}
