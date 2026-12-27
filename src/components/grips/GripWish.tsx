import { useEffect, useState } from 'react'
import { shownValue, type NumberSlider, type SliderAsk } from '../../../shared/sliders'
import type { Frame } from '../../../shared/types'
import { tryGrip, type GripShape } from '../../lib/frameBridge'
import { pathOf, staysWithin, type Point } from '../../lib/gripPath'
import { NEAR_PX } from '../../lib/gripPull'
import { useT } from '../../lib/i18n'
import { useStore } from '../../lib/store'
import { LeftOutline, px } from './FrameGrips'
import { GripLabel } from './GripLabel'

interface Wished {
  at: Point
  outline: GripShape | null
  /** where it can go, to know whether it has a path at this zoom */
  places: ReturnType<typeof pathOf>
}

/** Where the thing would go if one said yes to an agent: a cyan square on its path, its outline there, and
 *  "Time 16:00 ?". Nobody pulls it. A thing without a path has none. */
export function GripWish({
  frame,
  slider,
  ask,
  backdrop,
  isQuiet,
}: {
  frame: Frame
  slider: NumberSlider
  ask: SliderAsk
  backdrop: 'light' | 'dark' | undefined
  /** the label of one's own square shows, or one pulls: this one steps back */
  isQuiet: boolean
}) {
  const t = useT()
  const [wished, setWished] = useState<Wished | null>(null)
  const { variable, min, max, name } = slider
  const { text } = ask
  /* the frame says where the thing would be: once for each question, and again when the frame has changed */
  useEffect(() => {
    let isOver = false
    const ends = [text, String(min), String(max), String((min + max) / 2)]
    void tryGrip(frame.id, variable, ends, text).then((trial) => {
      if (isOver) return
      const at = trial?.places.find(({ value }) => Number(value) === Number(text))
      setWished(at && trial ? { at, outline: trial.outline, places: pathOf(trial.places) } : null)
    })
    return () => {
      isOver = true
    }
  }, [frame.id, frame.html, frame.width, frame.height, variable, min, max, text])
  const hasPath = useStore((s) => !!wished && !staysWithin(wished.places, NEAR_PX / s.viewport.zoom))
  if (!wished || !hasPath) return null
  return (
    <div data-backdrop={backdrop}>
      {wished.outline && <LeftOutline shape={wished.outline} />}
      <div
        data-grip-wish={variable}
        className="absolute box-border border-solid border-on-mark bg-life forced-color-adjust-none"
        style={{
          left: wished.at.x,
          top: wished.at.y,
          width: px(11),
          height: px(11),
          borderWidth: px(1),
          transform: 'translate(-50%, -50%)',
          boxShadow: `0 0 0 ${px(2)} var(--trace)`,
        }}
      />
      {!isQuiet && (
        <GripLabel
          frame={frame}
          at={wished.at}
          name={name}
          value={t('tune.wish', { value: shownValue(slider, text) })}
        />
      )}
    </div>
  )
}
