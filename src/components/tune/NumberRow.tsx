import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { movedTo, placeOf, shownValue, standingAt, typedText, type NumberSlider } from '../../../shared/sliders'
import { breakAt } from '../../../shared/sliderTrial'
import { useT } from '../../lib/i18n'
import { givesValueBack, isComposingEnter } from '../../lib/keys'
import type { Who } from '../../lib/presence'
import { Input } from '../ui/input'
import { Tooltip } from '../ui/tooltip'
import { BreakLine, BreakSentence, type NumberBreak } from './SliderBreaks'
import { SliderLine, SliderSquare, SliderTick } from './SliderLine'
import { useNumberPull } from './use-number-pull'
import { cn } from '@/lib/utils'

export interface NumberRowProps {
  /** its name, its ends, its step and its unit */
  slider: NumberSlider
  /** the value that shows, as text */
  text: string
  /** who set it, null while it is as the agent left it, and the words that say so */
  who: Who | null
  says: string
  /** where the agent had left it, once the value is somebody's */
  tick: { text: string; says: string } | null
  /** where it breaks the layout, toward each end */
  breaks?: { under?: NumberBreak; past?: NumberBreak }
  /** why it cannot be changed now, or null. Empty: it can in a moment */
  off: string | null
  onShow: (text: string) => void
  onKeep: (text: string) => void
  /** shows it, and keeps the last one once: a held arrow */
  onKeepSoon: (text: string) => void
  /** the row is left: what waits is kept at once */
  onLeave: () => void
  onGiveBack: () => void
}

/** What these keys do on the canvas (move, delete, let go of what is picked) never happens from a row. */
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
])
const DIRECTION: Record<string, 1 | -1> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }

/** One number of a frame: its name, its value and its line, 42px in all. The whole row is pulled sideways,
 *  a click on the number types it, and the row is one stop of Tab. */
export function NumberRow(props: NumberRowProps) {
  const { slider, text, who, says, tick, breaks, off, onShow, onKeep, onKeepSoon, onLeave, onGiveBack } = props
  const t = useT()
  const id = useId()
  const square = useRef<HTMLSpanElement>(null)
  const [typing, setTyping] = useState(false)
  const isOff = off !== null
  const value = shownValue(slider, text)
  const broken = breakAt(breaks, standingAt(slider, text))
  const focusRow = () => square.current?.focus({ preventScroll: true })
  const goBack = () => tick && onKeep(tick.text)
  const pull = useNumberPull({
    slider,
    text,
    isOff,
    onPress: () => {
      focusRow()
      /* a held arrow that waits is over before the hand begins */
      onLeave()
    },
    onClick: (hit) => {
      if (hit.closest('[data-tune-number]')) setTyping(true)
      else if (hit.closest('[data-tune-tick]')) goBack()
    },
    onShow,
    onKeep,
    onGiveBack,
  })
  const held = useHeldKey()

  function onKeyDown(e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey || e.altKey) return
    const isOnSquare = e.target === square.current
    if (!KEYS_OF_THE_ROW.has(e.key) && !(e.key === 'Enter' && isOnSquare)) return
    e.preventDefault()
    e.stopPropagation()
    held.press(e.key)
    if (isOff || !isOnSquare || pull.pulled) return
    const stride = e.shiftKey ? 10 : 1
    const way = DIRECTION[e.key]
    let next: string | undefined
    if (way) next = movedTo(slider, text, standingAt(slider, text) + way * stride * slider.step, stride)
    else if (e.key === 'Home') next = String(slider.min)
    else if (e.key === 'End') next = String(slider.max)
    else if (e.key === 'Escape') onGiveBack()
    else if (e.key === 'Enter' && !e.repeat) setTyping(true)
    if (next !== undefined && next !== text) onKeepSoon(next)
  }

  const ends = t('tune.ends', {
    min: shownValue(slider, String(slider.min)),
    max: shownValue(slider, String(slider.max)),
  })
  return (
    <Tooltip label={off || slider.name} side="bottom" sideOffset={-6} disabled={!off}>
      <div
        data-tune-row={slider.variable}
        className={cn(
          'group/tune relative min-h-[42px] select-none text-body',
          off && 'opacity-50',
          !isOff && 'cursor-ew-resize',
        )}
        onPointerDown={pull.onPointerDown}
        onKeyDown={onKeyDown}
        onKeyUp={held.release}
      >
        <div className="flex items-baseline justify-between gap-2 pt-[3px]">
          <span id={`${id}name`} className="min-w-12 truncate" title={slider.name}>
            {slider.name}
          </span>
          {typing ? (
            <NumberInput
              slider={slider}
              value={value}
              onEnd={(typed, isByKey) => {
                setTyping(false)
                if (typed !== null) onKeep(typed)
                if (isByKey) focusRow()
              }}
            />
          ) : (
            <span
              data-tune-number=""
              aria-hidden
              className={cn('max-w-[calc(100%-56px)] flex-none truncate', broken && 'text-danger')}
              title={value}
              /* a finger, whose press does not pull */
              onClick={isOff ? undefined : () => setTyping(true)}
            >
              {value}
            </span>
          )}
        </div>
        <SliderLine place={placeOf(slider, text)}>
          {(['under', 'past'] as const).map((side) => {
            const part = breaks?.[side]
            return (
              part && (
                <BreakLine
                  key={side}
                  side={side}
                  place={placeOf(slider, String(part.holds))}
                  says={part.says}
                  off={isOff || pull.pulled || part === broken}
                />
              )
            )
          })}
          <SliderSquare
            ref={square}
            place={placeOf(slider, text)}
            who={who}
            says={says}
            pulled={pull.pulled}
            off={isOff}
            tabIndex={0}
            aria-labelledby={`${id}name`}
            aria-describedby={broken ? `${id}says ${id}break` : `${id}says`}
            aria-valuemin={slider.min}
            aria-valuemax={slider.max}
            aria-valuenow={standingAt(slider, text)}
            aria-valuetext={value}
            aria-disabled={isOff || undefined}
            onBlur={onLeave}
          />
          {tick && (
            <SliderTick
              place={placeOf(slider, tick.text)}
              says={tick.says}
              off={isOff}
              onBack={goBack}
              onGone={focusRow}
            />
          )}
        </SliderLine>
        <span id={`${id}says`} hidden>
          {[off, says, ends].filter(Boolean).join('. ')}
        </span>
        <BreakSentence id={`${id}break`} says={broken?.says ?? null} pulled={pull.pulled} />
      </div>
    </Tooltip>
  )
}

/** The key that is down on the row. A row that goes away under a held arrow would leave the rest of its
 *  presses to the canvas, which moves the frame with them. */
function useHeldKey() {
  const held = useRef<string | null>(null)
  useLayoutEffect(
    () => () => {
      const key = held.current
      if (!key) return
      const onKey = (e: globalThis.KeyboardEvent) => {
        if (e.key !== key || !e.repeat) return over()
        e.preventDefault()
        e.stopPropagation()
      }
      const over = () => {
        window.removeEventListener('keydown', onKey, true)
        window.removeEventListener('keyup', over, true)
      }
      window.addEventListener('keydown', onKey, true)
      window.addEventListener('keyup', over, true)
    },
    [],
  )
  return useMemo(
    () => ({ press: (key: string) => void (held.current = key), release: () => void (held.current = null) }),
    [],
  )
}

/** The number while one types it. It ends once: with a value to keep, or with null. */
function NumberInput({
  slider,
  value,
  onEnd,
}: {
  slider: NumberSlider
  value: string
  onEnd: (typed: string | null, isByKey: boolean) => void
}) {
  const [draft, setDraft] = useState(value)
  /* what was there when it opened: left as it is, it changes nothing */
  const [opened] = useState(value)
  const input = useRef<HTMLInputElement>(null)
  const isOver = useRef(false)
  const typed = draft.trim() === opened ? null : typedText(slider, draft)
  const end = (text: string | null, isByKey: boolean) => {
    if (isOver.current) return
    isOver.current = true
    onEnd(text, isByKey)
  }
  const leave = useRef(() => {})
  useLayoutEffect(() => {
    leave.current = () => typed !== null && end(typed, false)
  })
  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true })
    input.current?.select()
    return () => leave.current()
  }, [])
  return (
    <Input
      ref={input}
      variant="bare"
      inputSize="auto"
      aria-label={slider.name}
      className="-my-0.5 -mr-1.5 h-[22px] w-auto min-w-9 max-w-[calc(100%-50px)] flex-none cursor-text rounded-row px-1.5 text-right outline-1 outline-ink select-text [field-sizing:content] md:text-body"
      size={Math.max(2, draft.length)}
      value={draft}
      spellCheck={false}
      autoComplete="off"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => end(typed, false)}
      onKeyDown={(e) => {
        const isEnter = e.key === 'Enter' && !isComposingEnter(e)
        if (!isEnter && !givesValueBack(e)) return
        e.preventDefault()
        e.stopPropagation()
        end(isEnter ? typed : null, true)
      }}
    />
  )
}
