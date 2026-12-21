import type Anthropic from '@anthropic-ai/sdk'
import { cleanRunSteps, MAX_RUN_STEPS, MIN_RUN_STEPS, type RunEvent, type RunStepsPayload } from '../shared/runs.ts'
import * as runs from './runs.ts'

/**
 * The steps the design loop says it goes through (docs/runs.md, Steps): two
 * to six labels said once, then the one it is on. They reach its runs as
 * `steps` events and as `progress` on their rows. Only what the agent says is
 * recorded: a run that says none shows none.
 */

export const STEP_TOOLS: Anthropic.Tool[] = [
  {
    name: 'set_steps',
    description:
      'Say the steps you will go through, once and early, when the work has several parts: two to six short labels in plain words ("Header", "Pricing table", "Check on a phone"). The people watching see which one you are on: you are on the first as soon as you say them, and start_step moves you to the next. Skip it for a small change.',
    input_schema: {
      type: 'object',
      properties: {
        steps: {
          type: 'array',
          items: { type: 'string' },
          minItems: MIN_RUN_STEPS,
          maxItems: MAX_RUN_STEPS,
          description: 'The labels in order, two to four words each',
        },
      },
      required: ['steps'],
    },
  },
  {
    name: 'start_step',
    description: 'Say which of your steps you start now, once you have said them with set_steps.',
    input_schema: {
      type: 'object',
      properties: { step: { type: 'number', description: 'Its number, 1 for the first' } },
      required: ['step'],
    },
  },
]

interface Outcome {
  ok: boolean
  text: string
}

const refuse = (text: string): Outcome => ({ ok: false, text })

const isSteps = (event: RunEvent): event is Extract<RunEvent, { type: 'steps' }> => event.type === 'steps'

const listed = ({ steps, current }: RunStepsPayload) =>
  `${steps.map((step, i) => `${i + 1}. ${step}`).join(', ')} (you are on ${current})`

/** The steps the runs of one execution have said, and what the agent adds. */
export class SaidSteps {
  private constructor(
    private readonly runIds: readonly string[],
    private readonly said: Map<string, RunStepsPayload>,
  ) {}

  /** Read back what a run said before it was cut off or waited on an answer. */
  static async of(runIds: readonly string[]): Promise<SaidSteps> {
    const said = new Map<string, RunStepsPayload>()
    for (const id of runIds) {
      if (!runs.getRun(id)?.progress) continue
      const last = (await runs.readEventsOfTypes(id, ['steps'], { last: 1 })).at(-1)
      if (last && isSteps(last)) said.set(id, last.payload)
    }
    return new SaidSteps(runIds, said)
  }

  /** What an agent that starts over is told, so that it does not repeat them. */
  note(): string {
    const [first] = this.said.values()
    if (!first) return ''
    return `The steps you already said for this work: ${listed(first)}. Do not say them again; call start_step as you go on.`
  }

  /** A step tool's result; undefined for any other tool. */
  execute(block: Anthropic.ToolUseBlockParam): Anthropic.ToolResultBlockParam | undefined {
    const input = (block.input ?? {}) as Record<string, unknown>
    const outcome =
      block.name === 'set_steps' ? this.say(input.steps) : block.name === 'start_step' ? this.start(input.step) : null
    if (!outcome) return undefined
    return {
      type: 'tool_result',
      tool_use_id: block.id,
      content: outcome.text,
      ...(outcome.ok ? {} : { is_error: true }),
    }
  }

  private say(given: unknown): Outcome {
    const [first] = this.said.values()
    if (first) return refuse(`your steps are already said: ${listed(first)}. Call start_step as you go on.`)
    const steps = cleanRunSteps(given)
    if (!steps) return refuse(`steps is ${MIN_RUN_STEPS} to ${MAX_RUN_STEPS} different short labels`)
    for (const id of this.runIds) this.record(id, { steps, current: 1 })
    return { ok: true, text: `steps said: ${listed({ steps, current: 1 })}` }
  }

  private start(given: unknown): Outcome {
    const [first] = this.said.values()
    if (!first) return refuse('say your steps with set_steps first')
    const current = Number(given)
    if (!Number.isInteger(current) || current < 1 || current > first.steps.length)
      return refuse(`step is a number from 1 to ${first.steps.length}`)
    for (const [id, { steps, current: before }] of this.said) {
      if (current !== before && current <= steps.length) this.record(id, { steps, current })
    }
    return { ok: true, text: `on step ${current} of ${first.steps.length}` }
  }

  private record(runId: string, payload: RunStepsPayload) {
    this.said.set(runId, payload)
    runs.setSteps(runId, payload)
  }
}
