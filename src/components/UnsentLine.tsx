import { useT } from '../lib/i18n'
import { keptView, useKept, whyWords, type Kept } from '../lib/keptComments'
import { useIsMobile } from '../hooks/use-mobile'
import { cn } from '../lib/utils'
import { CheckIcon } from './ui/icons'

/** "Saved on this computer", or on this phone. */
export function SavedHere() {
  const t = useT()
  return t(useIsMobile() ? 'ink.savedPhone' : 'ink.savedComputer')
}

/** Where a comment is that the server does not have: in this browser, or refused, and why. */
export function UnsentLine({ kept, className }: { kept: Kept; className?: string }) {
  const t = useT()
  const view = useKept((s) => s.list.find((row) => row.kept === kept)) ?? keptView(kept)
  if (view.failure) {
    const why = view.failure.kind === 'refused' ? ` ${whyWords(view.failure.why)}` : ''
    return <span className={cn('text-danger', className)}>{`${t('ink.notSaved')}.${why}`}</span>
  }
  if (!view.late) return null
  return (
    <span className={cn('flex items-center gap-1 text-ink-2', className)}>
      <CheckIcon size={14} className="flex-none" />
      <SavedHere />
    </span>
  )
}
