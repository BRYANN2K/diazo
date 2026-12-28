import { useMemo } from 'react'
import type { AskedState } from '../../../shared/runs'
import { isWorkOver } from '../../../shared/runs'
import { wordsOf } from '../../lib/aboutComment'
import type { AskedRun } from '../../lib/askedRun'
import { useLocale, useT } from '../../lib/i18n'
import { useStore } from '../../lib/store'
import { cn } from '@/lib/utils'
import { CheckIcon } from '../ui/icons'
import { RowMark } from '../ui/row-mark'

/** The comments of an ask by their id, in the words the reader sees on the canvas. One that is
 *  not there any more keeps those of its run. */
export function useAskedLabels(run: AskedRun | undefined): ReadonlyMap<string, string> {
  const t = useT()
  const { locale } = useLocale()
  const comments = useStore((s) => (run ? s.comments : undefined))
  const canvas = useStore((s) => (run ? s.canvas : null))
  return useMemo(() => {
    const labels = new Map(run?.asked.comments.map(({ id, label }) => [id, label]))
    for (const comment of comments ?? [])
      if (labels.has(comment.id))
        labels.set(comment.id, wordsOf(canvas, comment, t, locale).replace(/\s+/g, ' ').trim())
    return labels
  }, [run, comments, canvas, t, locale])
}

/** Where one stands for the reader: `asks` waits for their answer. */
type Stands = AskedState | 'asks'

const WORDS = {
  done: 'runs.askedDone',
  on: 'runs.askedOn',
  next: 'runs.askedNext',
  failed: 'runs.askedNotDone',
  asks: 'runs.askedAsks',
} as const satisfies Record<Stands, string>

function Mark({ is }: { is: Stands }) {
  return (
    <span aria-hidden className="grid h-[1lh] w-3.5 flex-none place-items-center">
      {is === 'done' ? (
        <CheckIcon size={14} />
      ) : (
        <RowMark
          who={is === 'asks' ? 'you' : 'agent'}
          className={cn(is === 'next' && 'bg-white', is === 'failed' && 'border-danger bg-danger')}
        />
      )}
    </span>
  )
}

/** Each comment of the ask: done, being done, next. */
export function RunComments({ run }: { run: AskedRun }) {
  const t = useT()
  const labels = useAskedLabels(run)
  const isOver = isWorkOver(run.state)
  if (!run.asked.comments.length) return null
  return (
    <ul
      data-run-comments=""
      aria-label={t('runs.comments')}
      className="m-0 flex max-h-40 flex-none list-none flex-col gap-1 overflow-y-auto px-5 pb-3 text-body"
    >
      {run.asked.comments.map(({ id, is: was, asks }) => {
        /* nobody is on it, and nobody waits, once the run is over */
        const is: Stands = isOver && was === 'on' ? 'next' : !isOver && asks ? 'asks' : was
        const label = labels.get(id)
        const state = t(isOver && is === 'next' ? 'runs.askedNotDone' : WORDS[is])
        return (
          <li key={id} data-asked={is} className={cn('flex gap-2', is === 'on' ? 'text-ink' : 'text-ink-2')}>
            <Mark is={is} />
            <span title={label} className="min-w-0 truncate">
              {label}
            </span>
            <span className="sr-only">, {state}</span>
          </li>
        )
      })}
    </ul>
  )
}
