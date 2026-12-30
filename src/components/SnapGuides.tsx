import { memo } from 'react'
import { useStore } from '../lib/store'
import { Distance } from './Distance'

/* Alignment guide lines, and how far a moving frame is from what it lines up with, drawn in world coordinates inside the world layer.
   Thickness counter-scales via --zoom (like .remote-cursor) so lines stay
   hairline at any zoom. Only re-renders while a drag is actually snapped. */
export const SnapGuides = memo(function SnapGuides() {
  const guides = useStore((s) => s.snapGuides)
  const distances = useStore((s) => s.snapDistances)
  return (
    <>
      {guides.map((g, i) => (
        <div
          key={i}
          data-snap-guide={g.axis}
          data-backdrop={g.backdrop}
          className={`pointer-events-none absolute z-[25] bg-trace ${
            g.axis === 'v' ? 'w-[calc(1px/var(--zoom,1))]' : 'h-[calc(1px/var(--zoom,1))]'
          }`}
          style={
            g.axis === 'v'
              ? { left: g.at, top: g.from, height: g.to - g.from }
              : { top: g.at, left: g.from, width: g.to - g.from }
          }
        />
      ))}
      {distances.length > 0 && (
        <div data-snap-distances="" className="pointer-events-none absolute top-0 left-0 z-[25]">
          {distances.map((line) => (
            <Distance key={`${line.axis}${line.from}`} line={line} />
          ))}
        </div>
      )}
    </>
  )
})
