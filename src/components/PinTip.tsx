import { useLayoutEffect, useState } from 'react'
import { isOnItsInk } from '../../shared/reviewInk'
import type { ElementComment } from '../../shared/types'
import { followView } from '../hooks/use-window-place'
import { saidByColour, wordsOf } from '../lib/aboutComment'
import { useNoConnection } from '../lib/connection'
import { useLocale, useT } from '../lib/i18n'
import { pinWidthOf } from '../lib/ideaCard'
import { inkOnStage, pinOnStage } from '../lib/pinBox'
import { placeOfKept, type Kept } from '../lib/keptComments'
import { placeOf } from '../lib/pinPlaces'
import type { Who } from '../lib/presence'
import { stageRoom } from '../lib/stageRoom'
import { canCommentOpenCanvas, useStore } from '../lib/store'
import { timeAgo } from '../lib/time'
import { placeTip, type TipPlace } from '../lib/tipPlace'
import { solvedAgo, useAgentDid } from './SolvedLines'
import { TooltipContent } from './ui/tooltip'
import { UnsentLine } from './UnsentLine'

/** The black tip of a pin: who and when for somebody else, the words, how many answers.
 *  It finds a place that hides nothing of what was drawn (src/lib/tipPlace.ts), and keeps
 *  it while the camera moves: the tip alone is drawn again, never its pin. */
export function PinTip({
  root,
  who,
  answers,
  isDone,
  unsent,
}: {
  root: ElementComment
  who: Who
  answers: number
  /** an agent solved it: the tip says who, when and what it did */
  isDone?: boolean
  /** the server does not have it yet */
  unsent?: Kept
}) {
  const t = useT()
  const { locale } = useLocale()
  const canvas = useStore((s) => s.canvas)
  const said = saidByColour(root, t)
  /* a pin that one could take elsewhere stays where it is */
  const isStuck = useNoConnection() && !isOnItsInk(root) && !unsent
  const canComment = useStore(canCommentOpenCanvas)
  /* a state, because Radix puts the box on the page one render later */
  const [box, setBox] = useState<HTMLDivElement | null>(null)
  /* from the bottom left corner of its pin, as the shared tip counts */
  const [offset, setOffset] = useState({ side: 0, along: 0 })

  useLayoutEffect(() => {
    const stage = document.querySelector<HTMLElement>('.stage')
    if (!box || !stage) return
    let before: TipPlace['side'] | undefined
    const apply = () => {
      const s = useStore.getState()
      const now = s.comments.find((c) => c.id === root.id)
      const place = unsent ? placeOfKept(unsent) : s.canvas && now && placeOf(s.canvas, now)
      if (!place) return
      const pin = pinOnStage(place, pinWidthOf(root.id))
      const tip = { width: box.offsetWidth, height: box.offsetHeight }
      const at = placeTip({ pin, ink: inkOnStage(place), tip, room: stageRoom(stage), before })
      before = at.side
      setOffset({ side: at.y - pin.y - pin.height, along: at.x - pin.x })
    }
    const stop = followView({ current: stage }, apply)
    const grows = new ResizeObserver(apply)
    grows.observe(box)
    return () => {
      stop()
      grows.disconnect()
    }
  }, [root.id, box, unsent])

  return (
    <TooltipContent
      ref={setBox}
      side="bottom"
      align="start"
      sideOffset={offset.side}
      alignOffset={offset.along}
      avoidCollisions={false}
      /* the canvas moves under it without a scroll that the browser would tell */
      updatePositionStrategy="always"
      className="max-w-[280px] px-2.5 py-2"
    >
      <span data-pin-tip="" className="flex flex-col gap-0.5 text-body">
        {isDone ? (
          <DoneTip root={root} />
        ) : (
          <>
            {who !== 'you' && (
              <span className="truncate font-medium">
                {t('stage.pinWho', { name: root.from, when: timeAgo(root.at) })}
              </span>
            )}
            <span className="line-clamp-6 break-words whitespace-pre-wrap">
              {said && <span className="font-medium">{said} </span>}
              {wordsOf(canvas, root, t, locale)}
            </span>
            {answers > 0 && <span className="text-ink-2">{t('stage.replies', { count: answers })}</span>}
            {root.onlyYou && <span className="text-ink-2">{t('ink.onlyYou')}</span>}
            {unsent && <UnsentLine kept={unsent} />}
            {isStuck && canComment && <span className="text-ink-2">{t('common.noConnection')}</span>}
          </>
        )}
      </span>
    </TooltipContent>
  )
}

/** "Claude Code, 5 min ago", then what it said it did. */
function DoneTip({ root }: { root: ElementComment }) {
  const t = useT()
  const { words } = useAgentDid(root)
  const when = solvedAgo(root.resolvedAt ?? root.at, t)
  return (
    <>
      <span className="truncate font-medium">{t('stage.pinWho', { name: root.resolvedBy ?? '', when })}</span>
      <span className="line-clamp-6 break-words whitespace-pre-wrap">{words}</span>
    </>
  )
}
