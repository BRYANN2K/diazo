import { useEffect } from 'react'
import type { PutBackFacts } from '../../shared/putBack'
import { getLocale, useT, type Translate } from '../lib/i18n'
import { putBackAsAsked, usePutBackAsking } from '../lib/putBack'
import { useStore } from '../lib/store'
import { ConfirmDialog } from './ui/alert-dialog'

/** What "Put it back" takes away with it, one sentence for each kind. */
function sentences({ changedBy, since, goingComments }: PutBackFacts, t: Translate): string[] {
  const list = new Intl.ListFormat(getLocale(), { type: 'conjunction' })
  const said: string[] = []
  if (changedBy.length === 1 && changedBy[0]!.isYou) said.push(t('stage.youChangedSince'))
  else if (changedBy.length) {
    const isYou = changedBy.some((one) => one.isYou)
    const others = changedBy.filter((one) => !one.isYou).map((one) => one.name)
    const names = list.format(isYou ? [t('stage.askYou'), ...others] : others)
    /* "you and Inès" starts the sentence, and a name stays as it is written */
    const first = isYou ? names.charAt(0).toUpperCase() + names.slice(1) : names
    said.push(t('stage.changedSince', { count: changedBy.length, names: first }))
  }
  const count = since.commentIds.length
  if (count)
    said.push(
      t(since.agents.length > 1 ? 'stage.theyDidSince' : 'stage.didSince', {
        count,
        agents: list.format(since.agents),
      }),
    )
  if (goingComments) said.push(t('stage.goingComments', { count: goingComments }))
  return said
}

/** The window that asks before "Put it back" takes away more than the comment's own work. The
 *  canvas holds it: the menu or the notice that asked is gone by then. */
export function PutBackAsk() {
  const t = useT()
  const asking = usePutBackAsking((s) => s.asking)
  const canvasId = useStore((s) => s.canvas?.id)
  /* a question about a canvas one has left is no question any more */
  useEffect(() => () => usePutBackAsking.setState({ asking: null }), [canvasId])
  if (!asking || asking.canvasId !== canvasId) return null
  return (
    <ConfirmDialog
      open
      destructive
      title={t('stage.putBackQuestion')}
      description={sentences(asking.facts, t).map((sentence) => (
        <span key={sentence} className="block">
          {sentence}
        </span>
      ))}
      confirmLabel={t('stage.putItBack')}
      cancelLabel={t('common.cancel')}
      onOpenChange={(open) => !open && usePutBackAsking.setState({ asking: null })}
      onConfirm={() => void putBackAsAsked(asking)}
    />
  )
}
