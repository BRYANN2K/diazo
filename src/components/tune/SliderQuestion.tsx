import { useEffect, useId, useRef, useState } from 'react'
import type { Slider, SliderAsk } from '../../../shared/sliders'
import { getLocale, useT, type Translate } from '../../lib/i18n'
import { useMyself, whoIs } from '../../lib/presence'
import { answerSlider } from '../../lib/sliderQuestions'
import { Button } from '../ui/button'
import { RowMark } from '../ui/row-mark'
import { Tag } from '../ui/tag'
import { useNameOf, valueInWords } from './TuneGroup'
import { useOtherHand } from './use-other-hand'

const DAY_MS = 24 * 60 * 60_000

/** "14:33", and the day once it is older than one. */
const askedAt = (at: number) =>
  Date.now() - at < DAY_MS
    ? new Date(at).toLocaleTimeString(getLocale(), { hour: 'numeric', minute: '2-digit' })
    : new Date(at).toLocaleDateString(getLocale(), { day: 'numeric', month: 'short' })

/** What an agent asks about a value that a person set, under its row: its reason, and the two answers. The person
 *  asked reads "asks you" on yellow; whoever else may edit reads whom it asks, and may answer too. */
export function SliderQuestion({
  frameId,
  slider,
  ask,
  isOff,
}: {
  frameId: string
  slider: Slider
  ask: SliderAsk
  /** an agent draws the frame, or it is locked */
  isOff: boolean
}) {
  const t = useT()
  const id = useId()
  const me = useMyself()
  const [answering, setAnswering] = useState<number | null>(null)
  const isMine = whoIs({ userId: slider.setBy ?? undefined }, me) === 'you'
  const setter = useNameOf(slider.setBy, me.userId)
  /* the value that somebody else lets go of is the answer, and would go over this one */
  const isInOtherHand = useOtherHand(frameId, slider, true) !== undefined
  /* the next question has its two buttons again */
  const isDisabled = isOff || isInOtherHand || !me.userId || answering === ask.at
  const answer = (how: 'move' | 'keep') => {
    setAnswering(ask.at)
    void answerSlider(frameId, { ...slider, ask }, how, me.userId!).finally(() => setAnswering(null))
  }
  return (
    <div
      role="group"
      aria-label={t('tune.question', { slider: slider.name })}
      aria-describedby={`${id}asked`}
      data-tune-question={slider.variable}
      className="grid grid-cols-[10px_minmax(0,1fr)] gap-x-1.5 pt-1 pb-2.5 text-copy"
    >
      <span className="flex h-5 items-center">
        <RowMark who="agent" />
      </span>
      <div className="min-w-0">
        <div id={`${id}asked`}>
          <div className="flex min-h-5 flex-wrap items-center gap-x-2">
            <span className="max-w-full truncate font-medium" title={ask.by}>
              {ask.by}
            </span>
            {isMine ? (
              <Tag tone="you" data-tune-asks="you">
                {t('tune.asksYou')}
              </Tag>
            ) : (
              <span data-tune-asks="others" className="min-w-0 truncate text-ink-2">
                {t('tune.asks', { name: setter ?? t('tune.somebodyElse') })}
              </span>
            )}
            <time
              dateTime={new Date(ask.at).toISOString()}
              className="ml-auto flex-none text-caption whitespace-nowrap text-ink-3"
            >
              {askedAt(ask.at)}
            </time>
          </div>
          <p data-tune-why="" className="wrap-anywhere">
            {setWords(t, slider, isMine, setter)} {ask.why}
          </p>
          {slider.kind !== 'number' && <WouldLike slider={slider} ask={ask} />}
        </div>
        <div className="flex flex-wrap gap-1.5 pt-1.5">
          <Button size="sm" disabled={isDisabled} onClick={() => answer('move')}>
            {t('tune.moveIt')}
          </Button>
          <Button size="sm" disabled={isDisabled} onClick={() => answer('keep')}>
            {t('tune.keepMine')}
          </Button>
        </div>
      </div>
    </div>
  )
}

/** "You set Time to 18:45.", with the value it has now. */
function setWords(t: Translate, slider: Slider, isMine: boolean, setter: string | undefined): string {
  const words = { slider: slider.name, value: valueInWords(t, slider, slider.text) }
  if (isMine) return t('tune.youSet', words)
  return setter ? t('tune.theySet', { ...words, name: setter }) : t('tune.somebodySet', words)
}

/** The value it would like, in words: only a number has a line to show it on. */
function WouldLike({ slider, ask }: { slider: Slider; ask: SliderAsk }) {
  const t = useT()
  return (
    <p data-tune-would="" className="wrap-anywhere">
      {t('tune.wouldLike', { name: ask.by, value: valueInWords(t, slider, ask.text) })}
      {slider.kind === 'colour' && (
        <span
          aria-hidden
          data-tune-would-swatch=""
          className="ml-1.5 inline-block size-4 rounded-tick align-[-3px] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--ink)_25%,transparent)]"
          style={{ background: ask.text }}
        />
      )}
    </p>
  )
}

/** The questions a screen reader has heard, in this tab. */
const heard = new Set<string>()

/** Says each question once, when it comes. Coming back to it, its group reads it again. */
export function QuestionSaid({ frameId, sliders }: { frameId: string; sliders: readonly Slider[] }) {
  const t = useT()
  const me = useMyself()
  const line = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    const keyOf = ({ variable, ask }: Slider) => `${frameId} ${variable} ${ask!.at}`
    const fresh = sliders.filter((slider) => slider.ask && !heard.has(keyOf(slider)))
    if (!fresh.length || !line.current || !me.userId) return
    for (const slider of fresh) heard.add(keyOf(slider))
    line.current.textContent = fresh
      .map((slider) => {
        const { by, why } = slider.ask!
        const isMine = whoIs({ userId: slider.setBy ?? undefined }, me) === 'you'
        const about = t('tune.question', { slider: slider.name })
        return isMine ? `${t('tune.asksAbout', { name: by, slider: slider.name })}. ${why}` : `${about}. ${by}. ${why}`
      })
      .join(' ')
  }, [frameId, sliders, me, t])
  return <p ref={line} role="status" data-question-said="" className="sr-only" />
}
