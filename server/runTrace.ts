import type Anthropic from '@anthropic-ai/sdk'
import { store } from './store.ts'
import * as runs from './runs.ts'
import { describeStep, toRunEffort, type Run } from '../shared/runs.ts'
import type { TokenUsage } from '../shared/usage.ts'
import type { AgentModel } from './agentModel.ts'

/**
 * What one resident execution tells its runs (docs/runs.md): the model's text
 * as it streams, each tool call as a step with the frames it touched, plans,
 * questions, usage and errors. One execution can serve several runs (every
 * card a batch claimed), so each event goes to each of them.
 */

export interface ToolCall {
  id: string
  name: string
  input: unknown
}

export interface ToolOutcome {
  is_error?: boolean
  content?: unknown
}

/** The first line of a tool's error, for the step that failed. */
function errorLine(content: unknown): string | undefined {
  const text =
    typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content.map((part) => (part && typeof part === 'object' && 'text' in part ? String(part.text) : '')).join(' ')
        : ''
  const line = text.split('\n')[0]?.trim()
  return line ? line.slice(0, 200) : undefined
}

/** The model id a picked model runs, from its label ("ChatGPT (gpt-5, high
 *  effort)" is gpt-5): the label is the one place every provider names it. */
export function modelIdOf(model: Pick<AgentModel, 'label'>): string | undefined {
  return /\(([^,)]+)/.exec(model.label)?.[1]?.trim() || undefined
}

/** The effort a picked model's label names ("…, xhigh effort)"), on the run's four notches. */
export function effortOf(model: Pick<AgentModel, 'label'>): Run['effort'] {
  return toRunEffort(/,\s*([a-z]+) effort\)/i.exec(model.label)?.[1]?.toLowerCase())
}

export class RunTrace {
  readonly text: runs.TextStream
  /** text reached the runs during the current model turn */
  private streamed = false

  constructor(
    private readonly canvasId: string,
    private readonly runIds: () => readonly string[],
  ) {
    this.text = runs.textStream(runIds)
  }

  ids(): readonly string[] {
    return this.runIds()
  }

  /** The model's streamed text: handed to the adapters as `onText`. */
  readonly onText = (delta: string) => {
    this.streamed = true
    this.text.push(delta)
  }

  /** What the execution runs on, written on each run row. */
  attach(model: AgentModel, agentRunId: string) {
    const fields = {
      provider: model.provider,
      agentRunId,
      ...(modelIdOf(model) ? { model: modelIdOf(model) } : {}),
      ...(effortOf(model) ? { effort: effortOf(model) } : {}),
    }
    for (const id of this.ids()) {
      const run = runs.getRun(id)
      /* the pick the person made names the model better than a label does */
      runs.updateRun(id, run?.model && run.provider === model.provider ? { ...fields, model: run.model } : fields)
    }
  }

  /** A model turn ended: what it said reaches the runs now. A transport
   *  that could not stream (a desktop harness, a custom endpoint) has its
   *  words sent here in one piece. */
  turnEnded(content: readonly { type: string; text?: string }[] | string) {
    if (!this.streamed) {
      const text =
        typeof content === 'string'
          ? content
          : content
              .filter((block) => block.type === 'text' && block.text)
              .map((block) => block.text)
              .join('\n')
      if (text.trim()) this.text.push(text)
    }
    this.text.flush()
    this.streamed = false
  }

  usage(usage: TokenUsage | undefined) {
    if (!usage) return
    /* the turn's words come first, so a usage line never splits them */
    this.text.flush()
    const share = this.ids().length || 1
    for (const id of this.ids()) {
      runs.addUsage(id, {
        tokensIn: Math.round((usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens) / share),
        tokensOut: Math.round(usage.outputTokens / share),
        ...(usage.costUsd !== undefined ? { costUsd: usage.costUsd / share } : {}),
      })
    }
  }

  /** The execution's priced cost, shared between its runs. */
  cost(costUsd: number | undefined) {
    if (costUsd === undefined) return
    const share = this.ids().length || 1
    for (const id of this.ids()) runs.addCost(id, costUsd / share)
  }

  /** Why the execution failed, told to the runs it fails: not to one that
   *  waits on the answer to a question it asked. */
  error(reason: string, retryable: boolean, runIds: readonly string[] = this.ids()) {
    this.text.flush()
    for (const id of runIds) runs.emit(id, { type: 'error', payload: { reason, retryable } })
  }

  /**
   * Run one tool call as a step: step_start, the call, step_end, then a
   * frame_touched for every frame it changed or created, and the question a
   * reply to a comment asked. The plans and questions a run waits on are
   * told by the loop that runs it (runLifecycle.agentAsked).
   */
  async step<R extends ToolOutcome>(
    call: ToolCall,
    touched: () => Iterable<string>,
    execute: () => Promise<R>,
  ): Promise<R> {
    this.text.flush()
    const input = (call.input && typeof call.input === 'object' ? call.input : {}) as Record<string, unknown>
    const frameId = typeof input.frame_id === 'string' ? input.frame_id : undefined
    const frame = frameId ? store.getFrame(frameId) : undefined
    const summary = describeStep(call.name, input, frame?.canvasId === this.canvasId ? frame.name : undefined)
    for (const id of this.ids()) {
      runs.emit(id, {
        type: 'step_start',
        payload: { stepId: call.id, tool: call.name, summary, ...(frame ? { frameId: frame.id } : {}) },
      })
      /* a rewrite lands minutes later, in one write: the run is on the frame from here */
      if (frame && call.name === 'begin_frame_rewrite') runs.addFrames(id, [frame.id])
    }
    const before = new Set(touched())
    const existed = new Set(store.getCanvas(this.canvasId)?.frames.map((f) => f.id) ?? [])
    let result: R
    try {
      result = await execute()
    } catch (err) {
      const detail = err instanceof Error ? err.message.slice(0, 200) : undefined
      for (const id of this.ids()) {
        runs.emit(id, {
          type: 'step_end',
          payload: { stepId: call.id, tool: call.name, ok: false, ...(detail ? { detail } : {}) },
        })
      }
      throw err
    }
    const detail = result.is_error ? errorLine(result.content) : undefined
    for (const id of this.ids()) {
      runs.emit(id, {
        type: 'step_end',
        payload: { stepId: call.id, tool: call.name, ok: !result.is_error, ...(detail ? { detail } : {}) },
      })
    }
    for (const touchedId of touched()) {
      if (before.has(touchedId)) continue
      const name = store.getFrame(touchedId)?.name
      for (const id of this.ids()) {
        runs.touchFrame(id, touchedId, {
          ...(name ? { name } : {}),
          ...(existed.has(touchedId) ? {} : { created: true }),
        })
      }
    }
    if (!result.is_error) this.afterTool(call.name, input)
    return result
  }

  private afterTool(tool: string, input: Record<string, unknown>) {
    const isQuestion = Array.isArray(input.choices) || Array.isArray(input.ideas)
    if (tool !== 'reply_to_comment' || !isQuestion || typeof input.text !== 'string') return
    const text = input.text.trim()
    if (text) for (const id of this.ids()) runs.emit(id, { type: 'question', payload: { text } })
  }
}

/** The tool_use blocks of a turn, in the shape a step takes. */
export function toolCall(block: Anthropic.ToolUseBlockParam): ToolCall {
  return { id: block.id, name: block.name, input: block.input }
}
