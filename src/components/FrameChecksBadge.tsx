import { useEffect } from 'react'
import type { Frame } from '../../shared/types'
import { cn } from '@/lib/utils'
import { useT, type Translate } from '../lib/i18n'
import type { ChecksFit } from '../lib/titleFit'
import { Tooltip } from './ui/tooltip'

/* the width the frame checks lay a phone out at (FRAME_CHECK_WIDTHS) */
const PHONE = 375

export interface ChecksWords {
  /** "2 design problems, 1 on a phone", or "Design and phone, all good" */
  full: string
  /** the same in two words, for a line with less room */
  short: string
  /** "Design 78 out of 100, phone 90" */
  scores: string
  failed: boolean
}

function problemsOf(t: Translate, counts: { design: number; phone: number; elsewhere: number }): string {
  const { design, phone, elsewhere } = counts
  const first = !design && phone ? 'phone' : design ? 'design' : 'elsewhere'
  return [
    design && t('checks.designProblems', { count: design }),
    phone &&
      (first === 'phone' ? t('checks.phoneProblems', { count: phone }) : t('checks.phoneMore', { count: phone })),
    elsewhere &&
      (first === 'elsewhere'
        ? t('checks.elsewhereProblems', { count: elsewhere })
        : t('checks.elsewhereMore', { count: elsewhere })),
  ]
    .filter(Boolean)
    .join(', ')
}

/** What the last checks of a frame found: the lint of its design, and its
 *  layout on a phone, on wider screens and with the keyboard. Undefined before
 *  a first one ran. */
export function checksWords(t: Translate, { lint, checks }: Pick<Frame, 'lint' | 'checks'>): ChecksWords | undefined {
  if (!lint && !checks) return undefined
  const design = lint?.issues.length ?? 0
  const found = checks?.issues ?? []
  const phone = found.filter((issue) => issue.widths.includes(PHONE)).length
  const count = design + found.length
  const scores =
    lint && checks
      ? t('checks.bothScores', { design: lint.score, phone: checks.score })
      : lint
        ? t('checks.designScore', { score: lint.score })
        : t('checks.phoneScore', { score: checks!.score })
  if (count > 0)
    return {
      full: problemsOf(t, { design, phone, elsewhere: found.length - phone }),
      short: t('checks.allProblems', { count }),
      scores,
      failed: (lint?.errors ?? 0) + (checks?.errors ?? 0) > 0,
    }
  const good = lint && checks ? 'checks.bothGood' : lint ? 'checks.designGood' : 'checks.phoneGood'
  return { full: t(good), short: t('checks.allGood'), scores, failed: false }
}

/* While the focus is inside the page of a frame, it is in another document: the
   iframe does not match :focus, and `document.activeElement` alone tells. The
   window hears the focus enter a frame, but not go from one frame to the next,
   so it is read again for as long as a frame has it. One watch serves every
   badge, and marks the wrapper of the frame without a render. */
const PAGE_FOCUS = 'data-page-focus'
const PAGE_FOCUS_POLL_MS = 100
let badges = 0
let pageFocusTimer = 0
let focusedFrame: Element | null = null

function markFocusedFrame(next: Element | null) {
  if (next === focusedFrame) return
  focusedFrame?.removeAttribute(PAGE_FOCUS)
  next?.setAttribute(PAGE_FOCUS, '')
  focusedFrame = next
}

function readPageFocus() {
  const focused = document.activeElement
  const inPage = focused instanceof HTMLIFrameElement
  /* the wrapper that the classes of the badge read, `group` in FrameView */
  markFocusedFrame(inPage ? focused.closest('.group') : null)
  if (inPage) readPageFocusIn(PAGE_FOCUS_POLL_MS)
}

function readPageFocusIn(ms: number) {
  window.clearTimeout(pageFocusTimer)
  pageFocusTimer = window.setTimeout(readPageFocus, ms)
}

/* some browsers name the new active element only after the event */
const onWindowBlur = () => readPageFocusIn(0)

function watchPageFocus(): () => void {
  if (badges++ === 0) {
    window.addEventListener('blur', onWindowBlur)
    /* at once: the words must not flash when a text edit ends */
    window.addEventListener('focus', readPageFocus)
    readPageFocusIn(0)
  }
  return () => {
    if (--badges > 0) return
    window.removeEventListener('blur', onWindowBlur)
    window.removeEventListener('focus', readPageFocus)
    window.clearTimeout(pageFocusTimer)
    markFocusedFrame(null)
  }
}

/** What the checks found, on the title line of a frame while the pointer or the
 *  focus is on it, or the focus is inside its page. `fit` says which words have
 *  room; while the line is measured both are drawn. A screen reader has them at
 *  all times, once, whatever the room. */
export function FrameChecksBadge({ frame, fit }: { frame: Frame; fit: ChecksFit | 'measuring' }) {
  const t = useT()
  const words = checksWords(t, frame)
  useEffect(watchPageFocus, [])
  if (!words) return null
  const shown = (['full', 'short'] as const).filter((form) => fit === 'measuring' || fit === form)
  return (
    <>
      <span className="sr-only">{words.full}</span>
      {shown.map((form) => (
        <Tooltip key={form} label={words.scores} side="bottom" align="end">
          <span
            aria-hidden
            data-checks={form}
            className={cn(
              'flex-none text-caption',
              words.failed ? 'text-danger' : 'text-ink',
              fit !== 'measuring' && 'hidden group-focus-within:inline group-hover:inline group-data-page-focus:inline',
            )}
          >
            {words[form]}
          </span>
        </Tooltip>
      ))}
    </>
  )
}
