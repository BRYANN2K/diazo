import type Anthropic from '@anthropic-ai/sdk'
import { ModelAuthError, ModelConfigurationError, ModelUnavailableError, type AgentModel } from './agentModel.ts'
import { executeGuardedBatch } from './guardedBatch.ts'
import { retryModelTurn } from './modelTurnRetry.ts'
import type { TokenUsage } from '../shared/usage.ts'

/**
 * The model loop of the Diazo Agent, for a design run and a chat run alike
 * (docs/runs.md, Modes). It asks the model, runs the tool calls it answers
 * with, and says how the run ended. It knows nothing of the canvas: all of
 * that is behind `LoopHost`, which the web process implements
 * (server/resident.ts). Inline, the loop calls it directly; in a worker, over
 * the run's own endpoint (server/jobClient.ts).
 */

/** What the loop works from, prepared by the web process. Plain JSON. */
export interface LoopJob {
  kind: 'design' | 'chat'
  canvasId: string
  /** the system prompt; `cache` marks a prefix worth caching */
  system: { text: string; cache?: boolean }[]
  tools: Anthropic.Tool[]
  /** the first message */
  prompt: Anthropic.MessageParam['content']
  maxTurns: number
  /** the output budget of one model turn */
  maxTokens: number
}

/** A model turn that ended. */
export interface TurnReport {
  content: readonly { type: string; text?: string }[]
  usage?: TokenUsage
}

export interface CallAnswer {
  result: Anthropic.ToolResultBlockParam
  /** why the host refuses every other call of this turn */
  halt?: string
  /** the run has what it came for: no model turn follows */
  done?: boolean
}

/** The model stopped calling tools. */
export interface Pause {
  stopReason: string | null
  words: string
}

export interface LoopError {
  /** `auth`, `configuration` and `unavailable` are for the person to fix */
  kind: 'auth' | 'configuration' | 'unavailable' | 'other'
  message: string
}

export interface LoopOutcome {
  end: 'finished' | 'refused' | 'exhausted' | 'crashed'
  turns: number
  /** the words it ended on */
  summary: string
  error?: LoopError
  /** why it crashed, in a sentence for the person, when the side that ran it knows */
  reason?: string
}

/** What the loop needs from the side that holds the canvas. */
export interface LoopHost {
  /** aborted once the run is over for this loop: stopped, or no longer its own */
  readonly signal: AbortSignal
  over(): boolean
  /** the model's text as it streams */
  text(delta: string): void
  /** the model connection dropped and is tried again */
  interrupted(attempt: number): void
  turn(report: TurnReport): void | Promise<void>
  call(block: Anthropic.ToolUseBlockParam): Promise<CallAnswer>
  /** something to do before the run may finish, said as a message; nothing when it may */
  next(pause: Pause): Promise<string | undefined>
  settle(outcome: LoopOutcome): Promise<void>
}

export const STOPPED = 'This task has been stopped.'

/** The result of a call that was not run. */
export function skipped(block: Anthropic.ToolUseBlockParam, reason: string): Anthropic.ToolResultBlockParam {
  return {
    type: 'tool_result',
    tool_use_id: block.id,
    content: `Skipped ${block.name}. ${reason}`,
    is_error: true,
  }
}

/** The words of one message, without its tool calls. */
export function wordsOf(content: Anthropic.MessageParam['content']): string {
  if (typeof content === 'string') return content.trim()
  return content
    .flatMap((block) => (block.type === 'text' ? block.text : []))
    .join(' ')
    .trim()
}

/** What went wrong, for the host to say it. */
export function loopError(err: unknown): LoopError {
  const kind =
    err instanceof ModelConfigurationError
      ? 'configuration'
      : err instanceof ModelAuthError
        ? 'auth'
        : err instanceof ModelUnavailableError
          ? 'unavailable'
          : 'other'
  return { kind, message: err instanceof Error ? err.message : String(err) }
}

/** Work a job to its end and tell the host. A run that is over (stopped, or
 *  taken back) settles nothing. */
export async function runLoop(job: LoopJob, model: Pick<AgentModel, 'run'>, host: LoopHost): Promise<void> {
  const messages: Anthropic.MessageParam[] = [{ role: 'user', content: job.prompt }]
  const progress = { turns: 0 }
  let end: LoopOutcome['end'] | undefined
  let error: LoopError | undefined
  try {
    end = await converse(job, model, host, messages, progress)
  } catch (err) {
    /* the work of a run that is over is settled already; whatever its last
       turn threw is noise, not a crash to report */
    if (host.over()) return
    end = 'crashed'
    error = loopError(err)
    console.error(`[resident] ${job.kind === 'chat' ? 'chat run' : 'run'} errored`, err)
  }
  if (!end) return
  const last = messages.at(-1)
  const summary = last?.role === 'assistant' ? wordsOf(last.content) : ''
  await host.settle({ end, turns: progress.turns, summary, ...(error ? { error } : {}) })
}

/** The turns of a run: how they ended, or undefined once the run is over. */
async function converse(
  job: LoopJob,
  model: Pick<AgentModel, 'run'>,
  host: LoopHost,
  messages: Anthropic.MessageParam[],
  progress: { turns: number },
): Promise<LoopOutcome['end'] | undefined> {
  let done = false
  for (let turn = 0; turn < job.maxTurns; turn++) {
    if (host.over()) return undefined
    if (done) return 'finished'
    const res = await retryModelTurn(
      () =>
        model.run({
          maxTokens: job.maxTokens,
          system: job.system,
          tools: job.tools,
          messages,
          signal: host.signal,
          onText: (delta) => host.text(delta),
        }),
      {
        isCanceled: () => host.over(),
        onRetry: (attempt) => {
          console.warn(
            `[resident] ${job.kind === 'chat' ? 'chat model' : 'model connection'} interrupted canvas=${job.canvasId} turn=${turn + 1} retry=${attempt}`,
          )
          host.interrupted(attempt)
        },
      },
    )
    await host.turn({ content: res.content, ...(res.usage ? { usage: res.usage } : {}) })
    if (host.over()) return undefined
    if (res.stop_reason === 'refusal') return 'refused'

    messages.push({ role: 'assistant', content: res.content })
    progress.turns = turn + 1
    const toolBlocks = res.content.filter((block): block is Anthropic.ToolUseBlockParam => block.type === 'tool_use')
    console.log(
      `[resident] ${job.kind === 'chat' ? 'chat turn' : 'response'} canvas=${job.canvasId} turn=${progress.turns} stop=${res.stop_reason} tools=${toolBlocks.map((block) => block.name).join(',') || 'none'}`,
    )

    /* A response can contain a complete tool_use block even when its stop
       reason is max_tokens. The Messages protocol still requires an immediate
       tool_result for every emitted tool id, so content blocks — not
       stop_reason — are authoritative for tool execution. */
    if (toolBlocks.length > 0) {
      const batch = await runBatch(job, host, toolBlocks)
      messages.push({ role: 'user', content: batch.results })
      done = batch.done
      continue
    }
    const nudge = await host.next({ stopReason: res.stop_reason, words: wordsOf(res.content) })
    if (nudge === undefined) return 'finished'
    messages.push({ role: 'user', content: nudge })
  }
  return 'exhausted'
}

/**
 * The tool calls of one turn. Models may emit an import and design mutations
 * in one parallel batch: imports run first and every other call is deferred
 * to the next turn, when the model can inspect the imported source. If access
 * is blocked, the whole remainder is skipped. Results keep protocol order.
 */
async function runBatch(
  job: LoopJob,
  host: LoopHost,
  blocks: readonly Anthropic.ToolUseBlockParam[],
): Promise<{ results: Anthropic.ToolResultBlockParam[]; done: boolean }> {
  const isImport = (block: Anthropic.ToolUseBlockParam) => block.name === 'import_webpage'
  const importing = job.tools.some((tool) => tool.name === 'import_webpage') && blocks.some(isImport)
  let halt: string | undefined
  let importFailure: string | undefined
  let done = false
  const results = await executeGuardedBatch<Anthropic.ToolUseBlockParam, Anthropic.ToolResultBlockParam>(blocks, {
    priority: (block) => (importing && isImport(block) ? 1 : 0),
    blocked: (block) => {
      if (host.over()) return STOPPED
      if (halt) return halt
      if (!importing) return undefined
      if (importFailure) return importFailure
      return isImport(block)
        ? undefined
        : 'The website import must be inspected before any design changes. Continue on the next turn by calling screenshot_frame on the imported source.'
    },
    skipped,
    execute: async (block) => {
      const answer = await host.call(block)
      halt = answer.halt
      done = answer.done === true
      if (isImport(block) && answer.result.is_error && !halt)
        importFailure =
          'The website import failed. Correct the tool error and retry the import before making design changes.'
      return answer.result
    },
  })
  return { results, done }
}
