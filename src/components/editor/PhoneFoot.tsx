import { useEffect, useMemo, useRef, useState, type Ref } from 'react'
import { usePageLift } from '../../hooks/use-page-lift'
import { useVisibleWindow } from '../../hooks/use-visible-window'
import { useT } from '../../lib/i18n'
import { placeOfKept, useKept } from '../../lib/keptComments'
import { useMarkWindow } from '../../lib/markWindow'
import { useOpenThread } from '../../lib/openThread'
import { besideComment } from '../../lib/pinBox'
import { placeOf, useThings } from '../../lib/pinPlaces'
import { usePointAgain } from '../../lib/pointAgain'
import { canEditOpenCanvas, useStore } from '../../lib/store'
import { cn } from '../../lib/utils'
import { headGivesWay } from '../../lib/visibleWindow'
import { MarkWindow, useWindowHere } from '../MarkWindow'
import { ThreadWindow, useThreadHere } from '../ThreadWindow'

/* the head of a phone, under which what one drew is to be seen */
const HEAD = 56

const theStage = () => document.querySelector<HTMLElement>('.stage')

/** Whether the foot of a phone has something in it: the bar is not there then. */
export function useFootTaken(): boolean {
  const isMarking = useStore((s) => s.tool === 'mark')
  const window = useWindowHere()
  const thread = useThreadHere()
  return isMarking || !!window || !!thread
}

/**
 * The foot of a phone, in the place of its bar: the window for two words, else the
 * thread that is open, else, while the pen is on, one sentence, under the strip of a run on
 * comments when there is one. It has no tools. It
 * stands on the keyboard when there is one, and the page goes up so that what one drew
 * stays in sight.
 */
export function PhoneFoot({
  hidden,
  stripRef,
}: {
  hidden: boolean
  /** the place of the strip of a run on comments (RunCardStack), while the pen is on */
  stripRef?: Ref<HTMLDivElement>
}) {
  const t = useT()
  const foot = useRef<HTMLDivElement>(null)
  const stage = useMemo(
    () => ({
      get current() {
        return theStage()
      },
    }),
    [],
  )
  const seen = useVisibleWindow()
  const taken = useFootTaken()
  const kept = useWindowHere()
  const thread = useThreadHere()
  const joining = useMarkWindow((s) => s.joining && s.open === kept)
  const isMarking = useStore((s) => s.tool === 'mark')
  const canEdit = useStore(canEditOpenCanvas)
  const isListOpen = useStore((s) => s.askSheetOpen)
  const isPointing = usePointAgain((s) => s.id !== null)
  /* it goes with what the foot holds, and with where the things are */
  useKept((s) => s.list)
  useThings((s) => s.byFrame)
  const canvas = useStore((s) => s.canvas)
  const isShown = taken && !hidden && !isListOpen
  const height = useHeight(foot, isShown)

  const about = kept ? placeOfKept(kept) : thread && canvas ? placeOf(canvas, thread.root) : null
  usePageLift({
    key:
      isListOpen || joining
        ? 'wait'
        : about && isShown
          ? JSON.stringify([kept?.key ?? useOpenThread.getState().id, about, height, seen.top, seen.bottom])
          : 'none',
    measure: () => {
      const el = foot.current
      const under = theStage()
      if (!about || !el || !under) return null
      const from = under.getBoundingClientRect().top
      return {
        thing: besideComment(about).thing,
        top: seen.top + (headGivesWay(seen) ? 0 : HEAD) - from,
        bottom: el.getBoundingClientRect().top - from,
      }
    },
  })

  /* a notice stands above the foot, not on it */
  useEffect(() => {
    if (!isShown || !height) return
    const root = document.documentElement.style
    root.setProperty('--float-bottom', `${height + seen.bottom + 8}px`)
    return () => {
      root.removeProperty('--float-bottom')
    }
  }, [isShown, height, seen.bottom])

  if (!taken) return null
  const hasWindow = !!kept && !joining
  return (
    <div
      className={cn('pointer-events-none absolute inset-x-0 z-40 flex justify-center', !isShown && 'hidden')}
      style={{ bottom: seen.bottom }}
    >
      <div
        ref={foot}
        data-phone-foot=""
        className={cn(
          'pointer-events-auto flex min-h-0 w-full flex-col rounded-t-sheet border-t border-line bg-paper shadow-bar sm:max-w-[560px] sm:border-x',
          !seen.bottom && 'pb-[env(safe-area-inset-bottom)]',
          /* what a finger touches is 44px, whatever it is on a computer */
          '[&_button]:min-h-11 [&_button]:min-w-11 [&_textarea]:min-h-11',
        )}
        style={
          thread && !kept ? { maxHeight: Math.min(window.innerHeight / 2, seen.height - HEAD - AIR_OVER) } : undefined
        }
      >
        {/* the window stays while a stroke may join it: it would be under the finger */}
        {kept && (
          <div className={cn(joining && 'hidden')}>
            <MarkWindow stage={stage} docked />
          </div>
        )}
        {thread && !kept && <ThreadWindow stage={stage} docked />}
        {!hasWindow && !thread && isMarking && (
          <>
            <div ref={stripRef} className="px-3 pt-3 empty:hidden" />
            <p
              data-phone-hint=""
              role="status"
              className={cn('m-0 px-4 py-3.5 text-body text-ink-2', (canEdit || isPointing) && 'text-center')}
            >
              {t(isPointing ? 'ink.pointTap' : canEdit ? 'ink.drawHint' : 'ink.canComment')}
            </p>
          </>
        )}
      </div>
    </div>
  )
}

const AIR_OVER = 8

/** The height of the foot as it is drawn. */
function useHeight(ref: React.RefObject<HTMLElement | null>, on: boolean): number {
  const [height, setHeight] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el || !on) return
    const read = new ResizeObserver(() => setHeight(el.offsetHeight))
    read.observe(el)
    return () => read.disconnect()
  }, [ref, on])
  return height
}
