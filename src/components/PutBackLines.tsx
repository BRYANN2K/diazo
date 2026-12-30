import { useEffect, useState, type ComponentProps, type ReactNode } from 'react'
import type { PutBackFacts } from '../../shared/putBack'
import { isSketch } from '../../shared/sketch'
import type { ElementComment } from '../../shared/types'
import { useHoldToShow } from '../hooks/use-hold-to-show'
import { useIsMobile } from '../hooks/use-mobile'
import { usePutBackFacts, useWhyNotNow, type PutBackFactsNow } from '../hooks/use-put-back-facts'
import { wordsOf } from '../lib/aboutComment'
import { getLocale, useT, type Translate } from '../lib/i18n'
import { keepEscape } from '../lib/keys'
import { showPages, showPagesOfNow } from '../lib/pageShown'
import { putBack } from '../lib/putBack'
import { canEditOpenCanvas, useStore } from '../lib/store'
import { cn } from '../lib/utils'
import { MenuGlyph, MenuReason } from './MainMenu'
import { ContextMenuItem, ContextMenuSeparator } from './ui/context-menu'
import { EyeIcon, UndoStepIcon } from './ui/icons'
import { Tooltip } from './ui/tooltip'

interface PutBackLinesProps {
  /** a solved comment */
  comment: ElementComment
  /** the lines of the menu that stand between the two */
  children?: ReactNode
  /** false in a menu whose lines are words alone */
  hasGlyphs?: boolean
  /** "Put it back" is on its way */
  onPutBack?: () => void
}

/**
 * The two lines of a comment that an agent did, in a menu: "Look at before" first, and "Put it
 * back" last, under a line. Who cannot edit has neither, and neither shows for a comment that has
 * no page from before. A sketch has "Look at my sketch" and "Back to my sketch" in their place.
 * The menu that holds them asks the server when it opens.
 */
export function PutBackLines(props: PutBackLinesProps) {
  const { comment, children } = props
  const canEdit = useStore(canEditOpenCanvas)
  if (!canEdit || !comment.resolvedAt || !comment.claimedBy) return children
  return <Lines {...props} />
}

/** How long a menu may wait for the answer before it shows (DoneMenu.tsx). */
const ANSWER_MS = 400

function Lines({ comment, children, hasGlyphs = true, onPutBack }: PutBackLinesProps) {
  const { facts, pages } = usePutBackFacts(comment.id)
  /* no answer yet, and the menu is in view: a line that one sees never goes from under the pointer */
  const isAsking = facts === undefined
  const [isLate, setIsLate] = useState(false)
  useEffect(() => {
    if (!isAsking) return
    const timer = window.setTimeout(() => setIsLate(true), ANSWER_MS)
    return () => window.clearTimeout(timer)
  }, [isAsking])
  if (facts === null && !isLate) return children
  return (
    <>
      {isAsking && !isLate && <span hidden data-asking="" />}
      <LookLine comment={comment} pages={pages} hasGlyph={hasGlyphs} />
      {children}
      <ContextMenuSeparator />
      <PutBackLine comment={comment} facts={facts ?? undefined} hasGlyph={hasGlyphs} onPutBack={onPutBack} />
    </>
  )
}

/** A row of the menu with a second line under its words. One that is off stays in reach of the
 *  arrows and of the pointer. */
function Line({
  icon,
  isOff,
  under,
  className,
  children,
  ...props
}: { icon: ReactNode | false; isOff: boolean; under?: ReactNode } & ComponentProps<typeof ContextMenuItem>) {
  return (
    <ContextMenuItem
      {...props}
      aria-disabled={isOff || undefined}
      className={cn('gap-2.5', isOff && 'cursor-default text-ink-2 [&>[aria-hidden]]:text-ink-3', className)}
    >
      {icon && <MenuGlyph>{icon}</MenuGlyph>}
      <span className="min-w-0 flex-1">
        {children}
        {under && <MenuReason>{under}</MenuReason>}
      </span>
    </ContextMenuItem>
  )
}

function LookLine({
  comment,
  pages,
  hasGlyph,
}: {
  comment: ElementComment
  pages: PutBackFactsNow['pages']
  hasGlyph: boolean
}) {
  const t = useT()
  const { how, handlers } = useHoldToShow(pages && (() => showPages({ pages, commentId: comment.id })))
  return (
    <Line
      {...handlers}
      data-look-before=""
      icon={hasGlyph && <EyeIcon />}
      isOff={!pages}
      under={<span aria-live="polite">{t(how === 'toggle' ? 'stage.lookBack' : 'stage.lookHold')}</span>}
      className="touch-none select-none [-webkit-touch-callout:none]"
      onSelect={(e) => e.preventDefault()}
    >
      {t(isSketch(comment) ? 'stage.lookSketch' : 'stage.lookBefore')}
    </Line>
  )
}

function PutBackLine({
  comment,
  facts,
  hasGlyph,
  onPutBack,
}: {
  comment: ElementComment
  facts: PutBackFacts | undefined
  hasGlyph: boolean
  onPutBack?: () => void
}) {
  const t = useT()
  const isPhone = useIsMobile()
  const along = useAlong(facts?.along ?? [], t)
  const reason = useWhyNotNow(facts)
  const isOff = !facts || !!reason
  return (
    <Tooltip label={reason} disabled={!reason || isPhone} side="right" onEscapeKeyDown={keepEscape}>
      <Line
        data-put-back=""
        icon={hasGlyph && <UndoStepIcon />}
        isOff={isOff}
        under={(isPhone && reason) || along}
        onSelect={(e) => {
          if (isOff) return e.preventDefault()
          onPutBack?.()
          showPagesOfNow()
          void putBack([comment.id], facts)
        }}
      >
        {t(isSketch(comment) ? 'stage.backToSketch' : 'stage.putItBack')}
      </Line>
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
