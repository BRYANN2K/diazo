import { cn } from '../lib/utils'

/** A dashed line of one screen pixel just outside its parent. It is drawn, not
 *  a border: a border comes out at a whole number of pixels, and its dashes
 *  would change with the zoom. `gap` and `radius` are screen pixels too. */
export function DashedLine({
  stroke,
  dash,
  gap = '0px',
  radius = 0,
  className,
  ...marks
}: {
  stroke: string
  dash: [on: number, off: number]
  gap?: string
  radius?: number
  className?: string
} & React.ComponentProps<'svg'>) {
  return (
    <div
      className={cn('pointer-events-none absolute', className)}
      style={{ inset: `calc(-1 * (${gap} + 1px) / var(--zoom, 1))` }}
    >
      <svg aria-hidden {...marks} className="block size-full overflow-visible">
        {/* a stroke is half on each side of its path: the half pixel is given here, since the box of an
            svg is put on whole pixels */}
        <rect
          fill="none"
          stroke={stroke}
          style={{
            x: 'calc(0.5px / var(--zoom, 1))',
            y: 'calc(0.5px / var(--zoom, 1))',
            width: 'calc(100% - 1px / var(--zoom, 1))',
            height: 'calc(100% - 1px / var(--zoom, 1))',
            rx: radius && `calc(${radius + 0.5}px / var(--zoom, 1))`,
            strokeWidth: 'calc(1px / var(--zoom, 1))',
            strokeDasharray: dash.map((length) => `calc(${length}px / var(--zoom, 1))`).join(' '),
          }}
        />
      </svg>
    </div>
  )
}
