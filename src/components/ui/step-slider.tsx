import * as React from 'react'

import { cn } from '@/lib/utils'

/* A pick from a short ordered scale (reasoning effort): the chosen step
   named above, a pill track filled up to a round thumb, a dot at every step.
   A native range input lies over the track, so dragging, clicking a step,
   the arrow keys and screen readers all work as for any slider; its keys are
   kept from a surrounding menu, which would otherwise take the arrows. While
   a drag or a key is held the step lives here only, and `onValueChange` runs
   once, on release: a save per step passed re-rendered the menu mid-drag.
   A save that returns a promise keeps the picked step showing until it
   settles; dropping it on release flashed the old step back for the length
   of the round trip. The slider holds still meanwhile, so a second pick can
   never be shown and then lost when the first save lands.
   Two looks: `pill` stands alone in a settings card, the step named above it;
   `rail` is a section of a menu, 98px tall whatever the step: its label and
   the step on one line, a 4px rail, what each end means, and a line on what
   the step changes. In a menu ↑ and ↓ belong to the menu, so the rail leaves
   them alone. */

/* the thumb stands proud of the track, so no edge of the fill shows around it */
const TRACK = 28
const THUMB = 34
/* the rail's thumb: its hit area is the 24px row it runs in */
const KNOB = 14

interface Step {
  id: string
  name: string
  title?: string
  /** `rail`: what this step changes, in a line */
  hint?: string
}

function StepSlider({
  steps,
  value,
  onValueChange,
  label,
  variant = 'pill',
  ends,
  note,
  className,
}: {
  steps: Step[]
  value: string | undefined
  /** a promise holds the pick on screen until the save settles */
  onValueChange: (id: string) => void | Promise<unknown>
  /** names the slider for assistive tech; `rail` shows it as its caption */
  label: string
  variant?: 'pill' | 'rail'
  /** `rail`: what the lowest and the highest step lead to */
  ends?: readonly [low: string, high: string]
  /** `rail`: why there is nothing to choose, in place of the step's hint */
  note?: string
  className?: string
}) {
  const found = steps.findIndex((step) => step.id === value)
  const saved = found < 0 ? 0 : found
  /* the step under a drag or a held key, then while its save is under way */
  const [draft, setDraft] = React.useState<number | null>(null)
  const [saving, setSaving] = React.useState(false)
  const index = draft ?? saved
  const commit = () => {
    if (draft === null || saving) return
    const next = steps[draft]
    if (!next || draft === saved) {
      setDraft(null)
      return
    }
    const pending = onValueChange(next.id)
    if (!pending) {
      setDraft(null)
      return
    }
    setSaving(true)
    /* settled either way: on success `value` is the pick, on failure the old one */
    void Promise.resolve(pending)
      .catch(() => {})
      .finally(() => {
        setSaving(false)
        setDraft(null)
      })
  }
  const last = Math.max(steps.length - 1, 1)
  /* a step's centre: the track less half a thumb at each end */
  const thumb = variant === 'rail' ? KNOB : THUMB
  const at = (i: number) => `calc(${thumb / 2}px + (100% - ${thumb}px) * ${i / last})`
  const current = steps[index]
  const input = (className: string, inMenu: boolean) => (
    <input
      type="range"
      min={0}
      max={Math.max(steps.length - 1, 0)}
      step={1}
      value={index}
      aria-label={label}
      aria-valuetext={current?.name}
      disabled={saving || (inMenu && steps.length < 2)}
      aria-busy={saving}
      className={cn('absolute inset-0 size-full cursor-pointer opacity-0', className)}
      onChange={(e) => setDraft(Number(e.target.value))}
      onPointerUp={commit}
      onKeyUp={commit}
      onBlur={commit}
      onKeyDown={(e) => {
        if (inMenu && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) e.preventDefault()
        else e.stopPropagation()
      }}
    />
  )
  if (variant === 'rail')
    return (
      <div data-slot="step-slider" data-variant="rail" className={cn('flex flex-col', className)}>
        <div className="flex h-[26px] items-center justify-between gap-3">
          <span className="text-caption font-medium text-ink-3">{label}</span>
          <span data-step-name="" aria-hidden className="truncate text-body font-medium text-ink">
            {current?.name}
          </span>
        </div>
        <div className="relative h-6">
          {input('peer disabled:cursor-default', true)}
          <span aria-hidden className="pointer-events-none absolute inset-x-0 top-2.5 h-1 rounded-full bg-well" />
          {current && (
            <span
              aria-hidden
              className="pointer-events-none absolute top-2.5 left-0 h-1 rounded-full bg-action transition-[width] duration-fast ease-out"
              style={{ width: index > 0 || steps.length === 1 ? (steps.length === 1 ? '100%' : at(index)) : 0 }}
            />
          )}
          {steps.length > 1 &&
            steps.map((step, i) => (
              <span
                key={step.id}
                aria-hidden
                className={cn(
                  'pointer-events-none absolute top-2.5 size-1 -translate-x-1/2 rounded-full',
                  i < index ? 'bg-white/70' : 'bg-ink-3',
                )}
                style={{ left: at(i) }}
              />
            ))}
          {steps.length > 1 && (
            <span
              aria-hidden
              data-step-knob=""
              className="pointer-events-none absolute top-[5px] size-3.5 -translate-x-1/2 rounded-full bg-white shadow-[0_0_0_1px_var(--line),0_1px_3px_rgba(0,0,0,.4)] transition-[left] duration-fast ease-out peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-signal"
              style={{ left: at(index) }}
            />
          )}
        </div>
        {ends && (
          <div aria-hidden className={cn('flex justify-between text-meta text-ink-3', steps.length < 2 && 'invisible')}>
            <span>{ends[0]}</span>
            <span>{ends[1]}</span>
          </div>
        )}
        {/* two lines kept, so the menu holds still from one step to the next */}
        <p data-step-hint="" className="m-0 mt-1.5 min-h-[34px] text-meta text-ink-2">
          {note ?? current?.hint}
        </p>
      </div>
    )
  return (
    <div data-slot="step-slider" className={cn('flex flex-col items-center gap-2', className)}>
      <span className="text-body font-medium text-brand" aria-hidden title={current?.title}>
        {current?.name}
      </span>
      <div className="relative w-full rounded-full bg-paper-deep" style={{ height: TRACK }}>
        {/* to the thumb's centre, the thumb covering its end; the first step
            has nothing to fill, and a fill there peeked round the thumb */}
        {index > 0 && (
          <span
            aria-hidden
            className="absolute inset-y-0 left-0 rounded-full bg-brand transition-[width] duration-150"
            style={{ width: at(index) }}
          />
        )}
        {steps.map((step, i) => (
          <span
            key={step.id}
            aria-hidden
            className={cn(
              'absolute top-1/2 size-[5px] -translate-x-1/2 -translate-y-1/2 rounded-full',
              i < index ? 'bg-white/70' : 'bg-ink-faint',
              i === index && 'hidden',
            )}
            style={{ left: at(i) }}
          />
        ))}
        <span
          aria-hidden
          className="absolute top-1/2 rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,.3)] transition-[left] duration-150"
          style={{ width: THUMB, height: THUMB, left: at(index), transform: 'translate(-50%, -50%)' }}
        />
        {input('disabled:cursor-progress', false)}
      </div>
    </div>
  )
}

export { StepSlider }
