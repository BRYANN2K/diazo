import { useRef, useState } from 'react'
import { canEditOpenCanvas, useStore } from '../lib/store'
import { api, ApiError } from '../lib/api'
import { authClient } from '../lib/auth'
import { useT } from '../lib/i18n'
import { canvasPages } from '../../shared/pages'
import {
  INK_HEX,
  MARK_COLORS,
  isMark,
  isMarkIntent,
  markNumbers,
  targetLabel,
  type MarkColor,
  type MarkComment,
  type MarkIntent,
} from '../../shared/reviewInk'
import { Button } from './ui/button'
import { IconButton } from './ui/icon-button'
import { Input } from './ui/input'
import { Pressable } from './ui/pressable'
import { Segmented, SegmentedItem } from './ui/segmented'
import { LinkIcon, TrashIcon } from './ui/icons'
import { useMentionPicker } from './MentionPicker'
import { copyCommentLink } from '../lib/commentLink'
import { cn } from '@/lib/utils'

/**
 * The Review island beside the tool rail: while the Mark tool is on, the ink
 * colours and the read-back list of the draft (number, intent, what the ink
 * is over, note), each mark editable or deletable, and Send review. With
 * another tool, a draft left on the page shows as a chip that brings the
 * Mark tool back.
 */

const COLOR_LABEL = { red: 'ink.colorRed', green: 'ink.colorGreen', blue: 'ink.colorBlue' } as const
const INTENT_LABEL = { fix: 'ink.intentFix', keep: 'ink.intentKeep', idea: 'ink.intentIdea' } as const
const INTENTS: MarkIntent[] = ['fix', 'keep', 'idea']

/** The author's draft on the open page and its marks, in order. */
function useDraft() {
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
  return { draft, marks, numbers: markNumbers(comments) }
}

export function ReviewPanel() {
  const t = useT()
  const tool = useStore((s) => s.tool)
  const { draft, marks, numbers } = useDraft()
  if (tool !== 'mark') {
    if (!marks.length) return null
    return (
      <Pressable
        layout="inline"
        focus="ring"
        data-review-chip=""
        onClick={() => useStore.getState().setTool('mark')}
        className="absolute bottom-full left-1/2 mb-2 -translate-x-1/2 gap-1.5 whitespace-nowrap rounded-pill bg-surface px-3 py-1.5 text-label font-medium text-ink shadow-pop md:top-0 md:bottom-auto md:left-full md:mb-0 md:ml-2.5 md:translate-x-0"
      >
        <span aria-hidden className="size-2 rounded-pill" style={{ backgroundColor: INK_HEX.red }} />
        {t('ink.draftChip', { count: marks.length })}
      </Pressable>
    )
  }
  return (
    <section
      data-review-panel=""
      data-ink-ui=""
      aria-label={t('ink.reviewTitle')}
      className="absolute bottom-full left-1/2 mb-2 flex max-h-[min(70vh,560px)] w-[min(320px,90vw)] -translate-x-1/2 flex-col gap-2.5 overflow-hidden rounded-panel bg-surface p-3 shadow-pop md:top-0 md:bottom-auto md:left-full md:mb-0 md:ml-2.5 md:translate-x-0"
    >
      <header className="flex items-baseline justify-between gap-2">
        <h2 className="m-0 text-body font-semibold text-ink">{t('ink.reviewTitle')}</h2>
        <span className="text-caption text-ink-3">{t('ink.reviewCount', { count: marks.length })}</span>
      </header>
      <InkColors />
      <p className="m-0 text-caption text-ink-2">{t('ink.hint')}</p>
      <ol className="m-0 flex min-h-0 list-none flex-col gap-1.5 overflow-y-auto p-0">
        {marks.length === 0 && <li className="text-caption text-ink-3">{t('ink.reviewEmpty')}</li>}
        {marks.map((m) => (
          <MarkRow key={m.id} mark={m} n={numbers.get(m.id) ?? 0} />
        ))}
      </ol>
      {draft && <SendReview canvasId={draft.canvasId} reviewId={draft.id} count={marks.length} />}
    </section>
  )
}

function InkColors() {
  const t = useT()
  const color = useStore((s) => s.markColor)
  return (
    <div role="radiogroup" aria-label={t('ink.colorsLabel')} className="flex gap-1.5">
      {MARK_COLORS.map((c: MarkColor, i) => (
        <Pressable
          key={c}
          role="radio"
          aria-checked={color === c}
          layout="inline"
          focus="ring"
          onClick={() => useStore.getState().setMarkColor(c)}
          className={cn(
            'flex-1 gap-1.5 rounded-row px-2 py-1.5 text-label text-ink-2 transition-colors duration-fast hover:bg-well',
            color === c && 'bg-well font-medium text-ink shadow-ring',
          )}
        >
          <span aria-hidden className="size-3 shrink-0 rounded-pill" style={{ backgroundColor: INK_HEX[c] }} />
          <span className="truncate">{t(COLOR_LABEL[c])}</span>
          <kbd className="ml-auto font-mono text-micro text-ink-3">{i + 1}</kbd>
        </Pressable>
      ))}
    </div>
  )
}

/** What a mark's ink is over, in a few words. */
function useTargetText(mark: MarkComment): string {
  const t = useT()
  const frames = useStore((s) => s.canvas?.frames)
  const first = mark.targets?.[0]
  if (first) return first.kind === 'image-region' ? t('ink.imageRegion') : targetLabel(first)
  const frame = mark.ink.frameId ? frames?.find((f) => f.id === mark.ink.frameId) : undefined
  return frame ? t('ink.frameRegion', { frame: frame.name }) : t('ink.noTarget')
}

function MarkRow({ mark, n }: { mark: MarkComment; n: number }) {
  const t = useT()
  const target = useTargetText(mark)
  const frames = useStore((s) => s.canvas?.frames)
  const ref = mark.refs?.[0]
  const refFrame = ref ? frames?.find((f) => f.id === ref.frameId) : undefined
  const [note, setNote] = useState(mark.text)
  const [seen, setSeen] = useState(mark.text)
  if (mark.text !== seen) {
    setSeen(mark.text)
    setNote(mark.text)
  }
  const [failed, setFailed] = useState(false)
  const fieldRef = useRef<HTMLInputElement>(null)
  /* people a note @mentions are told when the review is sent */
  const mentions = useMentionPicker({ value: note, onChange: setNote, fieldRef })

  function patch(change: { note?: string; intent?: MarkIntent }) {
    setFailed(false)
    api
      .updateMark(mark.id, change)
      .then((next) => useStore.getState().upsertComment(next))
      .catch(() => setFailed(true))
  }

  return (
    <li data-mark-row={n} className="flex flex-col gap-1.5 rounded-row bg-well p-2">
      <div className="flex min-w-0 items-center gap-2">
        <span
          className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-pill px-1.5 text-caption font-semibold text-white"
          style={{ backgroundColor: INK_HEX[mark.ink.color] }}
        >
          {n}
        </span>
        <span className="min-w-0 flex-1 truncate text-label text-ink" title={target}>
          {target}
          {refFrame && <span className="text-ink-3"> {t('ink.refTo', { frame: refFrame.name })}</span>}
        </span>
        <IconButton
          size="sm"
          aria-label={t('stage.copyCommentLink')}
          title={t('stage.copyCommentLink')}
          onClick={() => void copyCommentLink(mark)}
        >
          <LinkIcon size="rail" />
        </IconButton>
        <IconButton
          size="sm"
          variant="danger"
          aria-label={t('ink.deleteMark', { n })}
          onClick={() => {
            api.deleteMark(mark.id).catch(() => setFailed(true))
          }}
        >
          <TrashIcon />
        </IconButton>
      </div>
      <Segmented
        aria-label={t('ink.intentLabel')}
        value={mark.intent}
        onValueChange={(value) => isMarkIntent(value) && value !== mark.intent && patch({ intent: value })}
      >
        {INTENTS.map((intent) => (
          <SegmentedItem key={intent} value={intent} className="flex-1">
            {t(INTENT_LABEL[intent])}
          </SegmentedItem>
        ))}
      </Segmented>
      <div className="relative">
        <Input
          ref={fieldRef}
          inputSize="sm"
          aria-label={t('ink.noteLabel', { n })}
          placeholder={t('ink.notePlaceholder')}
          value={note}
          onChange={(e) => {
            setNote(e.target.value)
            mentions.onCaret(e)
          }}
          {...mentions.fieldProps}
          onBlur={() => {
            mentions.fieldProps.onBlur()
            if (note.trim() !== mark.text.trim()) patch({ note })
          }}
          onKeyDown={(e) => {
            if (mentions.onKeyDown(e)) return
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          }}
        />
        {mentions.list}
      </div>
      {failed && <span className="text-caption text-danger">{t('ink.saveFailed')}</span>}
    </li>
  )
}

function SendReview({ canvasId, reviewId, count }: { canvasId: string; reviewId: string; count: number }) {
  const t = useT()
  const canSend = useStore((s) => canEditOpenCanvas(s))
  const [state, setState] = useState<'idle' | 'sending' | 'failed'>('idle')
  return (
    <footer className="flex flex-col gap-1.5">
      {!canSend && <p className="m-0 text-caption text-ink-3">{t('ink.sendNeedsEdit')}</p>}
      {state === 'failed' && <p className="m-0 text-caption text-danger">{t('ink.sendFailed')}</p>}
      <Button
        variant="primary"
        block
        disabled={!canSend || count === 0 || state === 'sending'}
        onClick={() => {
          setState('sending')
          api
            .sendReview(canvasId, reviewId)
            .then((review) => {
              useStore.getState().upsertReview(review)
              setState('idle')
              useStore.getState().setTool('select')
            })
            .catch((err: unknown) => {
              if (!(err instanceof ApiError)) console.error(err)
              setState('failed')
            })
        }}
      >
        {state === 'sending' ? t('ink.sending') : t('ink.sendReview')}
      </Button>
    </footer>
  )
}
