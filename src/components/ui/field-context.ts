import * as React from 'react'

/** What a `Field` tells the control inside it: the id of the words that say why
 *  its value is refused, or nothing while it is right. */
const FieldErrorContext = React.createContext<string | undefined>(undefined)

type Described = { 'aria-invalid'?: React.AriaAttributes['aria-invalid']; 'aria-describedby'?: string }

/** Marks a control as wrong when its `Field` has a reason, and ties the two
 *  together, so a screen reader reads the reason with the field. What the caller
 *  says of the control itself is kept. */
function useFieldError(props: Described): Described {
  const reasonId = React.useContext(FieldErrorContext)
  const describedBy = [props['aria-describedby'], reasonId].filter(Boolean).join(' ')
  return {
    'aria-invalid': props['aria-invalid'] ?? (reasonId ? true : undefined),
    'aria-describedby': describedBy || undefined,
  }
}

export { FieldErrorContext, useFieldError }
