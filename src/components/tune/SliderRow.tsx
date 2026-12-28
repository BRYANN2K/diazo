import { useId, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import type { Slider } from '../../../shared/sliders'
import type { Who } from '../../lib/presence'
import { Pressable } from '../ui/pressable'
import { RowMark } from '../ui/row-mark'
import { Tooltip } from '../ui/tooltip'
import { useHeldKey } from './use-held-key'
import { cn } from '@/lib/utils'

/* What a colour, a choice, a switch and a word have in common: 36px, the name at the left, who set the value
   beside it, and the control at the right. What it takes is what it shows, never the frame. */

export interface SliderRowProps<S extends Slider = Slider> {
  slider: S
  /** the value that shows, as text. Null: the frames it is for do not agree, and nothing is chosen */
  text: string | null
  /** who set it, null while it is as the agent left it, and the words that say so */
  who: Who | null
  says: string
  /** what the agent had left, once the value is somebody's */
  tick: { text: string; says: string } | null
  /** why it cannot be changed now, or null. Empty: it can in a moment */
  off: string | null
  onKeep: (text: string) => void
  /** shows it, and keeps the last one once: a held arrow */
  onKeepSoon: (text: string) => void
  /** the row is left: what waits is kept at once */
  onLeave: () => void
  onGiveBack: () => void
}

/** What the control says of itself to a screen reader. */
interface About {
  'aria-labelledby': string
  'aria-describedby': string
  'aria-disabled': true | undefined
}

interface SliderRowFrameProps extends Omit<SliderRowProps, 'text' | 'onKeepSoon' | 'onGiveBack'> {
  /** the control goes under a name that leaves it no room */
  wraps?: boolean
  /** an arrow, Home, End or Esc on the control */
  onKey?: (key: string) => void
  /** Enter on the row itself, which has the focus after a word that was kept with Enter */
  onEnter?: () => void
  children: (about: About) => ReactNode
}

const KEYS_OF_THE_ROW = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'Escape',
  'Backspace',
  'Delete',
  ' ',
  'Enter',
])

/** The element of a row that has the focus for its value. */
const valueIn = (row: HTMLElement) =>
  row.querySelector<HTMLElement>('[role="radio"][aria-checked="true"], [role="switch"]') ??
  row.querySelector<HTMLElement>('[role="radio"]') ??
  row

export function SliderRow(props: SliderRowFrameProps) {
  const { slider, who, says, tick, off, wraps, onKeep, onLeave, onKey, onEnter, children } = props
  const id = useId()
  const row = useRef<HTMLDivElement>(null)
  const held = useHeldKey()
  const isOff = off !== null

  function onKeyDownCapture(e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey || e.altKey) return
    if (!KEYS_OF_THE_ROW.has(e.key)) return
    e.stopPropagation()
    held.press(e.key)
    const isOnRow = e.target === row.current
    const isPress = e.key === ' ' || e.key === 'Enter'
    /* a button presses itself, once however long the key is held */
    if (!isPress || isOnRow || e.repeat) e.preventDefault()
    if (isOnRow && e.key === 'Enter' && !e.repeat && !isOff) onEnter?.()
    const isOnSquare = (e.target as Element).closest('[data-tune-back]')
    if (!isPress && !isOnRow && !isOnSquare && !isOff) onKey?.(e.key)
  }

  return (
    <div
      ref={row}
      data-tune-row={slider.variable}
      data-keeps-space=""
      className={cn(
        'group/tune @container relative flex min-h-9 items-center gap-x-2 py-1 text-body outline-none select-none',
        wraps && 'flex-wrap',
        off && 'opacity-50',
      )}
      {...(onEnter && { role: 'group', tabIndex: -1, 'aria-labelledby': `${id}name` })}
      onKeyDownCapture={onKeyDownCapture}
      onKeyUp={held.release}
      /* WebKit gives no focus to a button that is clicked, and the next arrow would move the frame */
      onClick={(e) => (e.target as Element).closest('button')?.focus({ preventScroll: true })}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) onLeave()
      }}
    >
      {/* it takes all the room there is, so that the control is as wide as it needs beside it, and as the row under it */}
      <div className="flex h-7 min-w-0 grow-[9999] items-center">
        <span id={`${id}name`} className="truncate" title={slider.name}>
          {slider.name}
        </span>
        {/* its place is kept: the name does not move when it comes */}
        <span className="flex h-7 w-5.5 flex-none">
          {who && (
            <SetterSquare
              who={who}
              says={says}
              tick={tick}
              off={isOff}
              onBack={(text) => {
                onLeave()
                onKeep(text)
              }}
              onGone={() => row.current && valueIn(row.current).focus({ preventScroll: true })}
            />
          )}
        </span>
      </div>
      {children({
        'aria-labelledby': `${id}name`,
        'aria-describedby': `${id}says`,
        'aria-disabled': isOff || undefined,
      })}
      <span id={`${id}says`} hidden>
        {[off, says].filter(Boolean).join('. ')}
      </span>
      {/* a layer of its own: the row may already have the pointer when it goes off, and a tip opens as one comes in */}
      {off && (
        <Tooltip label={off} side="bottom" sideOffset={-6}>
          <span data-tune-off="" className="absolute inset-0 z-20" />
        </Tooltip>
      )}
    </div>
  )
}

interface SetterSquareProps {
  who: Who
  says: string
  tick: SliderRowProps['tick']
  off: boolean
  onBack: (text: string) => void
  /** it goes away with the focus on it */
  onGone: () => void
}
const SQUARE_BOX = 'grid h-7 w-5.5 place-items-center'

/** Whose value it is, where there is no line: 8px in their colour, caught from 22 by 28. A click goes back to
 *  what the agent had left. With nothing to go back to, it only says who. */
function SetterSquare({ who, says, tick, off, onBack, onGone }: SetterSquareProps) {
  if (tick) return <BackSquare who={who} tick={tick} off={off} onBack={onBack} onGone={onGone} />
  return (
    <Tooltip label={says} side="bottom" sideOffset={0} disabled={off}>
      <span role="img" aria-label={says} data-tune-setter={who} className={SQUARE_BOX}>
        <RowMark who={who} />
      </span>
    </Tooltip>
  )
}

function BackSquare({
  who,
  tick,
  off,
  onBack,
  onGone,
}: Omit<SetterSquareProps, 'says' | 'tick'> & { tick: NonNullable<SliderRowProps['tick']> }) {
  const button = useRef<HTMLButtonElement>(null)
  const gone = useRef(onGone)
  useLayoutEffect(() => {
    gone.current = onGone
  })
  useLayoutEffect(() => {
    const el = button.current
    return () => {
      /* once the row has drawn, so that the option of now is the one that gets the focus */
      if (el && document.activeElement === el) queueMicrotask(() => gone.current())
    }
  }, [])
  return (
    <Tooltip label={tick.says} side="bottom" sideOffset={0} disabled={off} className="wrap-anywhere">
      <Pressable
        ref={button}
        data-tune-setter={who}
        data-tune-back=""
        aria-label={tick.says}
        aria-disabled={off || undefined}
        className={cn(SQUARE_BOX, 'rounded-tick')}
        onClick={off ? undefined : () => onBack(tick.text)}
      >
        <RowMark who={who} />
      </Pressable>
    </Tooltip>
  )
}
