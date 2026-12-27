import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react'
import { frameWorldPoint, rotateVector } from '../../shared/frameRotation'
import type { Frame } from '../../shared/types'
import { besideRoom, boxRound } from '../lib/besidePlace'
import { barShift, turnedWidth } from '../lib/elementBarPlace'
import { useOpenShell } from '../lib/stageRoom'
import { useStore } from '../lib/store'
import { cn } from '@/lib/utils'
import { Button } from './ui/button'
import { Tooltip } from './ui/tooltip'

/* screen px between the thing and what stands over it. Over a selection wearing its
   grips, clear of the rotate zones outside the top corners, which reach 25px above */
const GAP = 8
const GAP_CLEAR = 30

const Folded = createContext(false)

interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/**
 * What stands over an element of a frame: its small bar, or the box of a comment. It keeps
 * its size at every zoom. In the shell of a computer it stays between the columns and under
 * the heads (elementBarPlace.ts), written straight into its style on each step of the
 * camera, as the Stage does for the world. Where the bar (`data-element-bar`) is wider than
 * the room there is, its words go and its glyphs stay.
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
  const [folded, setFolded] = useState(false)
  /** the bar with its words, measured once for the words it has */
  const whole = useRef<{ words: string | null; width: number }>({ words: null, width: 0 })
  const size = useRef({ width: 0, height: 0 })
  const turn = frame.rotation ?? 0
  const roomNow = () => shell && besideRoom(shell, { width: window.innerWidth, height: window.innerHeight })
  const wide = () => {
    const room = roomNow()
    return room ? room.view.right - room.view.left : Infinity
  }

  function measure() {
    const box = boxRef.current
    if (!box) return
    const bar = box.querySelector<HTMLElement>('[data-element-bar]')
    if (bar && whole.current.words !== bar.textContent) {
      const wasFolded = box.hasAttribute('data-folded')
      box.removeAttribute('data-folded')
      bar.style.width = 'max-content'
      whole.current = { words: bar.textContent, width: bar.offsetWidth }
      bar.style.width = ''
      if (wasFolded) box.setAttribute('data-folded', '')
    }
    size.current = { width: box.offsetWidth, height: box.offsetHeight }
    setFolded(!!bar && turnedWidth(whole.current.width, bar.offsetHeight, turn) > wide())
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
    // eslint-disable-next-line react/set-state-in-effect -- folds after measuring the DOM, before paint
    measure()
    place()
  })
  useEffect(() => {
    const off = useStore.subscribe((s, before) => {
      if (s.viewport !== before.viewport) latest.current.place()
    })
    /* a letter in the box of a comment, the code that comes, a font that lands */
    const sizes = new ResizeObserver(() => {
      if (!boxRef.current?.hasAttribute('data-folded')) whole.current.words = null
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
      data-folded={folded ? '' : undefined}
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
      <Folded.Provider value={folded}>{children}</Folded.Provider>
    </div>
  )
}

/** One command of the small bar: a glyph and its words. Folded, the glyph alone, with the
 *  words in a tip and for a screen reader. */
export function ElementBarButton({
  words,
  name,
  children,
  ...props
}: Omit<ComponentProps<typeof Button>, 'name'> & {
  words: string
  /** what a screen reader and the tip say, when the words are too short for it */
  name?: string
}) {
  const folded = useContext(Folded)
  return (
    <Tooltip label={name ?? words} disabled={!folded}>
      <Button variant="ghost" className="px-2 text-ink" aria-label={name} {...props}>
        {children} <span className="in-data-folded:sr-only">{words}</span>
      </Button>
    </Tooltip>
  )
}
