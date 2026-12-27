import { forwardRef, useLayoutEffect, useRef, type ComponentProps, type ReactNode } from 'react'
import type { Who } from '../../lib/presence'
import { cn } from '@/lib/utils'
import { Pressable } from '../ui/pressable'
import { Tag } from '../ui/tag'
import { Tooltip } from '../ui/tooltip'

/* The three pieces a number is pulled with: its line, the square that stands at
   the value, and the tick where the agent had left it. */

const SQUARE_PX = 11
/** Where the square starts at `place` (0 to 1). It is whole at both ends of the line, and the tick goes by
 *  the same measure, so the two meet at the same value. No transform: half a pixel of one blurs a thin edge. */
const startAt = (place: number, shift = 0) => `calc(${place} * (100% - ${SQUARE_PX}px) + ${shift}px)`
/** The point of the line that a value stands on: the middle of its square. */
export const middleAt = (place: number) => startAt(place, SQUARE_PX / 2)

/** 2px, in ink up to the value at `place`, in a box as tall as what is caught on it. */
export function SliderLine({ place, children }: { place: number; children: ReactNode }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[19px] h-[22px]">
      <div data-tune-line="" className="absolute inset-x-0 top-2.5 h-0.5 bg-edge">
        <div className="h-full bg-ink" style={{ width: middleAt(place) }} />
      </div>
      {children}
    </div>
  )
}

const FILL: Record<Who, string> = { you: 'bg-you', agent: 'bg-life', others: 'bg-others' }

/** The square of a slider, in the colour of who set the value: white while it is as the agent left it. It is
 *  what has the focus of the row, and `says` who set it, under the pointer. */
export const SliderSquare = forwardRef<
  HTMLSpanElement,
  ComponentProps<'span'> & { place: number; who: Who | null; says: string; pulled: boolean; off: boolean }
>(function SliderSquare({ place, who, says, pulled, off, className, onFocus, ...props }, ref) {
  return (
    <Tooltip label={says} side="bottom" disabled={off || pulled}>
      <span
        ref={ref}
        role="slider"
        data-tune-square={who ?? 'left'}
        className={cn(
          'pointer-events-auto absolute top-[5px] z-10 size-[11px] border border-on-mark forced-color-adjust-none',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
          who ? FILL[who] : 'bg-white',
          off
            ? ''
            : pulled
              ? 'shadow-[0_0_0_2px_var(--ink)]'
              : 'group-[:hover:not(:has([data-tune-tick]:hover,input))]/tune:shadow-[0_0_0_2px_var(--ink)]',
          className,
        )}
        style={{ left: startAt(place) }}
        onFocus={(event) => {
          onFocus?.(event)
          /* the words are for the pointer: on the focus they would hide the value of the next row at each key */
          event.preventDefault()
        }}
        {...props}
      />
    </Tooltip>
  )
})

/** The value an agent would like, where it would stand. Nobody pulls it: the square of the row lies over it. */
export function SliderWish({ place }: { place: number }) {
  return (
    <span
      aria-hidden
      data-tune-wish=""
      className="absolute top-[5px] size-[11px] border border-on-mark bg-life forced-color-adjust-none"
      style={{ left: startAt(place) }}
    />
  )
}

/** Where the agent had left the value: 1px, caught from 6px around. */
export function SliderTick({
  place,
  says,
  off,
  onBack,
  onGone,
}: {
  place: number
  says: string
  off: boolean
  onBack: () => void
  /** it goes away with the focus on it */
  onGone: () => void
}) {
  const button = useRef<HTMLButtonElement>(null)
  const gone = useRef(onGone)
  useLayoutEffect(() => {
    gone.current = onGone
  })
  useLayoutEffect(() => {
    const el = button.current
    return () => {
      if (el && document.activeElement === el) gone.current()
    }
  }, [])
  return (
    <Tooltip label={says} side="bottom" sideOffset={3} disabled={off}>
      <Pressable
        ref={button}
        data-tune-tick=""
        aria-label={says}
        aria-disabled={off || undefined}
        focus="ring"
        layout="inline"
        className="pointer-events-auto absolute top-0 h-[22px] w-[13px] cursor-[inherit] justify-center focus-visible:-outline-offset-2"
        style={{ left: startAt(place, -1) }}
        onClick={off ? undefined : onBack}
      >
        <span aria-hidden className="h-2.5 w-px bg-ink" />
      </Pressable>
    </Tooltip>
  )
}

const HAND_GAP_PX = 6

/** The name of somebody else whose hand is on the square, on the side that has more room. It lies on the
 *  line, so nothing in the row moves when it comes and goes. */
export function SliderHand({ place, who, name }: { place: number; who: Who; name: string }) {
  const isBefore = place > 0.5
  const beside = startAt(isBefore ? 1 - place : place, SQUARE_PX + HAND_GAP_PX)
  return (
    <span
      aria-hidden
      data-tune-hand=""
      className={cn('absolute top-0.5 flex', isBefore && 'justify-end')}
      style={isBefore ? { left: 0, right: beside } : { left: beside, right: 0 }}
    >
      <Tag tone={who} className="min-w-0">
        <span className="truncate">{name}</span>
      </Tag>
    </span>
  )
}
