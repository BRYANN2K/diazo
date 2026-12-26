import * as React from 'react'

import { cn } from '@/lib/utils'
import { FieldErrorContext } from './field-context'

/** The words over a control: 500, 6px above it. They never wrap. */
function Label({ className, ...props }: React.ComponentProps<'label'>) {
  return (
    <label
      data-slot="label"
      className={cn('mb-1.5 block truncate text-body font-medium text-ink', className)}
      {...props}
    />
  )
}

/** A label, a control and what is said under it, stacked. `error` says why the
 *  value is refused: the control inside (an Input, a Textarea, a SelectTrigger)
 *  takes the 2px of danger by itself, and a screen reader reads the reason with
 *  it. */
function Field({
  label,
  hint,
  error,
  htmlFor,
  className,
  children,
  ...props
}: React.ComponentProps<'div'> & {
  label?: React.ReactNode
  hint?: React.ReactNode
  error?: React.ReactNode
  htmlFor?: string
}) {
  const reasonId = React.useId()
  return (
    <div data-slot="field" className={cn('min-w-0', className)} {...props}>
      {label ? <Label htmlFor={htmlFor}>{label}</Label> : null}
      <FieldErrorContext.Provider value={error ? reasonId : undefined}>{children}</FieldErrorContext.Provider>
      <div id={reasonId} data-slot="field-error">
        {error ? (
          <p role="alert" className="mt-1.5 text-body break-words text-danger">
            {error}
          </p>
        ) : null}
      </div>
      {hint ? <p className="mt-1.5 text-caption text-ink-3">{hint}</p> : null}
    </div>
  )
}

export { Field, Label }
