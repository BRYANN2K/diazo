import { memo, useLayoutEffect, useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { isSameValue, readSliders, shownValue, type NumberSlider } from '../../../shared/sliders'
import type { Frame } from '../../../shared/types'
import { useMentionPeople } from '@/hooks/use-mention-people'
import { moverOf, useAgentMoves } from '../../lib/agentMoves'
import { useT } from '../../lib/i18n'
import { handOn, useOtherHands } from '../../lib/otherHands'
import { useMyself, whoIs, type Who } from '../../lib/presence'
import { giveSlidersBack, keepSliders, keepSlidersNow, keepSlidersSoon, showSliders } from '../../lib/sliderEdits'
import { useShownSliders } from '../../lib/sliderSaves'
import { useStore } from '../../lib/store'
import { InspectorGroup } from '../InspectorGroup'
import { NumberRow } from './NumberRow'

const isNumber = (slider: { kind: string }): slider is NumberSlider => slider.kind === 'number'

/** "Tune": the sliders that the agent left in this frame, in the order of the frame. Nothing when it has
 *  none, or when its HTML is not here yet. While an agent draws the frame, the rows are those it had. */
export function TuneGroup({ frame }: { frame: Frame }) {
  const t = useT()
  const html = useAgentMoves((s) => s.drawings[frame.id]?.shown) ?? frame.html
  const drawnBy = useStore((s) => s.streams[frame.id]?.name)
  const sliders = useMemo(() => readSliders(html).sliders.filter(isNumber), [html])
  if (!sliders.length) return null
  const off = drawnBy ? t('tune.drawing', { name: drawnBy }) : frame.locked ? t('tune.locked') : null
  return (
    <InspectorGroup title={t('tune.title')}>
      <div className="-mt-1.5 -mb-1" data-tune="">
        {sliders.map((slider) => (
          <FrameNumber key={slider.variable} frameId={frame.id} slider={slider} off={off} />
        ))}
      </div>
    </InspectorGroup>
  )
}

/** One number of one frame. Only the row of the slider that is pulled draws again at each move. */
const FrameNumber = memo(function FrameNumber({
  frameId,
  slider,
  off,
}: {
  frameId: string
  slider: NumberSlider
  off: string | null
}) {
  const { userId } = useMyself()
  const { name, variable } = slider
  const shown = useShownSliders((s) => s.shown[frameId]?.[variable])
  const other = useOther(frameId, slider, shown === undefined && !off)
  const text = shown ?? other?.text ?? slider.text
  const hand = useMemo(() => {
    const target = { frameId, variable, name }
    const by = userId ?? ''
    return {
      onShow: (text: string) => showSliders([{ ...target, text }]),
      onKeep: (text: string) => void keepSliders([{ ...target, text }], by),
      onKeepSoon: (text: string) => keepSlidersSoon([{ ...target, text }], by),
      onLeave: keepSlidersNow,
      onGiveBack: () => giveSlidersBack([target]),
    }
  }, [frameId, variable, name, userId])
  /* a row that goes away loses the focus without a word */
  useLayoutEffect(() => keepSlidersNow, [])
  const setter = useSetter(frameId, slider, text, other)
  const tick = useTick(slider, text, setter.who)
  return (
    <NumberRow
      slider={slider}
      text={text}
      {...setter}
      hand={other && !other.isKept ? other.name : undefined}
      tick={tick}
      /* a value is kept with the account of who set it: a moment, until the session is here */
      off={off ?? (userId ? null : '')}
      {...hand}
    />
  )
})

interface Other {
  /** the account */
  userId: string | undefined
  name: string
  text: string
  /** it has let go, and its save is on the way */
  isKept: boolean
}

/** What somebody else shows on this slider, unless one's own hand has it, or the row is off. */
function useOther(frameId: string, slider: NumberSlider, isSeen: boolean): Other | undefined {
  return useOtherHands(
    useShallow((s) => {
      const on = isSeen ? handOn(s.hands, frameId, slider) : undefined
      return on && { userId: on.hand.userId, name: on.hand.name, text: on.value.text, isKept: !!on.value.kept }
    }),
  )
}

/** Whose value it is, and the words for it. */
function useSetter(
  frameId: string,
  slider: NumberSlider,
  text: string,
  other: Other | undefined,
): { who: Who | null; says: string } {
  const t = useT()
  const me = useMyself()
  const mover = useAgentMoves((s) => moverOf(s, frameId, slider))
  const name = useNameOf(slider.setBy, me.userId)
  /* it shows and is not saved yet: only this hand has it, unless it is back where the agent left it */
  const isInHand = text !== slider.text
  const isLeft = isInHand && slider.left !== null && isSameValue(slider, text, slider.left)
  if (other && !(other.isKept && isLeft)) {
    const who = whoIs({ userId: other.userId, name: other.name }, me)
    if (!other.isKept) return { who, says: t('tune.isMoving', { name: other.name }) }
    return { who, says: who === 'you' ? t('tune.setByYou') : t('tune.setBy', { name: other.name }) }
  }
  if (isInHand && !isLeft) return { who: 'you', says: t('tune.setByYou') }
  if (!isInHand && mover) return { who: 'agent', says: t('tune.justMoved', { name: mover }) }
  if (!isInHand && slider.setBy) {
    const who = whoIs({ userId: slider.setBy }, me)
    if (who === 'you') return { who, says: t('tune.setByYou') }
    return { who, says: t('tune.setBy', { name: name ?? t('tune.somebodyElse') }) }
  }
  return { who: null, says: slider.by ? t('tune.asLeft', { name: slider.by }) : t('tune.asAgentLeft') }
}

/** The name of an account: the people of the canvas, else who is here now. Asked for only when it is somebody else. */
function useNameOf(account: string | null, mine: string | undefined): string | undefined {
  const people = useMentionPeople({ ask: account !== null && account !== mine })
  const present = useStore((s) =>
    account === null
      ? undefined
      : Object.values(s.presences).find((p) => p.kind !== 'agent' && p.userId === account)?.name,
  )
  return people.find((person) => person.id === account)?.name ?? present
}

/** The tick stands once the value is a person's and is not where the agent left it. */
function useTick(slider: NumberSlider, text: string, who: Who | null) {
  const t = useT()
  const { left, by } = slider
  if (left === null || who === null || who === 'agent' || isSameValue(slider, text, left)) return null
  const value = shownValue(slider, left)
  return { text: left, says: by ? t('tune.back', { value, name: by }) : t('tune.backUnnamed', { value }) }
}
