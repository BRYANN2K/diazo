import type { Ref } from 'react'
import { cn } from '@/lib/utils'
import { AskPanel, useAskView, type AskPanelProps } from '../ask/AskPanel'

/**
 * Ask above the bar (mockup 06): an opaque sheet, 680px wide, as tall
 * as the conversation it holds. The canvas steps back under a veil and stays
 * live: what is selected on it attaches itself to the field. Esc, Ask again or
 * the chevron closes it.
 */
export function AskSheet({
  ref,
  className,
  ...panel
}: AskPanelProps & {
  /** what a flight of the camera keeps clear of */
  ref?: Ref<HTMLDivElement>
  className?: string
}) {
  const view = useAskView()
  return (
    <div
      ref={ref}
      data-ask-sheet=""
      className={cn(
        /* never out of the window, whatever the page has under it (--under-ask) */
        '[--ask-most:calc(100dvh-200px-var(--under-ask,0px))]',
        /* on the bar's middle, but never out of the window: it may go over a column */
        '[--half:min(340px,calc(50vw-8px))] relative left-[calc(clamp(8px+var(--half),var(--bar-middle,50vw),100vw-8px-var(--half))-var(--bar-middle,50vw))]',
        'glass-strong shadow-modal pointer-events-auto flex w-[min(680px,calc(100vw-16px))] animate-enter flex-col rounded-sheet',
        /* a conversation grows with its lines, and so does a run once its
           story is here; a list keeps one height, so the sheet does not move
           as it fills. The runs' is the tallest: a dozen rows. It eases down
           to what it holds, and takes a list's height at once */
        'transition-none duration-normal ease-abyss [interpolate-size:allow-keywords]',
        view === 'ask'
          ? 'max-h-[min(640px,var(--ask-most))] transition-[height]'
          : view === 'runs'
            ? 'h-[min(672px,var(--ask-most))] max-h-[min(672px,var(--ask-most))] has-[[data-run-read]]:h-auto has-[[data-run-read]]:transition-[height]'
            : 'h-[min(560px,var(--ask-most))]',
        className,
      )}
      onKeyDown={(e) => {
        /* a field or menu that used Esc for itself has said so */
        if (e.key !== 'Escape' || e.defaultPrevented) return
        e.preventDefault()
        panel.onClose()
      }}
    >
      <AskPanel {...panel} />
    </div>
  )
}
