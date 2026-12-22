import { cn } from '@/lib/utils'
import { AsciiJellyfish } from './AsciiJellyfish'
import type { JellyPaletteName } from './jellyField'

export type JellyGlyphSize = 18 | 20 | 24 | 32 | 44

export interface JellyGlyphProps {
  /** the tile's side in px: 18 / 24 in a row or a chip, 20 on the agent's
   *  cursor, 32 in a task card, 44 alone (24) */
  size?: JellyGlyphSize
  /** what assistive tech reads, e.g. "Diazo is working"; without it the
   *  glyph is decorative and the text beside it carries the state */
  label?: string
  /** force a palette, for a tile that keeps its colours in both themes */
  palette?: JellyPaletteName
  className?: string
}

/**
 * The agent's "working" indicator: one mini jellyfish of dots pulsing in a
 * small tile with a faint life ring. Show it only while an agent works (a task
 * card, the agent's cursor, its avatar), never as decoration. Under reduced
 * motion it is a still frame.
 */
export function JellyGlyph({ size = 24, label, palette, className }: JellyGlyphProps) {
  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-slot="jelly-glyph"
      className={cn(
        'relative inline-flex flex-none overflow-hidden bg-life-tile shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--life)_30%,transparent)]',
        className,
      )}
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.3) }}
    >
      <AsciiJellyfish variant="mini" palette={palette} />
    </span>
  )
}
