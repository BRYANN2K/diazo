import { useEffect, useMemo, useState } from 'react'
import { readingOrder } from '../../shared/frameOrder'
import type { Frame } from '../../shared/types'
import { readSoon, slidersOf, useReadings } from '../lib/frameReadings'
import { shareKey, sharedSliders, type SharedSlider, type TunedFrame } from '../lib/sharedSliders'
import { useSliderHand } from '../lib/sliderHand'
import { useStore } from '../lib/store'

const NONE: readonly SharedSlider[] = []

/** The rows that these frames share. They come once, all together: when the HTML of each frame is here and
 *  has been read. A frame that comes later joins when it is ready, and the others do not wait for it. */
export function useSharedSliders(frames: readonly Frame[]): { rows: readonly SharedSlider[]; hasCome: boolean } {
  const streams = useStore((s) => s.streams)
  const read = useReadings((s) => s.read)
  const [hasCome, setHasCome] = useState(false)
  const free = useMemo(
    () => readingOrder(frames).filter((frame) => !frame.locked && !(frame.id in streams)),
    [frames, streams],
  )
  useEffect(() => readSoon(free.filter((frame) => !frame.htmlDeferred)), [free])

  const here = useMemo(
    () =>
      free.flatMap((frame): TunedFrame[] => {
        const sliders = frame.htmlDeferred ? undefined : slidersOf(read, frame)
        return sliders ? [{ id: frame.id, sliders }] : []
      }),
    [free, read],
  )
  const isWhole = here.length === free.length
  if (isWhole && !hasCome) setHasCome(true)
  const rows = useMemo(() => (hasCome ? sharedSliders(here).rows : NONE), [here, hasCome])
  return { rows: useHeldStill(rows, here), hasCome }
}

/** While the hand pulls a row, the rows stay as they were: the line gets no other ends under the hand, and no
 *  row moves. The frames that go meanwhile leave the row that is pulled, and those that come wait. */
function useHeldStill(rows: readonly SharedSlider[], here: readonly TunedFrame[]): readonly SharedSlider[] {
  const heldKey = useSliderHand((s) => s.held?.among?.key ?? null)
  const [taken, setTaken] = useState<{ key: string; rows: readonly SharedSlider[] } | null>(null)
  if (heldKey !== (taken?.key ?? null)) setTaken(heldKey === null ? null : { key: heldKey, rows })
  return useMemo(() => {
    if (!taken) return rows
    const sliders = new Map(here.map((frame) => [frame.id, frame.sliders]))
    return taken.rows.flatMap((row) => {
      if (row.key !== taken.key) return [row]
      const members = row.members.flatMap(({ frameId }) => {
        const slider = sliders.get(frameId)?.find((one) => shareKey(one) === row.key)
        return slider ? [{ frameId, slider }] : []
      })
      return members.length ? [{ ...row, members }] : []
    })
  }, [rows, here, taken])
}
