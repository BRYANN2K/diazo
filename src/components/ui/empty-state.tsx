import * as React from 'react'

import { cn } from '@/lib/utils'

/* What a page shows before it has anything: a title, a line of why, and the
   one action that changes that (Abyss: no box, the page itself is the
   surface). `card` sits at the start of the list it stands in for; `dashed`
   is the centred state with an illustration row (the automations chain) on a
   page whose content is a table. The names stay for their callers. */
const VARIANTS = {
  card: {
    card: 'max-w-[560px] py-2',
    title: 'text-heading font-medium text-ink',
    description: 'mb-4 mt-1.5 text-body text-ink-2',
    action: '',
  },
  dashed: {
    card: 'flex flex-col items-center gap-1.5 px-6 py-14 text-center',
    title: 'text-heading font-medium text-ink',
    description: 'max-w-[420px] text-body text-ink-2',
    action: 'mt-3.5',
  },
} as const

function EmptyState({
  variant = 'card',
  illustration,
  title,
  description,
  action,
  className,
  ...props
}: Omit<React.ComponentProps<'div'>, 'title'> & {
  variant?: keyof typeof VARIANTS
  /** marks or tiles above the title, laid out in a row */
  illustration?: React.ReactNode
  title: React.ReactNode
  description: React.ReactNode
  /** the one button */
  action?: React.ReactNode
}) {
  const v = VARIANTS[variant]
  return (
    <div data-slot="empty-state" className={cn(v.card, className)} {...props}>
      {illustration ? <div className="mb-3 flex items-center gap-2.5">{illustration}</div> : null}
      <h3 className={v.title}>{title}</h3>
      <p className={v.description}>{description}</p>
      {action ? <div className={v.action}>{action}</div> : null}
    </div>
  )
}

export { EmptyState }
