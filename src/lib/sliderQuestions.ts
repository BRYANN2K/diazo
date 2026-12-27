import { useMemo } from 'react'
import { readSliders, withSlidersOf, type Slider, type SliderAsk } from '../../shared/sliders'
import type { Frame } from '../../shared/types'
import { useIsMobile } from '@/hooks/use-mobile'
import { useAgentMoves } from './agentMoves'
import { api, ApiError } from './api'
import { closeSliderStep, historyEpoch, recordSliders, trackSave } from './history'
import { t, type Translate } from './i18n'
import { useMyself } from './presence'
import { keepSlidersNow } from './sliderEdits'
import { restOf } from './sliderSaves'
import { canEditOpenCanvas, useStore } from './store'

/**
 * What an agent asks about a slider that a person has set. The question is in the frame, beside the value
 * (`SliderAsk`), and is answered on the server, in the HTML as it is there: the first answer counts.
 */

export type AskedSlider = Slider & { ask: SliderAsk }

const NOBODY: readonly AskedSlider[] = []

/** The sliders of this frame that an agent asks you about, for the yellow square of its name. Most frames are
 *  not read at all: one look for the word, and only when their HTML changes. */
export function useAsksMe(frame: Pick<Frame, 'id' | 'html'>): readonly AskedSlider[] {
  const { userId } = useMyself()
  const canAnswer = useStore(canEditOpenCanvas)
  const isMobile = useIsMobile()
  const html = useAgentMoves((s) => s.drawings[frame.id]?.shown) ?? frame.html
  return useMemo(() => {
    if (!userId || !canAnswer || isMobile || !html.includes('data-ask=')) return NOBODY
    const asked = readSliders(html).sliders.filter((one): one is AskedSlider => !!one.ask && one.setBy === userId)
    return asked.length ? asked : NOBODY
  }, [html, userId, canAnswer, isMobile])
}

/** What the yellow square of a frame's name says. */
export function asksWords(t: Translate, asked: readonly AskedSlider[]): string | undefined {
  const [first] = asked
  if (!first) return undefined
  return asked.length > 1
    ? t('tune.questions', { count: asked.length })
    : t('tune.asksAbout', { name: first.ask.by, slider: first.name })
}

interface Answered {
  how: 'moved' | 'kept' | 'changed'
  name: string
  shown: string
}

const ANSWERED = { moved: 'tune.answeredMoved', kept: 'tune.answeredKept', changed: 'tune.answeredChanged' } as const

/** Answer a question: the agent's value goes in, or the person's stays. One step of ⌘Z, by the account `by`. */
export function answerSlider(frameId: string, slider: AskedSlider, answer: 'move' | 'keep', by: string): Promise<void> {
  /* a held arrow is over first, and would be the answer */
  keepSlidersNow()
  const answering = send(frameId, slider, answer, by)
  trackSave(answering)
  return answering
}

async function send(frameId: string, slider: AskedSlider, answer: 'move' | 'keep', by: string) {
  const { variable, name, text, setBy, ask } = slider
  const epoch = historyEpoch()
  try {
    const saved = await api.answerSlider(frameId, { variable, asked: ask.at, answer })
    showSaved(saved, variable)
    if (epoch !== historyEpoch()) return
    const rest = restOf(slider)!
    const isMove = answer === 'move'
    const after = isMove
      ? { text: ask.text, setBy: null, rest: { ...rest, left: ask.text, by: ask.by, ask: null, refused: null } }
      : { text, setBy, rest: { ...rest, ask: null, refused: ask.text } }
    const move = { frameId, variable, name, by, before: { text, setBy, rest }, after }
    recordSliders([{ ...move, ...(!isMove && { isQuestionAlone: true }) }], `answer ${variable} ${ask.at}`)
    /* whatever is pulled next is a step of its own */
    closeSliderStep('')
  } catch (error) {
    sayWhy(error, variable, name)
  }
}

function sayWhy(error: unknown, variable: string, slider: string) {
  const { pushNotice } = useStore.getState()
  if (!(error instanceof ApiError) || error.status !== 409) return pushNotice(t('tune.answerFailed'))
  const { refusal, answered, frame } = error.body as { refusal?: string; answered?: Answered; frame?: Frame }
  if (frame) showSaved(frame, variable)
  if (refusal !== 'over') return pushNotice(t('tune.answerOff'))
  if (!answered) return pushNotice(t('tune.answerOver'))
  pushNotice(t(ANSWERED[answered.how], { name: answered.name, slider, value: answered.shown || t('tune.noWord') }))
}

/** The room says it too, a moment later. */
function showSaved(saved: Frame, variable: string) {
  const s = useStore.getState()
  const local = s.canvas?.frames.find((frame) => frame.id === saved.id)
  if (!local || local.htmlDeferred || saved.id in s.streams || local.updatedAt > saved.updatedAt) return
  const html = withSlidersOf(local.html, saved.html, variable)
  if (html !== local.html) s.patchFrameLocal(local.id, { html })
}
