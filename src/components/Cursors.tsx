import { memo } from 'react'
import { rotatedBounds } from '../../shared/frameRotation'
import type { Frame } from '../../shared/types'
import { draftedFrames } from '../lib/frameRuns'
import { usePageCanvas } from '../lib/pages'
import { useStore } from '../lib/store'
import { getIdentity } from '../lib/identity'
import { JellyGlyph } from './abyss/JellyGlyph'
import { cn } from '../lib/utils'

/* Counter-scaling comes from the `--zoom` CSS variable, so viewport changes
   never re-render these components. */
const at = (x: number, y: number) => ({
  transform: `translate(${x}px, ${y}px) scale(calc(1 / var(--zoom, 1)))`,
})

const CURSOR = 'pointer-events-none absolute z-30 origin-top-left [transition:transform_0.06s_linear]'
const TAG = 'absolute whitespace-nowrap rounded-[7px] px-[7px] py-1 text-[11px] leading-none font-medium'

function PersonCursor({ name, color, x, y }: { name: string; color: string; x: number; y: number }) {
  return (
    <div data-cursor="person" className={CURSOR} style={at(x, y)}>
      {/* the arrow's tip is 5, 3.5 into its 24-unit box: the margins put it on the spot */}
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        className="-mt-[2.625px] -ml-[3.75px] block [filter:drop-shadow(0_2px_4px_rgb(0_0_0/0.35))]"
      >
        <path d="M5 3.5l13.5 6.4-6 1.9-2.1 6z" fill={color} stroke="#fff" strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
      <span className={cn(TAG, 'left-3 top-[13px] text-white')} style={{ background: color }}>
        {name}
      </span>
    </div>
  )
}

/** Where an agent stands while it draws a frame: just off its right edge, a
 *  little under the middle of its first screen. */
function besideFrame(frame: Frame): { x: number; y: number } {
  const box = rotatedBounds(frame, frame.rotation ?? 0)
  return { x: box.x + box.width, y: box.y + Math.min(box.width, box.height) * 0.59 }
}

/** An agent has no pointer of its own: it stands beside the frame it draws, a
 *  jellyfish in a small dark tile (dark in both themes), then its name. */
function AgentCursor({ name, frame }: { name: string; frame: Frame }) {
  const { x, y } = besideFrame(frame)
  return (
    <div data-cursor="agent" className={CURSOR} style={at(x, y)}>
      <div className="absolute left-[5px] top-0 flex">
        <JellyGlyph
          size={20}
          palette="dark"
          className="dark rounded-[7px]! bg-paper/85 shadow-[0_0_0_1px_color-mix(in_srgb,var(--life)_50%,transparent),0_0_16px_color-mix(in_srgb,var(--life)_40%,transparent)]"
        />
        <span className={cn(TAG, 'left-6 top-0.5 bg-life text-on-ink')}>{name}</span>
      </div>
    </div>
  )
}

export const Cursors = memo(function Cursors() {
  const cursors = useStore((s) => s.cursors)
  const presences = useStore((s) => s.presences)
  const peerViewports = useStore((s) => s.peerViewports)
  const activePageId = useStore((s) => s.activePageId)
  const frames = usePageCanvas()?.frames
  const drafted = useStore(draftedFrames)
  const me = getIdentity().clientId

  return (
    <>
      {drafted.map(({ frameId, agent }) => {
        const frame = frames?.find((f) => f.id === frameId && !f.hidden)
        return frame ? <AgentCursor key={frameId} name={agent} frame={frame} /> : null
      })}
      {Object.entries(cursors).map(([clientId, pos]) => {
        if (clientId === me) return null
        const p = presences[clientId]
        const pageId = peerViewports[clientId]?.pageId
        if (!p || (pageId && pageId !== activePageId)) return null
        return <PersonCursor key={clientId} name={p.name} color={p.color} x={pos.x} y={pos.y} />
      })}
    </>
  )
})
