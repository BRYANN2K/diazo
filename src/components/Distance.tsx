import { formatDistance, lineLength, type MeasureLine } from '@/lib/measure'
import { Tag } from './ui/tag'

/* in screen px at every zoom */
const HAIRLINE = 'calc(1px / var(--zoom, 1))'
const END_PX = 11
const END = `calc(${END_PX}px / var(--zoom, 1))`
/* the label stands beside the line, clear of its two ends */
const LABEL_GAP_PX = END_PX / 2 + 2

/** A distance in the Stage's world, or in a frame that sits there: its line, a short
 *  stroke at each end, and how long it is beside it. */
export function Distance({ line, turned = 0 }: { line: MeasureLine; turned?: number }) {
  const { axis, from, to, at } = line
  const isLevel = axis === 'x'
  const length = lineLength(line)
  /* and upright in a turned frame */
  const label = isLevel ? `translate(-50%, calc(-100% - ${LABEL_GAP_PX}px))` : `translate(${LABEL_GAP_PX}px, -50%)`
  return (
    <>
      <div
        data-measure-line={axis}
        className="absolute bg-trace"
        style={
          isLevel
            ? { left: from, top: at, width: length, height: HAIRLINE }
            : { left: at, top: from, width: HAIRLINE, height: length }
        }
      />
      {(['from', 'to'] as const).map((end) => (
        <div
          key={end}
          data-measure-end=""
          className="absolute bg-trace"
          /* inside the distance, and its middle on the middle of the line */
          style={{
            left: isLevel ? line[end] : at,
            top: isLevel ? at : line[end],
            width: isLevel ? HAIRLINE : END,
            height: isLevel ? END : HAIRLINE,
            transform: isLevel
              ? `translate(${end === 'to' ? '-100%' : '0'}, calc((${HAIRLINE} - 100%) / 2))`
              : `translate(calc((${HAIRLINE} - 100%) / 2), ${end === 'to' ? '-100%' : '0'})`,
          }}
        />
      ))}
      <div
        className="absolute origin-top-left scale-[calc(1/var(--zoom,1))]"
        style={{ left: isLevel ? (from + to) / 2 : at, top: isLevel ? at : (from + to) / 2 }}
      >
        <Tag
          tone="trace"
          data-measure-distance={axis}
          className="absolute top-0 left-0"
          style={{ transform: `${label} rotate(${-turned}deg)` }}
        >
          {formatDistance(length)}
        </Tag>
      </div>
    </>
  )
}
