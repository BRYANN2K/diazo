import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { isSameValue, shownValue, type OptionSlider, type PlainSlider, type Slider } from '../../../shared/sliders'
import { speaksOf, type SliderBreak, type SliderLimits } from '../../../shared/sliderTrial'
import type { Frame } from '../../../shared/types'
import { useMentionPeople } from '@/hooks/use-mention-people'
import { moverOf, useAgentMoves } from '../../lib/agentMoves'
import type { AskPlace } from '../../lib/askForSlider'
import { breakSentence, watchSliderTrial } from '../../lib/frameChecks'
import { useT, type Translate } from '../../lib/i18n'
import { useMyself, whoIs, type Who } from '../../lib/presence'
import { handIsFree, holdInHand, useSliderHand } from '../../lib/sliderHand'
import { giveSlidersBack, keepSliders, keepSlidersNow, keepSlidersSoon, showSliders } from '../../lib/sliderEdits'
import { useShownSliders } from '../../lib/sliderSaves'
import { useStore } from '../../lib/store'
import { isComponentsPage, takesSliders } from '../../lib/tunable'
import { InspectorGroup } from '../InspectorGroup'
import { ChoiceRow } from './ChoiceRow'
import { ColourRow } from './ColourRow'
import { NumberRow } from './NumberRow'
import type { NumberBreak } from './SliderBreaks'
import { QuestionSaid, SliderQuestion } from './SliderQuestion'
import type { SliderRowProps } from './SliderRow'
import { SwitchRow } from './SwitchRow'
import { AskPlus, NoSliders, TuneAsks, useGroupAsks } from './TuneAsks'
import { WordRow } from './WordRow'
import { useStill, useStillRows } from './use-still'
import { movingName, useOtherHand, type OtherOn } from './use-other-hand'
import { useTuneSliders } from './use-tune-sliders'

/** "Tune": the sliders that the agent left in this frame, in the order of the frame, and the way to ask for one
 *  more. Nothing before its HTML is here, nor for a frame that takes none. While an agent draws the frame, the rows
 *  are those it had. */
export function TuneGroup({ frame }: { frame: Frame }) {
  const t = useT()
  const drawnBy = useStore((s) => s.streams[frame.id]?.name)
  const sliders = useTuneSliders(frame)
  const isPulled = useSliderHand(({ held }) => held?.frameId === frame.id && !held.among)
  const rows = useStillRows(sliders, isPulled)
  const place = useMemo((): AskPlace => ({ kind: 'frames', frameIds: [frame.id] }), [frame.id])
  const asks = useStill(
    useGroupAsks(place, () => sliders.map(({ variable }) => variable)),
    isPulled,
  )
  const limits = useLimits(
    frame,
    sliders.some(({ kind }) => kind === 'number'),
  )
  const isAside = useStore((s) => isComponentsPage(s.canvas, frame.pageId))
  if (!rows.length && (isAside || !takesSliders(frame))) return null
  const locked = frame.locked ? t('tune.locked') : null
  const off = drawnBy ? t('tune.drawing', { name: drawnBy }) : locked
  return (
    <InspectorGroup title={t('tune.title')} action={<AskPlus asks={asks} off={locked} />}>
      {rows.length > 0 ? (
        <div className="-mt-1.5 -mb-1" data-tune="">
          {rows.map((slider) => (
            <Fragment key={slider.variable}>
              <FrameNumber
                frameId={frame.id}
                slider={slider}
                limits={drawnBy ? undefined : limits?.[slider.variable]}
                off={off}
              />
              {slider.ask && (
                <SliderQuestion frameId={frame.id} slider={slider} ask={slider.ask} isOff={off !== null} />
              )}
            </Fragment>
          ))}
        </div>
      ) : (
        <NoSliders asks={asks} off={locked} />
      )}
      <TuneAsks asks={asks} isEmpty={!rows.length} />
      <QuestionSaid frameId={frame.id} sliders={rows} />
    </InspectorGroup>
  )
}

/** One slider of one frame. Only the row of the slider that is pulled draws again at each move. */
const FrameNumber = memo(function FrameNumber({
  frameId,
  slider,
  limits,
  off,
}: {
  frameId: string
  slider: Slider
  limits: SliderLimits | undefined
  off: string | null
}) {
  const { userId } = useMyself()
  const { name, variable } = slider
  const shown = useShownSliders((s) => s.shown[frameId]?.[variable])
  const other = useOtherHand(frameId, slider, shown === undefined && !off)
  const text = shown ?? other?.text ?? slider.text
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
  const setter = useSetter(frameId, slider, text, undefined, other)
  const tick = useTick(slider, text, setter.who)
  const breaks = useBreaks(slider, limits)
  const isHeld = useSliderHand(({ held }) => held?.frameId === frameId && held.variable === variable)
  /* what every row takes. A value is kept with the account of who set it: a moment, until the session is here */
  const row = { text, ...setter, tick, off: off ?? (userId ? null : ''), ...hand }
  if (slider.kind !== 'number') return <OtherRow slider={slider} {...row} />
  return (
    <NumberRow
      slider={slider}
      {...row}
      hand={movingName(other)}
      breaks={breaks}
      wish={slider.ask?.text}
      isHeld={isHeld}
    />
  )
})

/** The row of a slider that is no number, by its kind. */
export function OtherRow({ slider, ...row }: SliderRowProps<OptionSlider | PlainSlider>) {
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

/** How far each number of the frame may go, and undefined while nobody knows. Its row shows, so it is tried.
 *  A result that comes while a value is in a hand waits for the end of it: a sentence that comes or goes
 *  under a row would move the rows below, and one of them may be the one that is pulled. The hand is on a row
 *  or on the thing itself: both show the value in `useShownSliders`. */
function useLimits(frame: Frame, hasNumbers: boolean): Record<string, SliderLimits> | undefined {
  const { id, html, width, height } = frame
  useEffect(() => (hasNumbers ? watchSliderTrial(id) : undefined), [id, hasNumbers])
  const isInHand = useShownSliders((s) => id in s.shown)
  const known = frame.checks?.sliders
  const [trial, setTrial] = useState(known)
  if (trial !== known && !isInHand) setTrial(known)
  const isOfFrame = useMemo(() => !!trial && speaksOf(trial, { html, width, height }), [trial, html, width, height])
  return isOfFrame ? trial?.limits : undefined
}

/** The same for one number, in words. */
function useBreaks(slider: Slider, limits: SliderLimits | undefined) {
  const t = useT()
  const said = (side: keyof SliderLimits, broken: SliderBreak | undefined): NumberBreak | undefined =>
    broken && {
      holds: broken.holds,
      says: breakSentence(t, side, broken, shownValue(slider, String(broken.holds))),
    }
  return { under: said('under', limits?.under), past: said('past', limits?.past) }
}

/** Whose value it is, and the words for it: with the value in them, when several frames have others. `other` is
 *  the hand of somebody else that shows there. */
export function useSetter(
  frameId: string,
  slider: Slider,
  text: string,
  value?: string,
  other?: OtherOn,
): { who: Who | null; says: string } {
  const t = useT()
  const me = useMyself()
  const mover = useAgentMoves((s) => moverOf(s, frameId, slider))
  const name = useNameOf(slider.setBy, me.userId)
  /* it shows and is not saved yet: only this hand has it, unless it is back where the agent left it */
  const isInHand = text !== slider.text
  const isLeft = isInHand && slider.left !== null && isSameValue(slider, text, slider.left)
  const says = (key: keyof typeof SETTERS, name = '') =>
    value === undefined ? t(SETTERS[key][0], { name }) : t(SETTERS[key][1], { name, value })
  if (other && !(other.isKept && isLeft)) {
    const who = whoIs({ userId: other.userId, name: other.name }, me)
    if (!other.isKept) return { who, says: says('moving', other.name) }
    return { who, says: who === 'you' ? says('you') : says('others', other.name) }
  }
  if (isInHand && !isLeft) return { who: 'you', says: says('you') }
  if (!isInHand && mover) return { who: 'agent', says: says('mover', mover) }
  if (!isInHand && slider.setBy) {
    const who = whoIs({ userId: slider.setBy }, me)
    if (who === 'you') return { who, says: says('you') }
    return { who, says: says('others', name ?? t('tune.somebodyElse')) }
  }
  return { who: null, says: slider.by ? says('left', slider.by) : says('agentLeft') }
}

/* on its own, then after a value */
const SETTERS = {
  you: ['tune.setByYou', 'tune.valueSetByYou'],
  others: ['tune.setBy', 'tune.valueSetBy'],
  mover: ['tune.justMoved', 'tune.valueJustMoved'],
  moving: ['tune.isMoving', 'tune.valueIsMoving'],
  left: ['tune.asLeft', 'tune.valueAsLeft'],
  agentLeft: ['tune.asAgentLeft', 'tune.valueAsAgentLeft'],
} as const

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
  return tickAt(t, slider, left, by)
}

/** The tick at the value that this agent had left, with its words. */
export function tickAt(t: Translate, slider: Slider, left: string, by: string | null) {
  const value = valueInWords(t, slider, left)
  return { text: left, says: by ? t('tune.back', { value, name: by }) : t('tune.backUnnamed', { value }) }
}

/** A value inside a sentence: "on" in the language of the page, and an empty word has words too. */
export function valueInWords(t: Translate, slider: Slider, text: string): string {
  if (slider.kind === 'switch') return t(text === 'on' ? 'tune.on' : 'tune.off')
  return shownValue(slider, text) || t('tune.noWord')
}
