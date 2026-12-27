import type { ComponentProps, ReactNode } from 'react'

import { cn } from '@/lib/utils'
import { PanelClose } from '../ui/panel'

/** The one line at the top of what a column of the editor holds: its name, what it
 *  is about, what one can do there and, where it closes by itself, the cross.
 *  Without room for all of it, what it is about gives way first. */
export function ColumnLine({
  title,
  about,
  onClose,
  children,
  className,
  ...props
}: Omit<ComponentProps<'header'>, 'title' | 'about'> & { title?: string; about?: ReactNode; onClose?: () => void }) {
  return (
    <header
      data-slot="column-line"
      className={cn(
        '@container/head flex min-h-7 flex-none items-center gap-1 px-2.5',
        !title && 'justify-between',
        className,
      )}
      {...props}
    >
      {title && (
        <span className="flex min-w-0 flex-1 items-baseline gap-2 pl-1.5">
          {/* alone, a long name goes on a second line in a narrow column */}
          <h2 className={cn('m-0 text-body font-medium text-ink', about && 'flex-none')}>{title}</h2>
          {about && <span className="min-w-0 truncate text-ink-3">{about}</span>}
        </span>
      )}
      {children}
      {onClose && <PanelClose data-column-close="" onClick={onClose} />}
    </header>
  )
}
