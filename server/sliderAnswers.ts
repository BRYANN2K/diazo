import { AsyncLocalStorage } from 'node:async_hooks'
import type { HeldSlider } from './sliderGuard.ts'
import { heldSliderLines } from './sliderReading.ts'
import { store } from './store.ts'

/** Two answers about sliders that nobody keeps for long: what the agent that is writing is told of the values
 *  that stayed, and what a person is told who answers a question that somebody else has answered. */

/* ---- to the agent ---- */

interface HeldIn {
  canvasId: string
  frame: string
  held: HeldSlider[]
}

/* a tool may write through a component, a library or an effect: whatever it calls is heard here */
const calls = new AsyncLocalStorage<Map<string, HeldIn>>()

/** The guard held these values in a frame, inside the tool call that wrote it. */
export function noteHeld(canvasId: string, frame: { id: string; name: string }, held: HeldSlider[]) {
  if (held.length) calls.getStore()?.set(frame.id, { canvasId, frame: frame.name, held })
}

/** Runs one tool call, then says what was held back while it ran, if anything. */
export async function withHeldNotes<T>(run: () => T | Promise<T>, add: (result: T, note: string) => T): Promise<T> {
  const heard = new Map<string, HeldIn>()
  const result = await calls.run(heard, async () => run())
  if (!heard.size) return result
  const lines: string[] = []
  for (const { canvasId, frame, held } of heard.values()) {
    const canvas = store.getCanvas(canvasId)
    if (!canvas) continue
    if (heard.size > 1) lines.push(`In ${JSON.stringify(frame.slice(0, 60))}:`)
    lines.push(...(await heldSliderLines(canvas, held)))
  }
  return lines.length ? add(result, `SLIDERS: ${lines.join('\n')}`) : result
}

/* ---- to a person ---- */

/** How a question ended: the agent's value went in, the person's stayed, or somebody chose another one. */
export interface SliderAnswer {
  how: 'moved' | 'kept' | 'changed'
  /** who answered */
  name: string
  /** the value it has since, as one reads it */
  shown: string
}

const MOST_ANSWERS = 1000
const answers = new Map<string, SliderAnswer>()
const answerKey = (frameId: string, variable: string, asked: number) => `${frameId} ${variable} ${asked}`

export function noteAnswer(frameId: string, variable: string, asked: number, answer: SliderAnswer) {
  answers.set(answerKey(frameId, variable, asked), answer)
  if (answers.size > MOST_ANSWERS) answers.delete(answers.keys().next().value!)
}

export const answerTo = (frameId: string, variable: string, asked: number): SliderAnswer | undefined =>
  answers.get(answerKey(frameId, variable, asked))
