import { MARK_ELLIPSES, MARK_SIDE, ellipseTurn } from '@/lib/diazoMark'
import { cn } from '@/lib/utils'

/** The six ellipses of the ring, for an svg whose box starts with the 24 by 24 of the mark. */
export function MarkRing() {
  return MARK_ELLIPSES.map((ellipse) => (
    <ellipse
      key={ellipse.turn}
      cx={ellipse.cx}
      cy={ellipse.cy}
      rx={ellipse.rx}
      ry={ellipse.ry}
      transform={ellipseTurn(ellipse)}
    />
  ))
}

/** Diazo's mark, in ink. Size it with a `size-` class or `size`. */
export function Logo({ className = 'size-[30px]', size }: { className?: string; size?: number }) {
  /* null, not undefined: DiazoMark's own size would win over the size class */
  return <DiazoMark className={cn('text-ink', className)} size={size ?? null} />
}

/** The bare mark in the colour of the text around it, on its baseline by
 *  default. `size` is its side in px, 16 at least or the ring cannot be read,
 *  or `null` to leave it to a `size-` class. It says nothing to a screen
 *  reader: the button or the link around it has the name. */
export function DiazoMark({
  size = 16,
  className = 'mr-px inline-block align-[-2px]',
}: {
  size?: number | null
  className?: string
}) {
  return (
    <svg
      className={className}
      /* inline so Button's descendant-svg rule (16px unless a size- class) cannot override it */
      style={size === null ? undefined : { width: size, height: size }}
      viewBox={`0 0 ${MARK_SIDE} ${MARK_SIDE}`}
      fill="currentColor"
      data-mark="diazo"
      aria-hidden
    >
      <MarkRing />
    </svg>
  )
}
