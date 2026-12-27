import { useLayoutEffect, useRef, useState } from 'react'
import { isSameValue, MAX_WORD, shownValue, textFor, type PlainSlider } from '../../../shared/sliders'
import { useT } from '../../lib/i18n'
import { givesValueBack, isComposingEnter } from '../../lib/keys'
import { Input } from '../ui/input'
import { SliderRow, type SliderRowProps } from './SliderRow'

/** A word, in a compact field. Enter and leaving the field keep it, Esc does not, and Enter and Esc give the
 *  focus to the row, where ⌘Z is the canvas's. What one types stays when somebody else changes the word. */
export function WordRow(props: SliderRowProps<PlainSlider>) {
  const { slider, text, off, onKeep } = props
  const t = useT()
  const word = text === null ? '' : shownValue(slider, text)
  /* null: nobody types, and the field has the word of the frame */
  const [draft, setDraft] = useState<string | null>(null)
  const typing = useRef<{ from: string; typed: string } | null>(null)
  const input = useRef<HTMLInputElement>(null)

  function type(typed: string) {
    typing.current = { from: typing.current?.from ?? word, typed }
    setDraft(typed)
  }
  /** It ends once: the field that loses the focus after Enter has nothing left to keep. */
  function end(isKept: boolean) {
    const last = typing.current
    typing.current = null
    setDraft(null)
    if (!isKept || !last || last.typed === last.from) return
    const next = textFor(slider, last.typed)
    if (next !== null && (text === null || !isSameValue(slider, next, text))) onKeep(next)
  }
  function openField() {
    input.current?.focus({ preventScroll: true })
    input.current?.select()
  }
  /* a field that goes away loses the focus without a word */
  const leave = useRef(() => {})
  useLayoutEffect(() => {
    leave.current = () => end(true)
  })
  useLayoutEffect(() => () => leave.current(), [])

  return (
    <SliderRow {...props} onEnter={openField}>
      {(about) => (
        <Input
          ref={input}
          variant="bare"
          inputSize="auto"
          className="h-7 w-33 flex-none rounded-row bg-fill px-2 text-ellipsis focus:outline-1 focus:-outline-offset-1 focus:outline-ink group-focus-visible/tune:outline-2 group-focus-visible/tune:outline-offset-2 group-focus-visible/tune:outline-ink md:text-body"
          value={draft ?? word}
          title={draft ?? word}
          placeholder={text === null ? t('tune.mixed') : undefined}
          maxLength={MAX_WORD}
          /* a word that is being typed when an agent begins to draw is still one's own, and waits for its end */
          readOnly={off !== null && draft === null}
          spellCheck={false}
          autoComplete="off"
          {...about}
          onChange={(e) => type(e.target.value)}
          onBlur={() => end(true)}
          onKeyDown={(e) => {
            const isEnter = e.key === 'Enter' && !isComposingEnter(e)
            if (!isEnter && !givesValueBack(e)) return
            e.preventDefault()
            e.stopPropagation()
            end(isEnter)
            e.currentTarget.closest<HTMLElement>('[data-tune-row]')?.focus({ preventScroll: true })
          }}
        />
      )}
    </SliderRow>
  )
}
