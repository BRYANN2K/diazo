import { forwardRef, useId } from 'react'
import { useNoConnection } from '../lib/connection'
import { useT } from '../lib/i18n'
import { cn } from '../lib/utils'
import { Button } from './ui/button'
import { Tooltip } from './ui/tooltip'

/** A button whose work needs the network. Without it the button is off, and still says why:
 *  the pointer, the keyboard and a screen reader can all reach it. */
export const OnlineButton = forwardRef<
  HTMLButtonElement,
  React.ComponentProps<typeof Button> & {
    /** its tip with a network, if it has one */
    tip?: string
    tipAlign?: React.ComponentProps<typeof Tooltip>['align']
  }
>(function OnlineButton({ onClick, className, disabled, tip, tipAlign, ...props }, ref) {
  const t = useT()
  const id = useId()
  const isOff = useNoConnection()
  return (
    <>
      <Tooltip label={isOff ? t('common.noConnection') : (tip ?? ' ')} align={tipAlign} disabled={!isOff && !tip}>
        <Button
          ref={ref}
          {...props}
          disabled={!isOff && disabled}
          {...(isOff ? { 'aria-disabled': true, 'aria-describedby': id, title: '' } : {})}
          className={cn(
            className,
            isOff &&
              'cursor-default bg-fill-2 text-ink-2 shadow-none hover:bg-fill-2 hover:text-ink-2 hover:shadow-none active:scale-100',
          )}
          onClick={isOff ? (e) => e.preventDefault() : onClick}
        />
      </Tooltip>
      <span id={id} hidden>
        {isOff && t('common.noConnection')}
      </span>
    </>
  )
})
