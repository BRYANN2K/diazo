import { useContext, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { frameWorldPoint, type TurnedRect } from '../../../shared/frameRotation'
import { TOOL_LINE } from '../../lib/editorShell'
import type { Point } from '../../lib/gripPath'
import { labelAt, LABEL_AIR } from '../../lib/gripPlace'
import { stageRoom } from '../../lib/stageRoom'
import { useStore } from '../../lib/store'
import { FrameLabelLayer } from '../FrameLabelLayer'

/** The name and the value of a slider beside its square: over it, or under it where there is no room. It is
 *  always whole between the columns, and never on the black line above the bar. */
export function GripLabel({ frame, at, name, value }: { frame: TurnedRect; at: Point; name: string; value: string }) {
  const layer = useContext(FrameLabelLayer)
  const label = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const place = () => {
      const el = label.current
      if (!el) return
      const { x, y, zoom } = useStore.getState().viewport
      const all = stageRoom()
      const room = { ...all, height: all.height - TOOL_LINE }
      el.style.maxWidth = `${room.width - 2 * LABEL_AIR}px`
      const world = frameWorldPoint(at, frame)
      const start = labelAt({ x: x + world.x * zoom, y: y + world.y * zoom }, el.getBoundingClientRect(), room)
      el.style.transform = `translate(${Math.round(start.x)}px, ${Math.round(start.y)}px)`
    }
    place()
    /* the camera moves without React */
    return useStore.subscribe((now, was) => {
      if (now.viewport !== was.viewport) place()
    })
  })
  if (!layer) return null
  return createPortal(
    <div
      ref={label}
      aria-hidden
      data-grip-label=""
      className="on-black pointer-events-none absolute top-0 left-0 flex h-6 items-center gap-1.5 rounded-tag px-2 text-body whitespace-nowrap text-ink"
    >
      <span className="min-w-0 truncate">{name}</span>
      <span className="flex-none tabular-nums">{value}</span>
    </div>,
    layer,
  )
}
