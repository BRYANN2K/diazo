import * as React from 'react'
import * as TooltipPrimitive from '@radix-ui/react-tooltip'

import { cn } from '@/lib/utils'
import { useStripPadding } from './app-inset'

/* Labels for controls that show an icon and nothing else. A `title` attribute
   would do the same job in a browser's own styling, on its own ~1s delay, and
   not at all on touch; this one matches the app, opens promptly, and follows
   the control when the canvas is scrolled or zoomed. White on black in both
   themes, 24px for one line, its key in grey and without its cap. It never takes
   the pointer (`[data-slot='tooltip']` in styles.css): nothing to press in one. */

/* whether a TooltipProvider sits above: the app mounts one at its root, a
   component rendered alone (a test, a story) gets one of its own */
const ProvidedContext = React.createContext(false)

function TooltipProvider({ delayDuration = 250, ...props }: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <ProvidedContext.Provider value>
      <TooltipPrimitive.Provider delayDuration={delayDuration} {...props} />
    </ProvidedContext.Provider>
  )
}

/** The black box of a tip. One that finds its own place (`tip` below) sets its sides. */
function TooltipContent({ className, ...props }: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  const collisionPadding = useStripPadding(8)
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip"
        sideOffset={7}
        collisionPadding={collisionPadding}
        className={cn(
          'z-[90] min-h-6 max-w-[260px] rounded-row on-black px-2 py-[3.5px] text-caption text-ink',
          '[&_[data-slot=kbd]]:h-auto [&_[data-slot=kbd]]:min-w-0 [&_[data-slot=kbd]]:bg-transparent [&_[data-slot=kbd]]:p-0 [&_[data-slot=kbd]]:text-ink-2',
          'animate-[fade-in_120ms_var(--ease-out)] data-[state=closed]:animate-none',
          className,
        )}
        {...props}
      />
    </TooltipPrimitive.Portal>
  )
}

/** Wraps a single focusable child. `label` is the text; everything else is
 *  positioning, which Radix handles. `disabled` keeps it shut without taking
 *  the wrapper away, so a control that gains or loses its tooltip keeps its
 *  element (and the keyboard focus on it). `tip` is a `TooltipContent` drawn by
 *  the caller, mounted only while it is open. */
function Tooltip({
  label,
  tip,
  side = 'top',
  align = 'center',
  disabled = false,
  children,
  ...props
}: Omit<React.ComponentProps<typeof TooltipPrimitive.Content>, 'content'> & {
  label?: React.ReactNode
  tip?: React.ReactElement
  disabled?: boolean
  children: React.ReactNode
}) {
  const [open, setOpen] = React.useState(false)
  const provided = React.useContext(ProvidedContext)
  if (!label && !tip) return <>{children}</>
  const isOpen = open && !disabled
  const tooltip = (
    <TooltipPrimitive.Root open={isOpen} onOpenChange={setOpen}>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      {tip ? (
        isOpen && tip
      ) : (
        <TooltipContent side={side} align={align} {...props}>
          {label}
        </TooltipContent>
      )}
    </TooltipPrimitive.Root>
  )
  return provided ? tooltip : <TooltipProvider>{tooltip}</TooltipProvider>
}

export { Tooltip, TooltipContent, TooltipProvider }
