import type { ComponentProps } from 'react'

/** What a list of Agent says in the middle of its room while the canvas has nothing for it. */
export function NothingYet({
  title,
  body,
  ...props
}: Omit<ComponentProps<'div'>, 'title'> & { title: string; body?: string }) {
  return (
    <div className="m-auto flex max-w-72 flex-col gap-1.5 px-4 py-6 text-center" {...props}>
      <h3 className="m-0 text-body font-medium text-ink">{title}</h3>
      {body && <p className="m-0 text-body text-balance text-ink-3">{body}</p>}
    </div>
  )
}
