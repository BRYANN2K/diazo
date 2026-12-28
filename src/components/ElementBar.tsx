import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { frameWorldPoint, rotateVector } from '../../shared/frameRotation'
import type { Frame } from '../../shared/types'
import { besideRoom, boxRound } from '../lib/besidePlace'
import { barShift } from '../lib/elementBarPlace'
import { useOpenShell } from '../lib/stageRoom'
import { useStore } from '../lib/store'
import { cn } from '@/lib/utils'

/* screen px between the thing and what stands over it. Over a selection wearing its
   grips, clear of the rotate zones outside the top corners, which reach 25px above */
const GAP = 8
const GAP_CLEAR = 30

interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/**
 * The place of what stands over an element of a frame: its small bar, the bar of its text,
 * or the box of a comment. It keeps its size at every zoom. In the shell of a computer it
 * stays between the columns and under the heads (elementBarPlace.ts), written straight into
 * its style on each step of the camera, as the Stage does for the world.
 */
export function ElementBar({
  frame,
  at,
  thing,
  clear,
  children,
}: {
  frame: Frame
  /** the point it hangs from, and the thing itself, in px of the frame */
  at: { x: number; y: number }
  thing: Rect
  /** the thing wears its grips */
  clear: boolean
  children: ReactNode
}) {
  const boxRef = useRef<HTMLDivElement>(null)
  const shell = useOpenShell((s) => s.shell)
  const size = useRef({ width: 0, height: 0 })
  const turn = frame.rotation ?? 0
  const roomNow = () => shell && besideRoom(shell, { width: window.innerWidth, height: window.innerHeight })
  const wide = () => {
    const room = roomNow()
    return room ? room.view.right - room.view.left : Infinity
  }

  function measure() {
    const box = boxRef.current
    if (box) size.current = { width: box.offsetWidth, height: box.offsetHeight }
  }

  function place() {
    const box = boxRef.current
    if (!box) return
    const room = roomNow()
    if (!room) {
      box.style.translate = ''
      return
    }
    const { viewport } = useStore.getState()
    const onScreen = (x: number, y: number) => {
      const world = frameWorldPoint({ x, y }, frame)
      return { x: world.x * viewport.zoom + viewport.x, y: world.y * viewport.zoom + viewport.y }
    }
    const right = thing.x + thing.width
    const bottom = thing.y + thing.height
    const shift = barShift(
      {
        ...size.current,
        at: onScreen(at.x, at.y),
        thing: boxRound([thing.x, right].flatMap((x) => [thing.y, bottom].map((y) => onScreen(x, y))))!,
        drop: Math.max(0, bottom - at.y) * viewport.zoom,
        gap: clear ? GAP_CLEAR : GAP,
        turn,
      },
      room,
    )
    /* the bar lies in the frame: in its px, along its sides */
    const { x, y } = rotateVector(shift, -turn)
    box.style.translate = x || y ? `${x / viewport.zoom}px ${y / viewport.zoom}px` : ''
  }

  const latest = useRef({ measure, place })
  useLayoutEffect(() => {
    latest.current = { measure, place }
    measure()
    place()
  })
  useEffect(() => {
    const off = useStore.subscribe((s, before) => {
      if (s.viewport !== before.viewport) latest.current.place()
    })
    /* a letter in the box of a comment, the code that comes, a font that lands */
    const sizes = new ResizeObserver(() => {
      latest.current.measure()
      latest.current.place()
    })
    if (boxRef.current) sizes.observe(boxRef.current)
    return () => {
      off()
      sizes.disconnect()
    }
  }, [])

  return (
    <div
      ref={boxRef}
      className={cn(
        'pointer-events-auto absolute z-[7] origin-top-left',
        clear
          ? '[transform:scale(calc(1/var(--zoom,1)))_translateY(calc(-100%_-_30px))]'
          : '[transform:scale(calc(1/var(--zoom,1)))_translateY(calc(-100%_-_8px))]',
      )}
      style={{
        left: at.x,
        top: at.y,
        ...(shell ? { '--element-bar-room': `${wide()}px` } : null),
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  )
}
