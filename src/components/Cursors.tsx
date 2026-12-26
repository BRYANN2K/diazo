import { memo } from 'react'
import { rotatedBounds } from '../../shared/frameRotation'
import type { Frame } from '../../shared/types'
import { draftedFrames } from '../lib/frameRuns'
import { usePageCanvas } from '../lib/pages'
import { useStore } from '../lib/store'
import { useMyself, whoIs, WHO_COLOR, type Who } from '../lib/presence'
import { Tag } from './ui/tag'

/* Counter-scaling comes from the `--zoom` CSS variable, so viewport changes
   never re-render these components. */
const at = (x: number, y: number, gap: number) => ({
  transform: `translate(${x}px, ${y}px) scale(calc(1 / var(--zoom, 1))) translateX(${gap}px)`,
})

/** A 24px arrow with a thin black edge, and the name at its lower right.
 *  `gap` moves both to the right, in screen px. */
function Cursor({ who, name, x, y, gap = 0 }: { who: Who; name: string; x: number; y: number; gap?: number }) {
  return (
    <div
      data-cursor={who === 'agent' ? 'agent' : 'person'}
      data-who={who}
      className="pointer-events-none absolute z-30 origin-top-left forced-color-adjust-none [transition:transform_0.06s_linear]"
      style={at(x, y, gap)}
    >
      {/* the arrow's tip is 5, 3.5 into its box: the margins put it on the spot */}
      <svg width="24" height="24" viewBox="0 0 24 24" className="-mt-[3.5px] -ml-[5px] block">
        <path
          d="M5 3.5l13.5 6.4-6 1.9-2.1 6z"
          fill={WHO_COLOR[who]}
          stroke="var(--on-mark)"
          strokeWidth="1"
          strokeLinejoin="round"
        />
      </svg>
      <Tag tone={who} className="absolute top-[13px] left-3">
        {name}
      </Tag>
    </div>
  )
}

/** Where an agent stands while it draws a frame: just off its right edge, a
 *  little under the middle of its first screen. It has no pointer of its own,
 *  and the app only knows which frame it draws. */
function besideFrame(frame: Frame): { x: number; y: number } {
  const box = rotatedBounds(frame, frame.rotation ?? 0)
  return { x: box.x + box.width, y: box.y + Math.min(box.width, box.height) * 0.59 }
}

/* clear of the frame's line and of its squares */
const BESIDE_PX = 5

function AgentCursor({ name, frame }: { name: string; frame: Frame }) {
  const { x, y } = besideFrame(frame)
  return <Cursor who="agent" name={name} x={x} y={y} gap={BESIDE_PX} />
}

export const Cursors = memo(function Cursors() {
  const cursors = useStore((s) => s.cursors)
  const presences = useStore((s) => s.presences)
  const peerViewports = useStore((s) => s.peerViewports)
  const activePageId = useStore((s) => s.activePageId)
  const frames = usePageCanvas()?.frames
  const drafted = useStore(draftedFrames)
  const me = useMyself()

  return (
    <>
      {drafted.map(({ frameId, agent }) => {
        const frame = frames?.find((f) => f.id === frameId && !f.hidden)
        return frame ? <AgentCursor key={frameId} name={agent} frame={frame} /> : null
      })}
      {Object.entries(cursors).map(([clientId, pos]) => {
        if (clientId === me.clientId) return null
        const p = presences[clientId]
        const pageId = peerViewports[clientId]?.pageId
        if (!p || (pageId && pageId !== activePageId)) return null
        return <Cursor key={clientId} who={whoIs(p, me)} name={p.name} x={pos.x} y={pos.y} />
      })}
    </>
  )
})
