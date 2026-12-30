import * as React from 'react'

import { cn } from '@/lib/utils'

import { Button } from './button'

/* 01 Foundations · Toast: the bottom-right notice that confirms something
   happened. White on black in both themes, 36px for one line, a tone dot (ok,
   agent, danger: never colour alone, the text says it too), the message and at
   most one word to click, underlined.
   It enters on the soft spring from 14px below; under reduced motion it
   fades. It sits above the safe area and clear of the canvas toolbar on
   phones; on a wider screen a page may move it with --float-right and
   --float-bottom (the canvas keeps it above its bar), and say with
   --float-glide how long it takes to get to the second. */
const TONE_DOT = {
  ok: 'bg-ink',
  agent: 'border border-on-mark bg-life',
  danger: 'bg-danger',
} as const

/* where a toast sits on its own, and where a stack of them sits */
const TOAST_PLACE =
  'fixed bottom-[calc(76px+env(safe-area-inset-bottom))] left-1/2 z-[70] -translate-x-1/2 sm:bottom-[var(--float-bottom,12px)] sm:left-auto sm:right-[var(--float-right,12px)] sm:translate-x-0 sm:transition-[right,bottom] sm:[transition-duration:150ms,var(--float-glide,150ms)]'

function Toast({
  className,
  children,
  tone,
  depth,
  style,
  ...props
}: React.ComponentProps<'div'> & {
  tone?: keyof typeof TONE_DOT
  /** inside a ToastStack: 0 is the newest, in front; each layer behind
   *  takes the front toast's height, scales down 5% and rises 14px, and the
   *  fourth fades out */
  depth?: number
}) {
  const stacked = depth !== undefined
  return (
    <div
      data-slot="toast"
      role="status"
      aria-live="polite"
      data-tone={tone}
      data-depth={depth}
      className={cn(
        'flex min-h-9 max-w-[min(480px,calc(100vw-24px))] items-center gap-2.5 rounded-control on-black px-3.5 py-[9px] text-body text-ink animate-[toast-in_400ms_var(--spring-soft)_both]',
        stacked
          ? 'absolute right-0 bottom-0 origin-bottom transition-[transform,opacity] duration-slow ease-out'
          : TOAST_PLACE,
        /* behind the front one, a toast is cut to its height, so a taller
           front toast (two lines, a longer language) still lets it peek */
        stacked && depth > 0 && 'h-[var(--toast-front-h)] overflow-hidden',
        className,
      )}
      style={
        stacked
          ? {
              ...style,
              transform: `translateY(${-14 * depth}px) scale(${1 - 0.05 * depth})`,
              opacity: depth > 2 ? 0 : 1,
              zIndex: 10 - depth,
            }
          : style
      }
      {...props}
    >
      {tone ? <span aria-hidden className={cn('size-2 flex-none rounded-full', TONE_DOT[tone])} /> : null}
      {children}
    </div>
  )
}

/** For a dialog or a sheet a toast can show over: pressing the toast is not a
 *  press outside, so it leaves the dialog open. */
function keepOpenForToast(event: { target: EventTarget | null; preventDefault: () => void }) {
  if (event.target instanceof Element && event.target.closest('[data-slot=toast-stack]')) event.preventDefault()
}

/** Several toasts at once (Sonner's stack): the newest in front, the
 *  older ones layered behind it. Falsy children are skipped, so callers can
 *  pass every toast they might show; the last one given is the newest. */
function ToastStack({ children, className }: { children: React.ReactNode; className?: string }) {
  const toasts = React.Children.toArray(children).filter(React.isValidElement) as React.ReactElement<{
    depth?: number
  }>[]
  const stackRef = useFrontToastHeight()
  if (toasts.length === 0) return null
  return (
    <div
      ref={stackRef}
      data-slot="toast-stack"
      className={cn(
        TOAST_PLACE,
        'pointer-events-auto h-[var(--toast-front-h,36px)] w-[min(480px,calc(100vw-24px))]',
        className,
      )}
    >
      {toasts.map((toast, i) => React.cloneElement(toast, { depth: toasts.length - 1 - i }))}
    </div>
  )
}

/** Keeps --toast-front-h on the stack at the front toast's height (no
 *  re-render: the toasts behind read it from CSS). Runs after every render,
 *  since a new toast changes which one is in front. */
function useFrontToastHeight() {
  const ref = React.useRef<HTMLDivElement>(null)
  React.useLayoutEffect(() => {
    const stack = ref.current
    const front = stack?.querySelector<HTMLElement>('[data-slot="toast"][data-depth="0"]')
    if (!stack || !front || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => stack.style.setProperty('--toast-front-h', `${front.offsetHeight}px`))
    observer.observe(front)
    return () => observer.disconnect()
  })
  return ref
}

/** The word to click inside a toast (“Reload”). */
function ToastAction({ className, ...props }: React.ComponentProps<typeof Button>) {
  return (
    <Button
      variant="link"
      size="inline"
      data-slot="toast-action"
      /* the line is as white as the word: the edge of the dark theme cannot be seen on black */
      className={cn('text-body decoration-current', className)}
      {...props}
    />
  )
}

/** Leads a toast whose action is still running (an export rendering). */
function ToastSpinner({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="toast-spinner"
      aria-hidden
      className={cn('size-3.5 shrink-0 animate-spin rounded-full border-2 border-ink/25 border-t-ink', className)}
      {...props}
    />
  )
}

export { Toast, ToastAction, ToastSpinner, ToastStack, keepOpenForToast }
