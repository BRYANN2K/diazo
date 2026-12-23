import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { isWorkOver, type Run } from '../../../shared/runs'
import { askSections, sectionOnShow, type AskSection, type AskThread as Thread } from '../../lib/askThreads'
import { useT } from '../../lib/i18n'
import { useTakenOver } from '../../lib/runFacts'
import { useStickToEnd } from '@/hooks/use-stick-to-end'
import { Button } from '../ui/button'
import { AskTurns } from './AskTurn'

/** The room over the first exchange in view: what parts two of them. */
const OVER_PX = 16
/** The most the panel grows to hold an earlier exchange beside the last. */
const EARLIER_PX = 320

/** One conversation, oldest line first. Its end stays in view while it grows,
 *  until the reader scrolls up; a line of their own brings them back down.
 *  It is as tall as what is in hand (the ask at work, the one that waits for a
 *  decision, else the last), so that a long one leaves the canvas its room.
 *  Reading back does not change that: who wants more of it asks for it. */
export function AskThread({
  thread,
  runs,
  meId,
}: {
  thread: Thread
  runs: readonly Run[]
  /** the reader's own account */
  meId: string | undefined
}) {
  const t = useT()
  const sections = useMemo(() => askSections(thread.lines), [thread])
  const answers = useMemo(
    () => new Map(runs.flatMap((run): [string, Run][] => (run.chatMessageId ? [[run.chatMessageId, run]] : []))),
    [runs],
  )
  const takenOver = useTakenOver()
  const runsOf = ({ asks }: AskSection) => asks.flatMap(({ id }) => answers.get(id) ?? [])
  const waitsIn = (section: AskSection) => runsOf(section).filter(({ id }) => !takenOver.has(id))
  const onShow = sectionOnShow(sections, waitsIn)
  const { scrollRef, contentRef, onScroll, place, toEnd, show } = useStickToEnd()

  const last = sections.length - 1
  const newest = sections[last]?.id
  const inHand = sections.findIndex((section) => section.id === onShow || isAtWork(section, runsOf(section)))
  const height = useTail(contentRef, inHand < 0 ? last : inHand, last)
  /* the exchange it was opened up at: the next one folds it again */
  const [whole, setWhole] = useState<string>()
  const short = whole !== newest && height > 0

  const lastLine = thread.lines.at(-1)
  const lastId = lastLine?.id
  /* the newest line they had in view when they scrolled up */
  const [seen, setSeen] = useState(lastId)
  if (place === 'end' && seen !== lastId) setSeen(lastId)
  const mine = !!lastLine && !lastLine.agent && !!meId && lastLine.fromUserId === meId
  const told = useRef(lastId)
  useEffect(() => {
    if (told.current === lastId) return
    told.current = lastId
    if (mine) toEnd()
  }, [lastId, mine, toEnd])

  /* what is left to decide on comes in view, when that is not at the end */
  const shown = sections.findIndex(({ id }) => id === onShow)
  const atEnd = useRef(true)
  useEffect(() => {
    atEnd.current = place === 'end'
  }, [place])
  useEffect(() => {
    const part = shown >= 0 && shown < last ? contentRef.current?.children[shown] : undefined
    if (atEnd.current && part instanceof HTMLElement) show(part)
  }, [onShow, shown, last, contentRef, show])

  return (
    <div className="relative flex min-h-0 flex-auto flex-col">
      <div
        ref={scrollRef}
        onScroll={onScroll}
        data-ask-scroll={short ? 'short' : ''}
        className="min-h-0 flex-auto overflow-y-auto overscroll-contain"
        style={short ? { maxHeight: height } : undefined}
      >
        <div
          ref={contentRef}
          role="log"
          aria-label={t('ask.log')}
          aria-relevant="additions"
          data-ask-thread={thread.id}
          className="relative flex flex-col gap-4 px-5 pt-4.5 pb-1.5"
        >
          {sections.map((section) => (
            <div key={section.id} data-ask-section="" className="flex flex-col gap-4">
              <AskTurns
                section={section}
                runs={runsOf(section)}
                meId={meId}
                onShow={section.id === onShow}
                takenOver={runsOf(section).some(({ id }) => takenOver.has(id))}
              />
            </div>
          ))}
        </div>
      </div>
      {place === 'away' && (
        <div className="absolute inset-x-0 bottom-2 flex justify-center gap-1.5">
          {short && (
            <Button variant="glass" size="sm" data-ask-whole="" onClick={() => setWhole(newest)}>
              {t('runs.showMore')}
            </Button>
          )}
          <Button
            variant="glass"
            size="sm"
            data-ask-latest=""
            onClick={() => {
              setWhole(undefined)
              toEnd()
            }}
          >
            {lastId === seen ? t('ask.jumpLatest') : t('ask.newLines')}
          </Button>
        </div>
      )}
    </div>
  )
}

/** The agent is on it, or is about to be; a person's turn to say something
 *  counts too. */
function isAtWork({ asks }: AskSection, runs: readonly Run[]): boolean {
  if (!runs.length) return asks.some((ask) => !ask.answeredAt && !ask.failedAt)
  return runs.some(({ state }) => !isWorkOver(state))
}

/** How tall the end of a list is, from one of its parts on: the last one
 *  whole, and no more than a little for the ones before. Nothing when it has
 *  one part: the list is as tall as that. */
function useTail(contentRef: RefObject<HTMLElement | null>, from: number, last: number): number {
  const [height, setHeight] = useState(0)
  useLayoutEffect(() => {
    const content = contentRef.current
    if (!content) return
    const tail = (index: number) => {
      const part = index > 0 ? content.children[index] : undefined
      return content.offsetHeight - (part instanceof HTMLElement ? part.offsetTop - OVER_PX : 0)
    }
    const measure = () => setHeight(last > 0 ? Math.min(tail(from), Math.max(tail(last), EARLIER_PX)) : 0)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(measure)
    watch.observe(content)
    return () => watch.disconnect()
  }, [contentRef, from, last])
  return height
}
