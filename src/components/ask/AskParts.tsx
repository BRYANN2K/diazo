import type { ReactNode } from 'react'
import { useT } from '../../lib/i18n'
import { useStore } from '../../lib/store'
import { cn } from '@/lib/utils'
import { Avatar } from '../ui/avatar'
import { Button } from '../ui/button'
import { ChevronDownIcon, XIcon } from '../ui/icons'
import { IconButton } from '../ui/icon-button'
import { Pressable } from '../ui/pressable'

/** The head of every view of Ask. In a phone's sheet: its name, what it is about
 *  (the canvas, unless the view says otherwise), then what the view offers and
 *  the chevron that puts the panel away. Without room for all of it, what the
 *  view is about goes first. In the column, whose tab already says Ask, it is one
 *  line: what the view offers, after the name of a view that is not the
 *  conversation. */
export function AskHeader({
  title,
  about,
  onClose,
  children,
}: {
  /** the conversation has none in the column */
  title?: string
  about?: ReactNode
  /** a sheet's only: in the column, Ask closes with the column */
  onClose?: () => void
  children?: ReactNode
}) {
  const t = useT()
  const canvas = useStore((s) => s.canvas?.name)
  if (!onClose)
    return (
      <header
        data-ask-line=""
        className="@container/head mb-1 flex min-h-7 flex-none items-center justify-between gap-1 px-2.5"
      >
        {title && (
          <span className="flex min-w-0 flex-1 items-baseline gap-2 pl-2">
            <h2 data-ask-heading="" className="m-0 flex-none text-body font-medium text-ink">
              {title}
            </h2>
            {about && <span className="min-w-0 truncate text-ink-3">{about}</span>}
          </span>
        )}
        {children}
      </header>
    )
  return (
    <header className="@container/head flex flex-none items-center gap-2.5 border-b border-line-soft px-4.5 py-3.5">
      <h2
        data-ask-heading=""
        className="m-0 flex-none text-heading font-medium text-ink @max-[300px]/head:min-w-0 @max-[300px]/head:flex-initial @max-[300px]/head:truncate"
      >
        {title}
      </h2>
      <span className="min-w-0 truncate text-body text-ink-3 @max-[300px]/head:hidden">{about ?? canvas}</span>
      <span className="ml-auto flex flex-none items-center gap-1">
        {children}
        <IconButton aria-label={t('editor.askClose')} className="size-7" onClick={onClose}>
          <ChevronDownIcon className="size-[15px]" />
        </IconButton>
      </span>
    </header>
  )
}

/** A quiet word in the head: New thread, Back to Ask. One with an `icon` is
 *  only that on a small phone, where two words do not fit. */
export function HeaderAction({
  icon,
  children,
  ...props
}: Omit<React.ComponentProps<typeof Button>, 'variant' | 'size' | 'className'> & { icon?: ReactNode }) {
  if (!icon)
    return (
      <Button variant="ghost" size="sm" {...props}>
        {children}
      </Button>
    )
  return (
    <Button
      variant="ghost"
      size="sm"
      className="@max-[380px]/head:w-7 @max-[380px]/head:flex-none @max-[380px]/head:px-0"
      {...props}
    >
      <span aria-hidden className="hidden @max-[380px]/head:grid">
        {icon}
      </span>
      <span className="@max-[380px]/head:sr-only">{children}</span>
    </Button>
  )
}

/** Who speaks: the 28px face of the agent, ringed while it works, or the given
 *  sign on a tile of its size when there is no agent yet. */
export function AgentTile({
  name,
  working = false,
  children,
}: {
  name: string
  working?: boolean
  children?: ReactNode
}) {
  if (!children)
    return (
      <Avatar
        aria-hidden
        name={name}
        who="agent"
        size={28}
        working={working}
        className={working ? '' : 'shadow-none'}
      />
    )
  return (
    <span aria-hidden className="grid size-7 flex-none place-items-center rounded-tag bg-fill text-ink-2">
      {children}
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
          className="-mx-0.75 size-4.5"
          onClick={onRemove}
        >
          <XIcon className="size-3" />
        </IconButton>
      )}
    </span>
  )
}
