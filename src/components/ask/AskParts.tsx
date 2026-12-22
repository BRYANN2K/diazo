import type { ReactNode } from 'react'
import { useT } from '../../lib/i18n'
import { useStore } from '../../lib/store'
import { cn } from '@/lib/utils'
import { JellyGlyph } from '../abyss/JellyGlyph'
import { AgentIcon, isDiazoAgent } from '../AgentIcon'
import { Button } from '../ui/button'
import { ChevronDownIcon, XIcon } from '../ui/icons'
import { IconButton } from '../ui/icon-button'
import { Pressable } from '../ui/pressable'

/** The head of every view of Ask: its name, the canvas it is about, then what
 *  the view offers and the chevron that puts the panel away. */
export function AskHeader({ title, onClose, children }: { title: string; onClose: () => void; children?: ReactNode }) {
  const t = useT()
  const canvas = useStore((s) => s.canvas?.name)
  return (
    <header className="flex flex-none items-center gap-2.5 border-b border-line-soft px-4.5 py-3.5">
      <h2 data-ask-heading="" className="m-0 flex-none text-heading font-medium text-ink">
        {title}
      </h2>
      <span className="min-w-0 truncate text-body text-ink-3">{canvas}</span>
      <span className="ml-auto flex flex-none items-center gap-1">
        {children}
        <IconButton aria-label={t('editor.askClose')} className="size-7" onClick={onClose}>
          <ChevronDownIcon className="size-[15px]" />
        </IconButton>
      </span>
    </header>
  )
}

/** A quiet word in the head: New thread, Back to Ask. */
export function HeaderAction(props: Omit<React.ComponentProps<typeof Button>, 'variant' | 'size'>) {
  return <Button variant="ghost" size="sm" {...props} />
}

/** Who speaks, on a 28px tile: the jellyfish while the agent works, its still
 *  mark otherwise. */
export function AgentTile({ name, working = false }: { name: string; working?: boolean }) {
  if (working && isDiazoAgent(name)) return <JellyGlyph size={28} className="bg-fill shadow-none" />
  return (
    <span
      aria-hidden
      className="grid size-7 flex-none place-items-center bg-fill text-ink-2"
      /* the jellyfish's corner, so the tile holds still when it settles */
      style={{ borderRadius: 9 }}
    >
      <AgentIcon name={name} size={16} working={working} />
    </span>
  )
}

/**
 * Something pointed at, as a chip: in the field with a way to take it off, on
 * a line already sent as a way to go there.
 */
export function AskChip({
  icon,
  label,
  title,
  onOpen,
  onRemove,
  removeLabel,
  disabled = false,
  className,
}: {
  icon: ReactNode
  label: string
  title?: string
  onOpen?: () => void
  onRemove?: () => void
  /** what the × says to a screen reader; required with `onRemove` */
  removeLabel?: string
  disabled?: boolean
  className?: string
}) {
  const look = cn(
    'inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-row bg-fill-2 px-2.25 text-body text-ink-2',
    className,
  )
  const inside = (
    <>
      <span aria-hidden className="grid flex-none place-items-center">
        {icon}
      </span>
      <span className="min-w-0 truncate">{label}</span>
    </>
  )
  if (onOpen)
    return (
      <Pressable
        layout="inline"
        focus="ring"
        data-ask-chip=""
        title={title}
        className={cn(look, 'transition-colors duration-fast hover:bg-fill-3 hover:text-ink hover:duration-instant')}
        onClick={onOpen}
      >
        {inside}
      </Pressable>
    )
  return (
    <span data-ask-chip="" title={title} className={look}>
      {inside}
      {onRemove && (
        <IconButton
          size="sm"
          disabled={disabled}
          aria-label={removeLabel ?? label}
          /* 18px to press, the 12px glyph where the chip's rhythm puts it */
          className="-mx-0.75 size-4.5 text-ink-2 opacity-60 hover:opacity-100 focus-visible:opacity-100"
          onClick={onRemove}
        >
          <XIcon className="size-3" />
        </IconButton>
      )}
    </span>
  )
}
