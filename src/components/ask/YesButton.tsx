import type { ComponentProps } from 'react'
import { useSaysAsksYes } from '../../lib/asksYes'
import { Button } from '../ui/button'

/** The black button of Agent that waits for a yes: while it is there, Ask in the bar
 *  is outlined (lib/asksYes.ts). Every black button of Agent is one, but Send. */
export function YesButton(props: Omit<ComponentProps<typeof Button>, 'variant'>) {
  useSaysAsksYes()
  return <Button variant="action" {...props} />
}
