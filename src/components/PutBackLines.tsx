import type { ReactNode } from 'react'
import type { PutBackFacts } from '../../shared/putBack'
import { isSketch } from '../../shared/sketch'
import type { ElementComment } from '../../shared/types'
import { useHoldToShow } from '../hooks/use-hold-to-show'
import { usePutBackFacts } from '../hooks/use-put-back-facts'
import { wordsOf } from '../lib/aboutComment'
import { getLocale, useT, type Translate } from '../lib/i18n'
import { keepEscape } from '../lib/keys'
import { showPages, showPagesOfNow } from '../lib/pageShown'
import { putBack } from '../lib/putBack'
import { canEditOpenCanvas, useStore } from '../lib/store'
import { DropdownMenuItem, DropdownMenuSeparator } from './ui/dropdown-menu'
import { Tooltip } from './ui/tooltip'

interface PutBackLinesProps {
  /** a solved comment */
  comment: ElementComment
  /** the lines of the menu that stand between the two */
  children?: ReactNode
}

/**
 * The two lines of a comment that an agent did, in a menu: "Look at before" first, and "Put it
 * back" last, under a line. Who cannot edit has neither, and neither shows for a comment that has
 * no page from before. The menu that holds them asks the server when it opens.
 */
export function PutBackLines({ comment, children }: PutBackLinesProps) {
  const canEdit = useStore(canEditOpenCanvas)
  if (!canEdit || !comment.resolvedAt || !comment.claimedBy) return children
  return <Lines comment={comment}>{children}</Lines>
}

function Lines({ comment, children }: PutBackLinesProps) {
  const { facts, pages } = usePutBackFacts(comment.id)
  if (facts === null) return children
  return (
    <>
      <LookLine comment={comment} pages={pages} />
      {children}
      <DropdownMenuSeparator />
      <PutBackLine comment={comment} facts={facts} />
    </>
  )
}

const OFF = 'cursor-default text-ink-2'

function LookLine({ comment, pages }: { comment: ElementComment; pages: Record<string, string | null> | undefined }) {
  const t = useT()
  const { how, handlers } = useHoldToShow(pages && (() => showPages({ pages, commentId: comment.id })))
  return (
    <DropdownMenuItem
      {...handlers}
      data-look-before=""
      aria-disabled={!pages || undefined}
      className={`touch-none select-none [-webkit-touch-callout:none] ${pages ? '' : OFF}`}
      description={<span aria-live="polite">{t(how === 'toggle' ? 'stage.lookBack' : 'stage.lookHold')}</span>}
      onSelect={(e) => e.preventDefault()}
    >
      {t(isSketch(comment) ? 'stage.lookSketch' : 'stage.lookBefore')}
    </DropdownMenuItem>
  )
}

function PutBackLine({ comment, facts }: { comment: ElementComment; facts: PutBackFacts | undefined }) {
  const t = useT()
  const along = useAlong(facts?.along ?? [], t)
  const reason = facts?.busy ? t('stage.stillOnPage', { agent: facts.busy }) : undefined
  const isOff = !facts || !!facts.busy
  return (
    <Tooltip label={reason} disabled={!reason} side="right" onEscapeKeyDown={keepEscape}>
      <DropdownMenuItem
        data-put-back=""
        aria-disabled={isOff || undefined}
        className={isOff ? OFF : ''}
        description={along}
        onSelect={(e) => {
          if (isOff) return e.preventDefault()
          showPagesOfNow()
          void putBack([comment.id], facts)
        }}
      >
        {t(isSketch(comment) ? 'stage.backToSketch' : 'stage.putItBack')}
      </DropdownMenuItem>
    </Tooltip>
  )
}

/** A name somebody typed, short enough for a line of a menu. */
const short = (words: string) => (words.length > 40 ? `${words.slice(0, 39).trimEnd()}…` : words)

/** "Puts back “A softer title” too": the comments that have the same page from before. */
function useAlong(ids: readonly string[], t: Translate): string | undefined {
  const comments = useStore((s) => s.comments)
  const canvas = useStore((s) => s.canvas)
  const names = ids.flatMap((id) => {
    const comment = comments.find((c) => c.id === id)
    return comment ? [short(wordsOf(canvas, comment, t, getLocale()))] : []
  })
  const [name, other, ...rest] = names
  if (name === undefined) return undefined
  if (other === undefined) return t('stage.putsBackToo', { name })
  if (!rest.length) return t('stage.putsBackTwo', { name, other })
  return t('stage.putsBackMore', { name, count: rest.length + 1 })
}
