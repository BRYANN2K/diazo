import * as React from 'react'

import { cn } from '@/lib/utils'

import { CheckIcon } from './icons'

/* A tick: an 18px square with 1px of soft ink, which fills with ink when checked.
   The real input lies over the square, transparent, so the square takes a click
   by itself, with or without a label around it, and keeps native keyboard
   behaviour and form semantics; `peer-focus-visible` draws the focus ring on the
   square. On a phone the input reaches 8px past it, for a finger. */
function Checkbox({ className, boxClassName, ...props }: React.ComponentProps<'input'> & { boxClassName?: string }) {
  return (
    <span data-slot="checkbox-control" className={cn('relative grid size-4.5 flex-none', className)}>
      <input
        type="checkbox"
        data-slot="checkbox"
        className="peer absolute inset-0 z-[1] m-0 size-full cursor-pointer appearance-none opacity-0 disabled:cursor-default max-md:-inset-2 max-md:size-8.5"
        {...props}
      />
      <span
        aria-hidden="true"
        className={cn(
          'grid size-4.5 place-items-center rounded-tick border border-ink-2 bg-paper text-on-ink transition-colors peer-checked:border-ink peer-checked:bg-ink peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ink peer-disabled:opacity-50',
          boxClassName,
        )}
      >
        {props.checked ? <CheckIcon size={12} /> : null}
      </span>
    </span>
  )
}

/** A checkbox with a title and supporting copy, framed as a selectable card:
 *  a fill at rest, a deeper fill and a ring once chosen. */
function CheckboxCard({
  checked,
  disabled,
  onChange,
  title,
  description,
  className,
}: {
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
  title: React.ReactNode
  description?: React.ReactNode
  className?: string
}) {
  return (
    <label
      data-slot="checkbox-card"
      className={cn(
        'mt-3.5 grid cursor-pointer grid-cols-[18px_1fr] items-start gap-3 rounded-card p-3.5 transition-[background-color,box-shadow] duration-fast hover:duration-instant',
        checked ? 'bg-fill-2 shadow-ring' : 'bg-fill hover:bg-fill-2',
        disabled && 'cursor-default',
        className,
      )}
    >
      <Checkbox checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="min-w-0 break-words">
        <span className="block text-body font-medium text-ink">{title}</span>
        {description ? <span className="mt-0.5 block text-copy text-ink-2">{description}</span> : null}
      </span>
    </label>
  )
}

export { Checkbox, CheckboxCard }
