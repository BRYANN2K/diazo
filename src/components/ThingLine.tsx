import { useT } from '../lib/i18n'

/** The thing a comment is about, then its frame when there is room for it: what
 *  does not fit wraps out of sight. */
export function ThingLine({ name, frame }: { name?: string; frame?: string }) {
  const t = useT()
  return (
    <div data-thing-line="" className="flex h-[18px] min-w-0 flex-1 flex-wrap gap-x-1 overflow-hidden text-body">
      <span className="max-w-full truncate font-medium text-ink">{name ?? t('ink.drawing')}</span>
      {frame && <span className="whitespace-nowrap text-ink-2">{t('ink.inFrame', { name: frame })}</span>}
    </div>
  )
}
