import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { ShortcutLabel } from './editor/EditorBar'
import { Button } from './ui/button'
import { Tooltip } from './ui/tooltip'

/* The look that the two bars over an element share: its commands (ElementTools) and, while
   one writes, the format of its text (TextFormatToolbar). Where they stand is ElementBar. */

/** 36px tall on paper, with the shadow of a menu. */
export function SmallBar({ label, className, ...props }: ComponentProps<'div'> & { label: string }) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn('glass-strong flex h-9 w-max items-center gap-0.5 rounded-menu p-1', className)}
      {...props}
    />
  )
}

/** The thin line that sets a part of it apart. */
export function SmallBarLine() {
  return <span aria-hidden className="mx-0.5 h-5 w-px flex-none bg-line" />
}

type GlyphProps = Omit<ComponentProps<typeof Button>, 'variant' | 'size' | 'aria-label'> & { 'aria-label': string }

/** A glyph of 16px on 28px, also on a phone. It has fill 2 while it is on, or while what it
 *  opens is open. */
export function SmallBarGlyph({ className, ...props }: GlyphProps) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className={cn('size-7 aria-expanded:bg-fill-2 aria-pressed:bg-fill-2', className)}
      {...props}
    />
  )
}

/** The same with its name in a tip, and its key when it has one. */
export function SmallBarButton({
  name,
  keys,
  ...props
}: Omit<GlyphProps, 'name' | 'aria-label'> & { name: string; keys?: string }) {
  return (
    <Tooltip label={<ShortcutLabel label={name} keys={keys} />}>
      <SmallBarGlyph aria-label={name} aria-keyshortcuts={keys} {...props} />
    </Tooltip>
  )
}
