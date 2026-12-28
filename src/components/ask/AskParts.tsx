import { createContext, useContext, type ReactNode } from 'react'
import type { AskPick } from '../../lib/askContext'
import type { AskAttachment } from '../../lib/askExtras'
import { useT } from '../../lib/i18n'
import { useStore } from '../../lib/store'
import { cn } from '@/lib/utils'
import { Avatar } from '../ui/avatar'
import { ColumnLine } from '../editor/ColumnLine'
import { Button } from '../ui/button'
import { ChevronDownIcon, FrameIcon, PageIcon, XIcon } from '../ui/icons'
import { IconButton } from '../ui/icon-button'
import { Pressable } from '../ui/pressable'

/** Where the views of Ask are: a phone's sheet, or the column at the right. */
export interface AskHost {
  in: 'sheet' | 'column'
  /** puts it away. An editor's column has none: it folds with its button */
  onClose?: () => void
}

export const AskHostContext = createContext<AskHost>({ in: 'sheet' })

/** The head of every view of Ask. In a sheet: its name, what it is about (the
 *  canvas, unless the view says otherwise), then what the view offers and the
 *  chevron that puts the panel away. Without room for all of it, what the view is
 *  about goes first. In the column it is one line, without the canvas. */
export function AskHeader({
  title,
  about,
  children,
}: {
  /** the conversation has none where a tab says it */
  title?: string
  about?: ReactNode
  children?: ReactNode
}) {
  const t = useT()
  const canvas = useStore((s) => s.canvas?.name)
  const { in: place, onClose } = useContext(AskHostContext)
  if (place === 'column')
    return (
      <ColumnLine
        data-ask-line=""
        className="mb-1"
        {...(title ? { title } : {})}
        {...(about ? { about } : {})}
        {...(onClose ? { onClose } : {})}
      >
        {children}
      </ColumnLine>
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
        {onClose && (
          <IconButton aria-label={t('editor.askClose')} className="size-7" onClick={onClose}>
            <ChevronDownIcon className="size-[15px]" />
          </IconButton>
        )}
      </span>
    </header>
  )
}

/** A quiet word in the head: New thread, Back to Ask. One with an `icon` is
 *  only that on a small phone, where two words do not fit. With `folded`, the icon is
 *  always there, and its caller says whether the words are. */
export function HeaderAction({
  icon,
  folded,
  children,
  ...props
}: Omit<React.ComponentProps<typeof Button>, 'variant' | 'size' | 'className'> & {
  icon?: ReactNode
  folded?: boolean
}) {
  if (!icon)
    return (
      <Button variant="ghost" size="sm" {...props}>
        {children}
      </Button>
    )
  if (folded !== undefined)
    return (
      <Button variant="ghost" size="sm" className={cn('flex-none', folded && 'w-7 px-0')} {...props}>
        <span aria-hidden className="grid">
          {icon}
        </span>
        <span className={folded ? 'sr-only' : undefined}>{children}</span>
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

/** How tall a chip in a field is. */
export const FIELD_CHIP = 'h-6.5'

/** The frames and pages named with `@`, then the pictures: one chip each, with its way
 *  off the field. */
export function ExtraChips({
  picks,
  attachments,
  disabled,
  onDropPick,
  onDropImage,
  className,
}: {
  picks: readonly AskPick[]
  attachments: readonly AskAttachment[]
  disabled: boolean
  onDropPick: (pick: AskPick) => void
  onDropImage: (attachment: AskAttachment) => void
  className?: string
}) {
  const t = useT()
  const chip = (name: string) => ({
    className: cn(FIELD_CHIP, className),
    label: name,
    title: name,
    removeLabel: t('ask.remove', { name }),
    disabled,
  })
  return (
    <>
      {picks.map((pick) => (
        <AskChip
          key={pick.id}
          {...chip(pick.name)}
          onRemove={() => onDropPick(pick)}
          icon={pick.kind === 'frame' ? <FrameIcon className="size-[13px]" /> : <PageIcon className="size-[13px]" />}
        />
      ))}
      {attachments.map((attachment) => (
        <AskChip
          key={attachment.preview}
          {...chip(attachment.file.name)}
          onRemove={() => onDropImage(attachment)}
          icon={<img src={attachment.preview} alt="" className="size-4.5 rounded-tag object-cover" />}
        />
      ))}
    </>
  )
}

/** Over a field, while files are held over it. */
export function DropHere({ className }: { className?: string }) {
  const t = useT()
  return (
    <div
      data-ask-drop=""
      className={cn(
        'glass-strong pointer-events-none absolute z-30 grid place-items-center text-body text-ink',
        className,
      )}
    >
      {t('ask.drop')}
    </div>
  )
}
