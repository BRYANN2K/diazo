import * as React from 'react'

import { LOCKUP_WIDTH, MARK_SIDE, WORD_PATH } from '@/lib/diazoMark'
import { cn } from '@/lib/utils'
import { MarkRing } from '../Logo'

const HEIGHT = { sm: 22, md: 28 } as const

/** The mark with the word "Diazo" beside it, in one colour, that of the text:
 *  the head of the sign-in, of a page that is not there and of the phone's
 *  pages. It reads as "Diazo" to assistive tech. */
function Wordmark({
  size = 'md',
  className,
  ...props
}: Omit<React.ComponentProps<'svg'>, 'children'> & {
  size?: keyof typeof HEIGHT
}) {
  const height = HEIGHT[size]
  return (
    <svg
      data-slot="wordmark"
      data-mark="diazo-wordmark"
      className={cn('flex-none', className)}
      width={(height * LOCKUP_WIDTH) / MARK_SIDE}
      height={height}
      viewBox={`0 0 ${LOCKUP_WIDTH} ${MARK_SIDE}`}
      fill="currentColor"
      role="img"
      aria-label="Diazo"
      {...props}
    >
      <MarkRing />
      <path d={WORD_PATH} />
    </svg>
  )
}

export { Wordmark }
