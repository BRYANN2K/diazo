import type { Ref } from 'react'
import { cn } from '@/lib/utils'
import { AskPanel, useAskView, type AskPanelProps } from '../ask/AskPanel'

/**
 * Ask above the bar (mockup 06): a sheet of strong glass, 680px wide, as tall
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
        'glass-strong pointer-events-auto mb-0.5 flex w-[min(680px,calc(100vw-16px))] animate-enter flex-col rounded-sheet',
        /* a conversation grows with its lines; a list keeps one height, so the
           sheet does not move as it fills. The runs' is the tallest: a dozen
           rows, or a run from start to end */
        view === 'ask'
          ? 'max-h-[min(640px,calc(100dvh-200px))]'
          : view === 'runs'
            ? 'h-[min(672px,calc(100dvh-200px))]'
            : 'h-[min(560px,calc(100dvh-200px))]',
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
