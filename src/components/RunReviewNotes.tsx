import { useT } from '../lib/i18n'
import type { RunReview } from '@/hooks/use-run-review'
import { ConfirmDialog } from './ui/alert-dialog'
import { Button } from './ui/button'

/** What can go wrong around a run's review, wherever its frames are shown:
 *  they could not be read, or one was edited since and a revert would throw
 *  those edits away too. */
export function RunReviewNotes({ review }: { review: RunReview }) {
  const t = useT()
  const { conflict } = review
  return (
    <>
      {review.failed && (
        <p className="m-0 flex items-center gap-2 pl-1 text-meta text-ink-2">
          {t('panels.runFramesFailed')}
          <Button variant="bare" size="inline" className="text-meta text-ink" onClick={review.retry}>
            {t('panels.chatRetry')}
          </Button>
        </p>
      )}
      <ConfirmDialog
        open={conflict !== null}
        onOpenChange={(open) => !open && review.dropConflict()}
        title={t('panels.runConflictTitle')}
        description={t('panels.runConflictDescription', { names: (conflict?.names ?? []).join(', ') })}
        confirmLabel={t('panels.runConflictConfirm')}
        destructive
        onConfirm={() => {
          review.dropConflict()
          conflict?.force()
        }}
      />
    </>
  )
}
