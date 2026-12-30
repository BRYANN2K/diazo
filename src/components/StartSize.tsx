import { rotateVector } from '../../shared/frameRotation'
import type { ResolvedTheme } from '../lib/theme'
import { DashedLine } from './DashedLine'

interface Box {
  x: number
  y: number
  width: number
  height: number
}

const centreOf = (box: Box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })

/** The size a thing had when one took its corner, as a dashed line, until one lets go. It is
 *  drawn in the box the thing has now, which turns with it. What of the line is over the thing
 *  itself takes the colour for the thing; the rest keeps the one for what is behind it. */
export function StartSize({
  from,
  now,
  rotation,
  ground,
}: {
  from: Box
  now: Box
  /** the turn of both, in degrees */
  rotation: number
  /** the thing's own background; undefined when what is behind shows through it */
  ground?: ResolvedTheme
}) {
  if (from.width === now.width && from.height === now.height) return null
  const [was, is] = [centreOf(from), centreOf(now)]
  const moved = rotateVector({ x: was.x - is.x, y: was.y - is.y }, -rotation)
  const place = {
    left: moved.x + (now.width - from.width) / 2,
    top: moved.y + (now.height - from.height) / 2,
    width: from.width,
    height: from.height,
  }
  const line = (
    <div className="absolute" style={place}>
      <DashedLine data-start-size="" stroke="var(--trace)" gap="var(--trace-gap)" dash={[4, 3]} />
    </div>
  )
  /* a hole where the thing is, in a box that holds all there is around it */
  const far = 1e6
  const hole = `polygon(evenodd, ${-far}px ${-far}px, ${far}px ${-far}px, ${far}px ${far}px, ${-far}px ${far}px, ${-far}px ${-far}px, 0 0, 100% 0, 100% 100%, 0 100%, 0 0)`
  return (
    <div className="pointer-events-none absolute inset-0">
      <div className="absolute inset-0" style={{ clipPath: hole }}>
        {line}
      </div>
      <div className="absolute inset-0 overflow-clip" data-backdrop={ground}>
        {line}
      </div>
    </div>
  )
}
