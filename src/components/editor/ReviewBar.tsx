import { useState } from 'react'
import { canEditOpenCanvas, useStore } from '../../lib/store'
import { api, ApiError } from '../../lib/api'
import { authClient } from '../../lib/auth'
import { useT } from '../../lib/i18n'
import { canvasPages } from '../../../shared/pages'
import { COLOR_OF_INTENT, MARK_INTENTS, isMark, type MarkComment, type MarkIntent } from '../../../shared/reviewInk'
import { cn } from '@/lib/utils'
import { Button } from '../ui/button'
import { Pressable } from '../ui/pressable'
import { Toolbar, ToolbarButton } from '../ui/toolbar'
import { Tooltip } from '../ui/tooltip'
import { Kbd } from '../ui/kbd'
import { EraserIcon, XIcon } from '../ui/icons'

/* Review Ink in the bar (approved mockup 07): while the Mark tool is on, the
   bar is the review's own: Fix, Keep and Idea (the ink colours, 1 2 3) with
   how many marks of each the draft holds, the eraser that takes back the
   last one, Send review and the way out. A line above it says how it works.
   With another tool, a draft left on the page shows as a chip over the bar. */

const INTENT_LABEL = { fix: 'ink.intentFix', keep: 'ink.intentKeep', idea: 'ink.intentIdea' } as const
const INTENT_DOT: Record<MarkIntent, string> = { fix: 'bg-fix', keep: 'bg-keep', idea: 'bg-idea' }
const INTENT_RING: Record<MarkIntent, string> = {
  fix: 'aria-checked:bg-fix-wash aria-checked:shadow-[inset_0_0_0_1.5px_var(--fix)]',
  keep: 'aria-checked:bg-keep-wash aria-checked:shadow-[inset_0_0_0_1.5px_var(--keep)]',
  idea: 'aria-checked:bg-idea-wash aria-checked:shadow-[inset_0_0_0_1.5px_var(--idea)]',
}

/** The author's draft on the open page and its marks, oldest first. */
export function useReviewDraft() {
  const pageId = useStore((s) => (s.canvas ? (s.activePageId ?? canvasPages(s.canvas)[0]!.id) : null))
  const reviews = useStore((s) => s.reviews)
  const comments = useStore((s) => s.comments)
  const { data: session } = authClient.useSession()
  const userId = session?.user.id
  const draft = reviews.find(
    (r) => r.status === 'draft' && r.pageId === pageId && !!userId && r.authorUserId === userId,
  )
  const marks = draft
    ? comments.filter((c): c is MarkComment => isMark(c) && c.reviewId === draft.id).sort((a, b) => a.at - b.at)
    : []
  return { draft, marks }
}

export function ReviewBar({ className }: { className?: string }) {
  const t = useT()
  const color = useStore((s) => s.markColor)
  const canSend = useStore(canEditOpenCanvas)
  const { draft, marks } = useReviewDraft()
  const [state, setState] = useState<'idle' | 'sending' | 'failed'>('idle')
  const count = (intent: MarkIntent) => marks.filter((m) => m.intent === intent).length
  const last = marks[marks.length - 1]

  function send() {
    if (!draft) return
    setState('sending')
    api
      .sendReview(draft.canvasId, draft.id)
      .then((review) => {
        useStore.getState().upsertReview(review)
        setState('idle')
        useStore.getState().pushNotice(t('ink.sent'))
        useStore.getState().setTool('select')
      })
      .catch((err: unknown) => {
        if (!(err instanceof ApiError)) console.error(err)
        setState('failed')
      })
  }

  return (
    <div data-review-panel="" data-ink-ui="" className="relative flex flex-col items-center">
      <ReviewHint failed={state === 'failed'} needsEdit={!canSend} />
      <Toolbar
        aria-label={t('editor.reviewBar')}
        className={cn(
          'glass pointer-events-auto h-[60px] max-w-[calc(100vw-16px)] gap-1 overflow-x-auto rounded-pill p-2 [scrollbar-width:none]',
          className,
        )}
      >
        <div role="radiogroup" aria-label={t('ink.colorsLabel')} className="flex flex-none items-center gap-1">
          {MARK_INTENTS.map((intent, i) => {
            const checked = color === COLOR_OF_INTENT[intent]
            return (
              <Tooltip key={intent} label={<span className="font-mono">{i + 1}</span>} side="top">
                <Pressable
                  role="radio"
                  aria-checked={checked}
                  layout="inline"
                  focus="ring"
                  data-intent={intent}
                  onClick={() => useStore.getState().setMarkColor(COLOR_OF_INTENT[intent])}
                  className={cn(
                    'press h-11 flex-none gap-2.5 rounded-pill pr-4 pl-4 text-heading font-medium text-ink-2 transition-colors duration-fast hover:text-ink aria-checked:text-ink',
                    INTENT_RING[intent],
                  )}
                >
                  <span aria-hidden className={cn('size-2.5 rounded-pill', INTENT_DOT[intent])} />
                  {t(INTENT_LABEL[intent])}
                  <span className="font-mono text-caption text-ink-3">{count(intent)}</span>
                </Pressable>
              </Tooltip>
            )
          })}
        </div>
        <span aria-hidden className="mx-1.5 h-[22px] w-px flex-none bg-line" />
        <Tooltip label={t('editor.reviewErase')} side="top">
          <span className="inline-flex">
            <ToolbarButton
              aria-label={t('editor.reviewErase')}
              disabled={!last}
              className="size-11 min-h-11 min-w-11 rounded-pill text-ink-2 hover:bg-well hover:text-ink disabled:opacity-45 sm:size-11 [&_svg]:size-5"
              onClick={() => {
                if (last) api.deleteMark(last.id).catch(() => setState('failed'))
              }}
            >
              <EraserIcon />
            </ToolbarButton>
          </span>
        </Tooltip>
        <span aria-hidden className="mx-1.5 h-[22px] w-px flex-none bg-line" />
        <Button
          variant="bare"
          data-send-review=""
          disabled={!draft || !canSend || marks.length === 0 || state === 'sending'}
          className="press h-11 flex-none gap-2.5 rounded-pill bg-action pr-4 pl-5 text-heading font-medium text-on-action hover:bg-action hover:text-on-action"
          onClick={send}
        >
          {state === 'sending' ? t('ink.sending') : t('ink.sendReview')}
          <span className="font-mono text-caption">{marks.length}</span>
        </Button>
        <Tooltip label={<span className="flex items-center gap-2">{t('editor.reviewClose')}</span>} side="top">
          <span className="inline-flex">
            <ToolbarButton
              aria-label={t('editor.reviewClose')}
              className="size-11 min-h-11 min-w-11 rounded-pill text-ink-2 hover:bg-well hover:text-ink sm:size-11 [&_svg]:size-5"
              onClick={() => useStore.getState().setTool('select')}
            >
              <XIcon />
            </ToolbarButton>
          </span>
        </Tooltip>
      </Toolbar>
    </div>
  )
}

/** The line over the review bar: what to do, the colour keys and the way out. */
function ReviewHint({ failed, needsEdit }: { failed: boolean; needsEdit: boolean }) {
  const t = useT()
  return (
    <p
      data-review-hint=""
      className="glass pointer-events-auto absolute bottom-full mb-3 flex h-9 w-max max-w-[calc(100vw-16px)] items-center gap-2 rounded-pill px-3.5 text-body text-ink-2 max-sm:hidden"
    >
      <span aria-hidden className="size-2 flex-none rounded-pill bg-fix" />
      {failed ? (
        <span className="text-danger">{t('ink.sendFailed')}</span>
      ) : needsEdit ? (
        <span>{t('ink.sendNeedsEdit')}</span>
      ) : (
        <>
          <span>{t('editor.reviewHint')}</span>
          <Kbd>1</Kbd>
          <Kbd>2</Kbd>
          <Kbd>3</Kbd>
          <span>{t('editor.reviewColour')}</span>
          <Kbd>Esc</Kbd>
          <span>{t('editor.reviewExit')}</span>
        </>
      )}
    </p>
  )
}

/** A draft left on the page while another tool is on: one chip that brings
 *  the Mark tool back. */
export function ReviewDraftChip() {
  const t = useT()
  const tool = useStore((s) => s.tool)
  const { marks } = useReviewDraft()
  if (tool === 'mark' || !marks.length) return null
  return (
    <Pressable
      layout="inline"
      focus="ring"
      data-review-chip=""
      onClick={() => useStore.getState().setTool('mark')}
      className="glass press pointer-events-auto h-8 gap-2 whitespace-nowrap rounded-pill px-3.5 text-label font-medium text-ink"
    >
      <span aria-hidden className="size-2 rounded-pill bg-fix" />
      {t('ink.draftChip', { count: marks.length })}
    </Pressable>
  )
}
