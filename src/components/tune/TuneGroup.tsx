import { Fragment, memo, useLayoutEffect, useMemo } from 'react'
import { isSameValue, shownValue, type OptionSlider, type PlainSlider, type Slider } from '../../../shared/sliders'
import type { Frame } from '../../../shared/types'
import { useMentionPeople } from '@/hooks/use-mention-people'
import { moverOf, useAgentMoves } from '../../lib/agentMoves'
import { useT, type Translate } from '../../lib/i18n'
import { useMyself, whoIs, type Who } from '../../lib/presence'
import { handIsFree, holdInHand, useSliderHand } from '../../lib/sliderHand'
import { giveSlidersBack, keepSliders, keepSlidersNow, keepSlidersSoon, showSliders } from '../../lib/sliderEdits'
import { useShownSliders } from '../../lib/sliderSaves'
import { useStore } from '../../lib/store'
import { InspectorGroup } from '../InspectorGroup'
import { ChoiceRow } from './ChoiceRow'
import { ColourRow } from './ColourRow'
import { NumberRow } from './NumberRow'
import { QuestionSaid, SliderQuestion } from './SliderQuestion'
import type { SliderRowProps } from './SliderRow'
import { SwitchRow } from './SwitchRow'
import { WordRow } from './WordRow'
import { useTuneSliders } from './use-tune-sliders'

/** "Tune": the sliders that the agent left in this frame, in the order of the frame. Nothing when it has
 *  none, or when its HTML is not here yet. While an agent draws the frame, the rows are those it had. */
export function TuneGroup({ frame }: { frame: Frame }) {
  const t = useT()
  const drawnBy = useStore((s) => s.streams[frame.id]?.name)
  const sliders = useTuneSliders(frame)
  if (!sliders.length) return null
  const off = drawnBy ? t('tune.drawing', { name: drawnBy }) : frame.locked ? t('tune.locked') : null
  return (
    <InspectorGroup title={t('tune.title')}>
      <div className="-mt-1.5 -mb-1" data-tune="">
        {sliders.map((slider) => (
          <Fragment key={slider.variable}>
            <FrameNumber frameId={frame.id} slider={slider} off={off} />
            {slider.ask && <SliderQuestion frameId={frame.id} slider={slider} ask={slider.ask} isOff={off !== null} />}
          </Fragment>
        ))}
      </div>
      <QuestionSaid frameId={frame.id} sliders={sliders} />
    </InspectorGroup>
  )
}

/** One slider of one frame. Only the row of the slider that is pulled draws again at each move. */
const FrameNumber = memo(function FrameNumber({
  frameId,
  slider,
  off,
}: {
  frameId: string
  slider: Slider
  off: string | null
}) {
  const { userId } = useMyself()
  const { name, variable } = slider
  const shown = useShownSliders((s) => s.shown[frameId]?.[variable])
  const text = shown ?? slider.text
  const hand = useMemo(() => {
    const target = { frameId, variable, name }
    const by = userId ?? ''
    return {
      onShow: (text: string) => {
        holdInHand(target)
        showSliders([{ ...target, text }])
      },
      onKeep: (text: string) => {
        handIsFree()
        void keepSliders([{ ...target, text }], by)
      },
      onKeepSoon: (text: string) => keepSlidersSoon([{ ...target, text }], by),
      onLeave: keepSlidersNow,
      onGiveBack: () => {
        handIsFree()
        giveSlidersBack([target])
      },
    }
  }, [frameId, variable, name, userId])
  /* a row that goes away loses the focus without a word */
  useLayoutEffect(() => keepSlidersNow, [])
  const setter = useSetter(frameId, slider, text)
  const tick = useTick(slider, text, setter.who)
  const isHeld = useSliderHand(({ held }) => held?.frameId === frameId && held.variable === variable)
  /* what every row takes. A value is kept with the account of who set it: a moment, until the session is here */
  const row = { text, ...setter, tick, off: off ?? (userId ? null : ''), ...hand }
  if (slider.kind !== 'number') return <OtherRow slider={slider} {...row} />
  return <NumberRow slider={slider} {...row} isHeld={isHeld} />
})

/** The row of a slider that is no number, by its kind. */
function OtherRow({ slider, ...row }: SliderRowProps<OptionSlider | PlainSlider>) {
  switch (slider.kind) {
    case 'colour':
      return <ColourRow slider={slider} {...row} />
    case 'choice':
      return <ChoiceRow slider={slider} {...row} />
    case 'switch':
      return <SwitchRow slider={slider} {...row} />
    case 'word':
      return <WordRow slider={slider} {...row} />
  }
}

/** Whose value it is, and the words for it. */
export function useSetter(frameId: string, slider: Slider, text: string): { who: Who | null; says: string } {
  const t = useT()
  const me = useMyself()
  const mover = useAgentMoves((s) => moverOf(s, frameId, slider))
  const name = useNameOf(slider.setBy, me.userId)
  /* it shows and is not saved yet: only this hand has it, unless it is back where the agent left it */
  const isInHand = text !== slider.text
  const isLeft = isInHand && slider.left !== null && isSameValue(slider, text, slider.left)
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
export function useNameOf(account: string | null, mine: string | undefined): string | undefined {
  const people = useMentionPeople({ ask: account !== null && account !== mine })
  const present = useStore((s) =>
    account === null
      ? undefined
      : Object.values(s.presences).find((p) => p.kind !== 'agent' && p.userId === account)?.name,
  )
  return people.find((person) => person.id === account)?.name ?? present
}

/** The tick stands once the value is a person's and is not where the agent left it. */
function useTick(slider: Slider, text: string, who: Who | null) {
  const t = useT()
  const { left, by } = slider
  if (left === null || who === null || who === 'agent' || isSameValue(slider, text, left)) return null
  const value = valueInWords(t, slider, left)
  return { text: left, says: by ? t('tune.back', { value, name: by }) : t('tune.backUnnamed', { value }) }
}

/** A value inside a sentence: "on" in the language of the page, and an empty word has words too. */
export function valueInWords(t: Translate, slider: Slider, text: string): string {
  if (slider.kind === 'switch') return t(text === 'on' ? 'tune.on' : 'tune.off')
  return shownValue(slider, text) || t('tune.noWord')
}
