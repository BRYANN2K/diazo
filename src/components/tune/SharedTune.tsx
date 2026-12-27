import { memo, useLayoutEffect, useMemo, useRef } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { isApproved } from '../../../shared/frameStatuses'
import { shownValue, type Slider } from '../../../shared/sliders'
import type { Frame } from '../../../shared/types'
import { useSharedSliders } from '../../hooks/use-shared-sliders'
import { useT, type Translate } from '../../lib/i18n'
import { useMyself } from '../../lib/presence'
import { rangeOf, sharedValue, type Member, type SharedSlider, type SharedValue } from '../../lib/sharedSliders'
import { giveSlidersBack, keepSliders, keepSlidersNow, keepSlidersSoon, showSliders } from '../../lib/sliderEdits'
import { handIsFree, holdInHand, useSliderHand } from '../../lib/sliderHand'
import { useShownSliders } from '../../lib/sliderSaves'
import { useStore } from '../../lib/store'
import { InspectorGroup } from '../InspectorGroup'
import { NumberRow } from './NumberRow'
import { OtherRow, tickAt, useSetter } from './TuneGroup'
import { movingName, useOtherHand, useOtherTexts } from './use-other-hand'

/** The sliders that several frames share, one row for all of them. Nothing when they share none. */
export function SharedTune({ title, frames }: { title: string; frames: readonly Frame[] }) {
  const rows = useSharedSliders(frames)
  if (!rows.length) return null
  return (
    <InspectorGroup title={title}>
      <div className="-mt-1.5 -mb-1" data-tune="shared">
        {rows.map((row) => (
          <SharedRow key={row.key} row={row} />
        ))}
      </div>
    </InspectorGroup>
  )
}

/** One slider of several frames. Only the row that is pulled draws again at each move. */
const SharedRow = memo(function SharedRow({ row }: { row: SharedSlider }) {
  const t = useT()
  const { userId } = useMyself()
  const { slider, members } = row
  const { variable } = slider
  const own = useShownSliders(useShallow((s) => members.map((one) => s.shown[one.frameId]?.[variable])))
  const others = useOtherTexts(members)
  const texts = members.map((one, at) => own[at] ?? others[at] ?? one.slider.text)
  const value = sharedValue(row, texts)
  const { isSame, text, top, left } = value
  /* the square is the one of the frame it stands for: in the hand of somebody else when that frame is */
  const other = useOtherHand(top.frameId, top.slider, own[members.indexOf(top)] === undefined)
  const setter = useSetter(top.frameId, top.slider, text, isSame ? undefined : shownValue(slider, text), other)
  const hand = useSharedHand(row, userId ?? '')
  /* a row that goes away loses the focus without a word */
  useLayoutEffect(() => keepSlidersNow, [])
  const shared = {
    tick: left && tickAt(t, slider, left.text, left.by),
    /* a value is kept with the account of who set it: a moment, until the session is here */
    off: userId ? null : '',
    ...hand,
  }
  if (slider.kind === 'number')
    return (
      <NumberRow
        slider={slider}
        text={text}
        mixed={rangeInWords(t, slider, value)}
        {...setter}
        hand={movingName(other)}
        {...shared}
      />
    )
  /* these have no line for a square to stand on: when they do not agree, there is nobody to name */
  if (isSame) return <OtherRow slider={slider} text={text} {...setter} {...shared} />
  return <OtherRow slider={slider} text={null} who={null} says={t('tune.mixed')} {...shared} tick={null} />
})

/** "12 to 20px", and where the hand starts. Null when all of them have one value. */
function rangeInWords(t: Translate, slider: Extract<Slider, { kind: 'number' }>, value: SharedValue) {
  if (value.isSame) return null
  return { says: t('tune.range', rangeOf(slider, value.lowest, value.text)), from: value.from }
}

/** What the hand does to all the frames of a row. */
function useSharedHand({ key, slider, members }: SharedSlider, by: string) {
  const { name, variable } = slider
  const isHeld = useSliderHand((s) => s.held?.among?.key === key)
  const approved = useStore((s) => {
    const ids = new Set(members.map((one) => one.frameId))
    return s.canvas?.frames.filter((frame) => ids.has(frame.id) && isApproved(frame.approval)).length ?? 0
  })
  const count = members.length
  const frameId = members[0]!.frameId

  /* a frame that leaves the row under the hand shows what is saved, and the line above the bar counts one less */
  const had = useRef(members)
  useLayoutEffect(() => {
    const gone = had.current.filter((one) => !members.some((member) => member.frameId === one.frameId))
    had.current = members
    if (!isHeld) return
    if (gone.length) giveSlidersBack(gone.map((one) => ({ frameId: one.frameId, variable })))
    holdInHand({ frameId, variable, name, among: { key, count, approved } })
  }, [isHeld, members, frameId, variable, name, key, count, approved])

  return useMemo(() => {
    const pulls = (text: string) => targetsOf(members, variable, name).map((target) => ({ ...target, text }))
    return {
      onShow: (text: string) => {
        holdInHand({ frameId, variable, name, among: { key, count, approved } })
        showSliders(pulls(text))
      },
      onKeep: (text: string) => {
        handIsFree()
        void keepSliders(pulls(text), by)
      },
      onKeepSoon: (text: string) => keepSlidersSoon(pulls(text), by),
      onLeave: keepSlidersNow,
      onGiveBack: () => {
        handIsFree()
        giveSlidersBack(targetsOf(members, variable, name))
      },
    }
  }, [members, frameId, variable, name, key, count, approved, by])
}

const targetsOf = (members: readonly Member[], variable: string, name: string) =>
  members.map(({ frameId }) => ({ frameId, variable, name }))
