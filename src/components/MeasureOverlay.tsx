import { useEffect, useState } from 'react'
import { frameDesignPoint, rotatedBounds } from '../../shared/frameRotation'
import type { Frame } from '../../shared/types'
import { backdropTone, coversFrame } from '@/lib/backdrop'
import { clientToWorld, frameAtPoint } from '@/lib/commentMove'
import { isCanvasElement } from '@/lib/drawing'
import { measureElement } from '@/lib/frameBridge'
import { lineLength, measureBetween, type MeasureLine, type Measurement, type MeasureRect } from '@/lib/measure'
import { measurePointer, useMeasureKey, type MeasurePointer } from '@/lib/measureKey'
import { boundsOf } from '@/lib/rulers'
import { pickedSelectors, useStore } from '@/lib/store'
import type { ResolvedTheme } from '@/lib/theme'
import { DashedLine } from './DashedLine'
import { Distance } from './Distance'

/* how far past its frame's edge a picked element's grips can be pointed at, in screen px */
const GRIP_REACH = 12

const HAIRLINE = 'calc(1px / var(--zoom, 1))'

interface Shown {
  /** the frame whose design px the measurement is in; the world's when null */
  within: Pick<Frame, 'x' | 'y' | 'width' | 'height' | 'rotation'> | null
  measurement: Measurement
  /** the frame one measures to, which gets a dashed line */
  to: Pick<Frame, 'x' | 'y' | 'width' | 'height' | 'rotation'> | null
  /** what it is drawn on, when that is not the page */
  backdrop?: ResolvedTheme
}

function placeOf({ x, y, width, height, rotation }: Pick<Frame, 'x' | 'y' | 'width' | 'height' | 'rotation'>) {
  return { left: x, top: y, width, height, transform: rotation ? `rotate(${rotation}deg)` : undefined }
}

function frameBounds(frame: Frame): MeasureRect {
  return rotatedBounds(frame, frame.rotation ?? 0)
}

/* the picked elements are measured, as one box, to what the pointer is over
   in their frame, or to the box around them when that is one of them or
   nothing. Away from their frame the frames are measured instead. */
async function measureElementAt(world: { x: number; y: number }): Promise<Shown | null> {
  const s = useStore.getState()
  const picked = s.selectedElement
  const frame = picked && s.canvas?.frames.find((f) => f.id === picked.frameId)
  if (!picked || !frame) return null
  const at = frameDesignPoint(world, frame)
  const reach = GRIP_REACH / s.viewport.zoom
  if (at.x < -reach || at.y < -reach || at.x > frame.width + reach || at.y > frame.height + reach)
    return measureFramesAt(world)
  const reply = await measureElement(frame.id, picked.selector, at, pickedSelectors(s))
  const selection = reply && boundsOf(reply.rects)
  if (!reply || !selection) return null
  const target = reply.over ?? reply.parent
  return {
    within: frame,
    measurement: measureBetween(selection, target),
    to: coversFrame(target, frame) ? frame : null,
    backdrop: backdropTone(reply.backdrop, {
      seeThrough: isCanvasElement(frame.html),
      box: selection,
      frame,
    }),
  }
}

/* selected frames are measured, as one box, to another frame under the pointer */
function measureFramesAt(world: { x: number; y: number }): Shown | null {
  const s = useStore.getState()
  if (!s.canvas) return null
  const over = frameAtPoint(s.canvas, s.activePageId, world)
  if (!over || s.selectedIds.includes(over.id)) return null
  const selection = boundsOf(s.canvas.frames.filter((f) => s.selectedIds.includes(f.id) && !f.hidden).map(frameBounds))
  return selection && { within: null, measurement: measureBetween(selection, frameBounds(over)), to: over }
}

function measureAt(pointer: MeasurePointer | null): Promise<Shown | null> | Shown | null {
  if (!pointer || pointer.pressed || !pointer.onCanvas) return null
  const world = clientToWorld(pointer.x, pointer.y)
  return useStore.getState().selectedElement ? measureElementAt(world) : measureFramesAt(world)
}

/** The dashed extension of an edge that does not reach the line of a distance. */
function Guide({ line }: { line: MeasureLine }) {
  const length = lineLength(line)
  return (
    <div
      data-measure-guide=""
      className="absolute border-dashed border-trace"
      style={
        line.axis === 'x'
          ? { left: line.from, top: line.at, width: length, borderTopWidth: HAIRLINE }
          : { left: line.at, top: line.from, height: length, borderLeftWidth: HAIRLINE }
      }
    />
  )
}

function Measuring() {
  const [shown, setShown] = useState<Shown | null>(null)
  useEffect(() => {
    let request = 0
    let queued = 0
    async function read() {
      queued = 0
      request += 1
      const mine = request
      const next = await measureAt(measurePointer())
      /* a later reading is already on its way */
      if (mine !== request) return
      /* the same reading again keeps what is drawn */
      setShown((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next))
    }
    /* at most one reading a frame, however fast the pointer or the store moves */
    const queue = () => {
      queued ||= requestAnimationFrame(() => void read())
    }
    queue()
    const pointerEvents = ['pointermove', 'pointerdown', 'pointerup'] as const
    for (const type of pointerEvents) window.addEventListener(type, queue, { passive: true, capture: true })
    document.documentElement.addEventListener('pointerleave', queue)
    /* the selection, a frame's box or its document, or the camera changed
       under a still pointer; presence and the rest of the store do not count */
    const unsubscribe = useStore.subscribe((s, was) => {
      if (
        s.canvas !== was.canvas ||
        s.viewport !== was.viewport ||
        s.selectedIds !== was.selectedIds ||
        s.selectedElement !== was.selectedElement ||
        s.selectedElements !== was.selectedElements
      )
        queue()
    })
    return () => {
      request += 1
      cancelAnimationFrame(queued)
      for (const type of pointerEvents) window.removeEventListener(type, queue, { capture: true })
      document.documentElement.removeEventListener('pointerleave', queue)
      unsubscribe()
    }
  }, [])

  if (!shown) return null
  const { within, measurement, to, backdrop } = shown
  return (
    <>
      {to && (
        <div data-measure-to="" className="pointer-events-none absolute z-10" style={placeOf(to)}>
          <DashedLine stroke="var(--trace)" gap="var(--trace-gap)" dash={[4, 3]} />
        </div>
      )}
      <div
        data-measure=""
        data-backdrop={backdrop}
        className="pointer-events-none absolute z-10"
        style={within ? placeOf(within) : { left: 0, top: 0 }}
      >
        {measurement.guides.map((line, i) => (
          <Guide key={`guide-${i}`} line={line} />
        ))}
        {measurement.lines.map((line, i) => (
          <Distance key={`line-${i}`} line={line} turned={within?.rotation ?? 0} />
        ))}
      </div>
    </>
  )
}

/** While ⌥ is held with something selected, the distances from the selection
 *  to what the pointer is over, as Figma draws them: lines, each labelled
 *  with its length. Lives in the Stage's world. */
export function MeasureOverlay() {
  const held = useMeasureKey()
  const armed = useStore((s) => held && s.tool === 'select' && !s.panMode && s.selectedIds.length > 0)
  return armed ? <Measuring /> : null
}
