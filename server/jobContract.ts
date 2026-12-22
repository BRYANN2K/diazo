import type Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import { parseRunnerPick, type RunnerPick } from '../shared/agentRunner.ts'
import { tokenUsageSchema } from '../shared/usage.ts'
import type { LoopJob } from './agentLoop.ts'

/**
 * What a worker and the web process say to each other about one run
 * (docs/runs.md, Modes): JSON over HTTP, on `/agent-jobs/<id>/<verb>`. The
 * tools are MCP on the same path. Everything on the wire is declared here; a
 * worker in another language needs nothing else of this repository.
 */

export const JOBS_PATH = '/agent-jobs'

/** Keys in the `_meta` of a tool call and of its result. */
export const CALL_ID = 'doop/call'
export const HALT = 'doop/halt'
export const DONE = 'doop/done'

/* ---- open ---- */

/** The connection to run on: whose account, and the pick they made. Never a
 *  credential: the worker reads it from the database. */
export interface JobModel {
  payerId?: string
  pick?: RunnerPick
}

export type OpenAnswer =
  /** work it */
  | { status: 'job'; job: LoopJob; model: JobModel }
  /** not now: hand it back and leave it alone for that long */
  | { status: 'wait'; retryMs: number }
  /** the web process works this one itself, and has its lease */
  | { status: 'kept' }
  /** nothing is left to do */
  | { status: 'gone' }

const toolSchema = z.custom<Anthropic.Tool>(
  (value) => z.object({ name: z.string(), input_schema: z.object({}).passthrough() }).safeParse(value).success,
)
const promptSchema = z.custom<Anthropic.MessageParam['content']>(
  (value) => typeof value === 'string' || Array.isArray(value),
)

export const openAnswerSchema: z.ZodType<OpenAnswer, z.ZodTypeDef, unknown> = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('job'),
    job: z.object({
      kind: z.enum(['design', 'chat']),
      canvasId: z.string(),
      system: z.array(z.object({ text: z.string(), cache: z.boolean().optional() })),
      tools: z.array(toolSchema),
      prompt: promptSchema,
      maxTurns: z.number().int().positive(),
      maxTokens: z.number().int().positive(),
    }),
    model: z.object({
      payerId: z.string().optional(),
      pick: z
        .unknown()
        .transform((value) => parseRunnerPick(value))
        .optional(),
    }),
  }),
  z.object({ status: z.literal('wait'), retryMs: z.number().nonnegative() }),
  z.object({ status: z.literal('kept') }),
  z.object({ status: z.literal('gone') }),
])

/* ---- progress ---- */

const progressEventSchema = z.discriminatedUnion('type', [
  /** words of the model, in order */
  z.object({ type: z.literal('text'), text: z.string() }),
  /** the connection to the model dropped, and is tried again */
  z.object({ type: z.literal('interrupted'), attempt: z.number().int().positive() }),
  /** a model turn ended; its words were sent as `text` before */
  z.object({ type: z.literal('turn'), usage: tokenUsageSchema.optional() }),
])
export type ProgressEvent = z.infer<typeof progressEventSchema>

/** Batches are numbered from 1; one already taken is answered and ignored. */
export const progressSchema = z.object({
  n: z.number().int().positive(),
  events: z.array(progressEventSchema).max(1_000),
})
export type ProgressBatch = z.infer<typeof progressSchema>

/* ---- next ---- */

export const nextSchema = z.object({
  /** as for a tool call: the same id when it is sent again */
  id: z.string().min(1).max(200),
  stopReason: z.string().nullable(),
  words: z.string(),
})
export type NextRequest = z.infer<typeof nextSchema>

export const nextAnswerSchema = z.object({ nudge: z.string().optional() })
export type NextAnswer = z.infer<typeof nextAnswerSchema>

/* ---- settle ---- */

export const settleSchema = z.discriminatedUnion('end', [
  z.object({
    end: z.enum(['finished', 'refused', 'exhausted', 'crashed']),
    turns: z.number().int().nonnegative(),
    summary: z.string(),
    error: z
      .object({ kind: z.enum(['auth', 'configuration', 'unavailable', 'other']), message: z.string().max(2_000) })
      .optional(),
  }),
  /** the run went past its wall clock */
  z.object({ end: z.literal('timeout'), afterMs: z.number().nonnegative() }),
])
export type SettleRequest = z.infer<typeof settleSchema>
