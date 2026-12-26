import type { CSSProperties } from 'react'
import { RESIZE_CORNERS, handleAnchor } from '../lib/elementResize'
import { squareShift } from '../lib/pickSquare'
import { WHO_COLOR, type Who } from '../lib/presence'
import { cn } from '../lib/utils'

/** The colour of the squares inside: `pick-square` reads it. */
export const squareColor = (who: Who) => ({ '--pick': WHO_COLOR[who] }) as CSSProperties

/** The four squares of a frame that somebody else holds. They only say who:
 *  everybody sees them, with every tool, and nobody can pull them. */
export function HolderSquares({ who }: { who: Who }) {
  return (
    <div
      aria-hidden
      data-holder-squares={who}
      className="pointer-events-none absolute inset-0 z-[5]"
      style={squareColor(who)}
    >
      {RESIZE_CORNERS.map((corner) => {
        const { x, y } = handleAnchor(corner)
        return (
          <div
            key={corner}
            className="pick-square absolute"
            style={{
              left: `${x * 100}%`,
              top: `${y * 100}%`,
              transform: `translate(-50%, -50%) ${squareShift({ x, y })}`,
            }}
          />
        )
      })}
    </div>
  )
}

/** The line round a frame that somebody holds. */
export function HeldLine({ className, ...props }: React.ComponentProps<'div'>) {
  return <div className={cn('trace-line pointer-events-none absolute inset-0', className)} {...props} />
}
