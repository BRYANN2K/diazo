import { useCallback, useId, useLayoutEffect, useMemo, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { openAskThread } from '../../lib/askField'
import {
  askState,
  placeKey,
  runOf,
  SLIDER_AGENT,
  type AskFacts,
  type AskPlace,
  type AskState,
  type SliderAsk,
} from '../../lib/askForSlider'
import { openAskView } from '../../lib/askOpen'
import { useT } from '../../lib/i18n'
import { givesValueBack, isComposingEnter } from '../../lib/keys'
import { answerRun } from '../../lib/runAnswer'
import {
  askForSome,
  dropSliderAsk,
  factsNow,
  inField,
  leaveSliderField,
  leaveSliderPlace,
  MAX_ASK_WORDS,
  openSliderField,
  sendSliderAsk,
  useSliderAsks,
  writeSliderAsk,
} from '../../lib/sliderAsks'
import { noSlider, waitInWords, whyInWords } from '../../lib/sliderAskWords'
import { useStore } from '../../lib/store'
import { RunQuestion } from '../RunQuestion'
import { Button } from '../ui/button'
import { IconButton } from '../ui/icon-button'
import { PlusIcon, XIcon } from '../ui/icons'
import { Input } from '../ui/input'
import { Note } from '../ui/note'
import { RowMark } from '../ui/row-mark'
import { Tooltip } from '../ui/tooltip'
import { cn } from '@/lib/utils'

/** One request of a group, and where it stands. */
interface Shown {
  ask: SliderAsk
  state: AskState
}
export interface GroupAsks {
  place: AskPlace
  /** those that have a row: the words one typed */
  rows: readonly Shown[]
  /** the one that is written */
  field: SliderAsk | null
  /** "Give me some" */
  some: Shown | null
}

/** What was asked here, by whoever sits at this browser. `slidersOf`: the variables that have a row in this group,
 *  so that the row of a request goes in the same picture as the row of its slider comes. */
export function useGroupAsks(place: AskPlace, slidersOf: AskFacts['slidersOf']): GroupAsks {
  const key = placeKey(place)
  const asks = useSliderAsks((s) => s.asks)
  const here = useMemo(() => asks.filter((ask) => placeKey(ask.place) === key), [asks, key])
  /* as text: an agent that writes tells a hundred things that move no request */
  const told = useStore(() =>
    here.length ? JSON.stringify(here.map((ask) => askState(ask, factsNow(slidersOf)))) : '[]',
  )
  return useMemo(() => {
    const states = JSON.parse(told) as AskState[]
    const all = here.map((ask, at): Shown => ({ ask, state: states[at]! }))
    const isShown = ({ state }: Shown) => !['here', 'gone', 'reading'].includes(state.is)
    return {
      place,
      rows: all.filter((one) => one.ask.step === 'sent' && one.ask.words !== null && isShown(one)),
      field: here.find(inField) ?? null,
      some: all.filter((one) => one.ask.words === null && isShown(one)).at(-1) ?? null,
    }
  }, [told, here, place])
}

/* ---- "+" ---- */

/** At the right of the title of the group. Off, it can still be reached, and says why. */
export function AskPlus({ asks: { place, field }, off }: { asks: GroupAsks; off: string | null }) {
  const t = useT()
  const id = useId()
  return (
    <>
      <Tooltip label={off ?? t('tune.ask')} side="bottom">
        <IconButton
          size="sm"
          data-tune-plus=""
          data-on={field ? true : undefined}
          title=""
          aria-label={t('tune.ask')}
          aria-expanded={!!field}
          aria-disabled={off ? true : undefined}
          aria-describedby={off ? id : undefined}
          className={cn('-mr-1.5', off && 'cursor-default text-ink-2 hover:bg-transparent')}
          onClick={off ? undefined : () => openSliderField(place)}
        >
          <PlusIcon size="rail" />
        </IconButton>
      </Tooltip>
      <span id={id} hidden>
        {off}
      </span>
    </>
  )
}

const focusPlus = (from: Element | null) =>
  (from?.closest('section') ?? document).querySelector<HTMLElement>('[data-tune-plus]')?.focus({ preventScroll: true })

/* ---- under the last row ---- */

/** The requests that wait, then the field. */
export function TuneAsks({ asks: { place, rows, field, some }, isEmpty }: { asks: GroupAsks; isEmpty: boolean }) {
  const t = useT()
  if (!rows.length && !field && (isEmpty || !isWaiting(some?.state))) return null
  return (
    <div data-tune-requests="">
      {rows.map(({ ask, state }) => (
        <AskRow key={ask.id} ask={ask} state={state} />
      ))}
      {/* others may still come */}
      {!isEmpty && some && isWaiting(some.state) && (
        <AskBox ask={some.ask} label={t('tune.title')} className="py-1">
          <Waiting ask={some.ask} state={some.state} />
        </AskBox>
      )}
      {!isEmpty && some && isAsking(some.state) && <Asking ask={some.ask} state={some.state} />}
      {field && <AskField key={placeKey(place)} ask={field} />}
    </div>
  )
}

type Is<K extends AskState['is']> = Extract<AskState, { is: K }>
const isWaiting = (state: AskState | undefined): state is Is<'next' | 'making'> =>
  state?.is === 'next' || state?.is === 'making'
const isAsking = (state: AskState): state is Is<'asks'> | Is<'plan'> => state.is === 'asks' || state.is === 'plan'

/** A group without a slider: it says so, and one press asks for some. */
export function NoSliders({ asks: { place, some }, off }: { asks: GroupAsks; off: string | null }) {
  const t = useT()
  const id = useId()
  const state = some?.state
  const isSending = state?.is === 'sending'
  const why = state?.is === 'over' ? whyInWords(t, state.why, state.agent) : null
  const button = (
    <Button
      size="sm"
      data-tune-some=""
      aria-disabled={off || isSending ? true : undefined}
      aria-describedby={off ? id : undefined}
      className={cn('self-start', off && 'cursor-default text-ink-2')}
      onClick={off || isSending ? undefined : () => askForSome(place)}
    >
      {t(isSending ? 'ask.sending' : 'tune.giveSome')}
    </Button>
  )
  return (
    <div data-tune-none="" className="flex flex-col gap-2 pb-1 text-body">
      <p className="m-0 text-ink-2">{t('tune.noneYet')}</p>
      {some && why !== null && (
        <AskBox ask={some.ask} label={t('tune.noneYet')} className="flex items-start gap-1">
          <Why text={why} className="min-w-0 flex-1 pt-0.5" />
          <PutAway ask={some.ask} label={t('tune.noneYet')} />
        </AskBox>
      )}
      {some?.ask.error && <Note tone="error">{some.ask.error}</Note>}
      {some && isWaiting(state) ? (
        <AskBox ask={some.ask} label={t('tune.title')} className="flex h-7 items-center">
          <Waiting ask={some.ask} state={state} />
        </AskBox>
      ) : some && state && isAsking(state) ? (
        <Asking ask={some.ask} state={state} />
      ) : off ? (
        <Tooltip label={off} side="bottom">
          {button}
        </Tooltip>
      ) : (
        button
      )}
      <span id={id} hidden>
        {off}
      </span>
    </div>
  )
}

/* ---- the field ---- */

function AskField({ ask }: { ask: SliderAsk }) {
  const t = useT()
  const id = useId()
  const { place, step, error } = ask
  const words = ask.words ?? ''
  const key = placeKey(place)
  const input = useRef<HTMLInputElement>(null)
  const focusAt = useSliderAsks((s) => s.focusAt)
  const isSending = step === 'sending'

  /* one that was there before does not take the keyboard as it comes back into view */
  const focused = useRef(words === '' ? 0 : focusAt)
  useLayoutEffect(() => {
    if (focused.current === focusAt) return
    focused.current = focusAt
    input.current?.focus({ preventScroll: true })
  }, [focusAt])
  /* the line above the bar has these words for as long as the field shows. A field that goes away loses the
     focus without a word */
  useLayoutEffect(() => {
    useSliderAsks.setState({ field: key })
    return () => {
      useSliderAsks.setState((s) => (s.field === key ? { field: null } : s))
      queueMicrotask(() => useSliderAsks.getState().field !== key && leaveSliderPlace(key))
    }
  }, [key])

  return (
    <div data-tune-field="" className="py-1">
      <div className="relative">
        <Input
          ref={input}
          inputSize="sm"
          className="pr-14"
          aria-label={t('tune.askField')}
          aria-describedby={`${id}hint ${id}how`}
          aria-invalid={error ? true : undefined}
          maxLength={MAX_ASK_WORDS}
          value={words}
          readOnly={isSending}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => writeSliderAsk(ask.id, e.target.value)}
          onBlur={() => leaveSliderField(ask.id)}
          onKeyDown={(e) => {
            const isEnter = e.key === 'Enter' && !isComposingEnter(e)
            if (!isEnter && !givesValueBack(e)) return
            e.preventDefault()
            e.stopPropagation()
            if (isEnter) return void (!e.repeat && sendSliderAsk(ask.id))
            if (isSending) return
            focusPlus(e.currentTarget)
            dropSliderAsk(ask.id)
          }}
        />
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-caption text-ink-2"
        >
          {isSending ? null : 'Enter'}
        </span>
      </div>
      <p className="m-0 mt-1.5" id={`${id}hint`}>
        {error ? (
          <Note tone="error">{error}</Note>
        ) : (
          <Note className="text-ink-2">
            {isSending
              ? t('ask.sending')
              : words.length >= MAX_ASK_WORDS
                ? t('tune.askMost', { count: MAX_ASK_WORDS })
                : t('tune.askHint')}
          </Note>
        )}
      </p>
      {/* the line above the bar, for who does not see it */}
      <span id={`${id}how`} hidden>
        {t('tune.askHow', { name: SLIDER_AGENT })}
      </span>
    </div>
  )
}

/* ---- the row of one request ---- */

/** What these keys do on the canvas never happens from a row. */
const KEYS_OF_THE_ROW = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'Backspace',
  'Delete',
])

/** The place of a request in the group. It takes the focus of the field it comes from, and gives it to its slider. */
function AskBox({
  ask,
  label,
  className,
  children,
}: {
  ask: SliderAsk
  label: string
  className?: string
  children: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const { id } = ask
  useLayoutEffect(() => {
    const el = box.current
    if (useSliderAsks.getState().focusId === id) {
      useSliderAsks.setState({ focusId: null })
      el?.focus({ preventScroll: true })
    }
    const section = el?.closest('section')
    return () => {
      if (!el?.contains(document.activeElement)) return
      /* once the rows have drawn. Out of view for a moment, it is still there, and keeps it */
      queueMicrotask(() => {
        if (!el.isConnected && section?.isConnected) focusAfter(section, id)
      })
    }
  }, [id])
  return (
    <div
      ref={box}
      role="group"
      tabIndex={-1}
      aria-label={label}
      data-tune-ask={id}
      className={cn(
        'rounded-tick outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
        className,
      )}
      onKeyDown={(e: KeyboardEvent) => {
        if (e.metaKey || e.ctrlKey || e.altKey || !KEYS_OF_THE_ROW.has(e.key)) return
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      {children}
    </div>
  )
}

/** The focus of a row that went: on the same request drawn another way, else on the slider that came, else on "+". */
function focusAfter(section: Element, id: string): void {
  const same = section.querySelector<HTMLElement>(`[data-tune-ask="${id}"]`)
  if (same) return same.focus({ preventScroll: true })
  const { runs, runEvents } = useStore.getState()
  const run = runOf({ id }, runs)
  const added = (run ? (runEvents[run.id] ?? []) : []).flatMap((event) =>
    event.type === 'sliders' ? event.payload.added : [],
  )
  for (const variable of added) {
    const row = section.querySelector(`[data-tune-row="${variable}"]`)
    const value =
      row?.querySelector<HTMLElement>('[role="slider"], [role="switch"], [role="radio"][aria-checked="true"], input') ??
      row?.querySelector<HTMLElement>('[role="radio"]')
    if (value) return value.focus({ preventScroll: true })
  }
  focusPlus(section)
}

function AskRow({ ask, state }: { ask: SliderAsk; state: AskState }) {
  const t = useT()
  const words = ask.words ?? ''
  if (isWaiting(state))
    return (
      <AskBox ask={ask} label={words} className="pb-1.5 text-body">
        <Words>{words}</Words>
        <div aria-hidden data-tune-dashes="" className="mt-[7px] mb-2 border-t border-dashed border-edge" />
        <Waiting ask={ask} state={state} />
      </AskBox>
    )
  if (isAsking(state)) return <Asking ask={ask} state={state} />
  if (state.is !== 'over') return null
  return (
    <AskBox ask={ask} label={noSlider(t, words)} className="pb-2 text-body">
      <Failed words={words} end={<PutAway ask={ask} label={noSlider(t, words)} />} />
      <Why text={whyInWords(t, state.why, state.agent)} className="pl-4.5" />
    </AskBox>
  )
}

const Words = ({ children }: { children: string }) => (
  <p className="m-0 max-w-full truncate pt-[3px]" title={children}>
    {children}
  </p>
)

/** Whose turn it is: a cyan square that blinks, or a white one that does not. */
function Waiting({ ask, state }: { ask: SliderAsk; state: Is<'next' | 'making'> }) {
  const t = useT()
  const isAtWork = state.is === 'making'
  return (
    <p className="m-0 flex min-w-0 items-center gap-2 text-ink-2" data-tune-wait={state.is}>
      <RowMark
        who="agent"
        className={isAtWork ? 'motion-safe:animate-[stream-pulse_1.4s_ease-in-out_infinite]' : 'bg-white'}
      />
      <span className="min-w-0">{waitInWords(t, ask, state)}</span>
    </p>
  )
}

/** "No slider for the clouds". Our words take a second line, and what one typed is whole there too. */
function Failed({ words, end }: { words: string; end?: ReactNode }) {
  const t = useT()
  return (
    <div className="flex items-start gap-2">
      <span aria-hidden className="mt-[5px] size-2.5 flex-none bg-danger" />
      <p className="m-0 min-w-0 flex-1 pt-[1px] wrap-anywhere text-danger">{noSlider(t, words)}</p>
      {end}
    </div>
  )
}

/** Text that somebody else wrote: on two lines at most, and whole under the pointer. */
const Why = ({ text, className }: { text: string; className?: string }) => (
  <Tooltip label={text} side="bottom" className="wrap-anywhere">
    <p data-tune-ask-why="" className={cn('m-0 line-clamp-2 text-ink-2 wrap-anywhere', className)}>
      {text}
    </p>
  </Tooltip>
)

function PutAway({ ask, label }: { ask: SliderAsk; label: string }) {
  const t = useT()
  return (
    <IconButton
      size="inset"
      aria-label={`${t('tune.putAway')}. ${label}`}
      title={t('tune.putAway')}
      className="-mr-0.5"
      onClick={(e) => {
        focusPlus(e.currentTarget)
        dropSliderAsk(ask.id)
      }}
    >
      <XIcon size="rail" />
    </IconButton>
  )
}

/** What the agent asks before it makes one, with its choices, or the way to where one answers. */
function Asking({ ask, state }: { ask: SliderAsk; state: Is<'asks'> | Is<'plan'> }) {
  const t = useT()
  const { id, words } = ask
  const openThread = useCallback(() => {
    const { canvas } = useStore.getState()
    if (!canvas) return
    openAskThread(canvas.id, id)
    openAskView(canvas.id, 'ask')
  }, [id])
  if (state.is === 'plan')
    return (
      <AskBox ask={ask} label={words ?? t('tune.title')} className="flex flex-col items-start gap-1.5 pb-2 text-body">
        {words !== null && <Words>{words}</Words>}
        <p className="m-0 flex min-w-0 items-center gap-2 text-ink-2">
          <RowMark who="you" />
          <span className="min-w-0">{t('tune.planWaits')}</span>
        </p>
        <Button size="sm" data-tune-thread="" onClick={openThread}>
          {t('tune.openInAgent')}
        </Button>
      </AskBox>
    )
  const { question, runId } = state
  return (
    <AskBox ask={ask} label={noSlider(t, words)} className="pb-2 text-body">
      {words !== null && <Failed words={words} />}
      <div className={cn('flex flex-col items-start gap-1.5', words !== null && 'pl-4.5')}>
        <p data-tune-ask-question="" className="m-0 max-w-full wrap-anywhere whitespace-pre-wrap text-ink-2">
          {question.text}
        </p>
        {question.options ? (
          <RunQuestion
            key={question.id ?? question.text}
            question={question}
            hideText
            hideField
            onAnswer={(answer) => {
              /* its buttons go: the row keeps the focus */
              document.querySelector<HTMLElement>(`[data-tune-ask="${id}"]`)?.focus({ preventScroll: true })
              return answerRun(runId, answer)
            }}
          />
        ) : (
          <Button size="sm" data-tune-thread="" onClick={openThread}>
            {t('tune.answerInAgent')}
          </Button>
        )}
      </div>
    </AskBox>
  )
}

/** What became of the requests, for a screen reader: in a region that is always there, once each. */
export function SliderAskSaid() {
  const said = useSliderAsks((s) => s.said)
  return (
    <p role="status" data-tune-ask-said="" className="sr-only">
      {said}
    </p>
  )
}
