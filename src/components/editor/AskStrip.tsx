import { useLayoutEffect, useRef } from 'react'
import type { ListedRun } from '../../../shared/runList'
import type { AskedRun } from '../../lib/askedRun'
import { openAskView } from '../../lib/askOpen'
import { useClock } from '../../lib/clock'
import { useT } from '../../lib/i18n'
import { stripWords, type Reader, type RunTold } from '../../lib/runWords'
import { cn } from '@/lib/utils'
import { useNobodyCame } from '../runs/NobodyCame'
import { Button } from '../ui/button'

/** What a run on comments has on a phone in place of its card: one black line that says where
 *  its agent stands, and "See them", which opens the list. Stop is there and in the threads. */
export function AskStrip({
  run,
  leaving,
  reader,
  told,
  onSee,
  inFoot,
}: {
  run: ListedRun & AskedRun
  leaving: boolean
  reader: Reader
  told: RunTold | undefined
  /** the list has it now */
  onSee: () => void
  /** in the foot of Mark, and not over the bar */
  inFoot: boolean
}) {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  const nobody = useNobodyCame(run, reader.meId)
  const words = useClock((now) => nobody?.title ?? stripWords(run, told, reader, now, t))
  useStripRoom(ref, !inFoot)
  return (
    <div
      ref={ref}
      data-ask-strip={run.state}
      data-run-id={run.id}
      inert={leaving}
      className={cn(
        'on-black pointer-events-auto flex min-h-14 items-center gap-3 rounded-bar py-1.5 pr-1.5 pl-4',
        inFoot ? 'w-full shadow-none' : 'w-[min(calc(100vw-24px),536px)]',
        leaving ? 'animate-exit' : 'animate-enter',
      )}
    >
      <span className="min-w-0 flex-1 text-body break-words tabular-nums">{words}</span>
      <Button
        variant="bare"
        data-see-comments=""
        className="h-11 flex-none rounded-control bg-you px-4 text-on-mark hover:bg-you hover:text-on-mark focus-visible:outline-on-tag"
        onClick={() => {
          openAskView(run.canvasId, 'comments')
          onSee()
        }}
      >
        {t('stage.seeThem')}
      </Button>
    </div>
  )
}

/** the bar of a phone, under what stands on it */
const BAR = '[data-editor-bar]'

/** The strip is as wide as the screen: the zoom figure and the notices, which stand over the
 *  bar, go up by what it takes there (--strip-room on <html>). */
function useStripRoom(ref: React.RefObject<HTMLElement | null>, isOn: boolean) {
  useLayoutEffect(() => {
    const el = ref.current
    const dock = el?.closest<HTMLElement>('[data-bar-dock]')
    const bar = dock?.querySelector<HTMLElement>(BAR)
    if (!isOn || !el || !dock || !bar) return
    const root = document.documentElement.style
    const place = () => root.setProperty('--strip-room', `${Math.max(0, bar.offsetTop - el.offsetTop)}px`)
    place()
    const sizes = new ResizeObserver(place)
    sizes.observe(el)
    sizes.observe(dock)
    return () => {
      sizes.disconnect()
      root.removeProperty('--strip-room')
    }
  }, [ref, isOn])
}
