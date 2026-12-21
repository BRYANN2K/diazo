import { env } from './env.ts'
import packageJson from '../package.json' with { type: 'json' }
import { randomUUID } from 'node:crypto'
import type Anthropic from '@anthropic-ai/sdk'
import {
  IMAGE_NOTE,
  ModelUnavailableError,
  flattenToolResult,
  imagePart,
  isModelUnavailable,
  responseError,
} from './openaiAgent.ts'
import type { StopReason, TurnBlock, TurnRequest, TurnResult } from './openaiAgent.ts'
import type { CustomTokenParam } from '../shared/customProvider.ts'
import { fromChatCompletionsUsage } from '../shared/usage.ts'
import type { EffortLevel } from '../shared/effort.ts'

/**
 * Runs one Doop Agent turn against an OpenAI-compatible Chat Completions
 * endpoint, speaking the Anthropic message shape the agent loop is written
 * in. This is the transport behind the wide-roster providers:
 *
 *  - OpenRouter (a user's `sk-or-` key) — one key, many vendors' models;
 *  - Google Gemini (a user's AI Studio key), through Google's own
 *    OpenAI-compatibility endpoint;
 *  - DeepSeek and Kimi (Moonshot), whose own APIs speak Chat Completions,
 *    and Kimi Code, a Kimi membership's coding quota.
 *
 * The built-in providers' URLs are fixed constants: a configurable base URL
 * would be a server-side fetch target, i.e. an SSRF into whatever network
 * Doop runs on. The one exception is a custom provider, whose URL a person
 * typed; its config carries server/customProviderFetch.ts as its `fetch`,
 * which only reaches public addresses unless the operator allows more.
 *
 * Chat Completions shares the Responses API's one real impedance mismatch:
 * `role: 'tool'` messages are text-only, so images inside tool results are
 * re-attached as a following user message (openaiAgent's flattenToolResult).
 * On top of that this transport carries the roster's second mismatch: some
 * models cannot see images at all. With `vision: false` every image — tool
 * result or user block — is replaced by a text note here, at the one choke
 * point all seven image-producing tools pass through, so no request can 400
 * on a modality the model lacks.
 *
 * DeepSeek and Kimi think out loud in `reasoning_content` and refuse (400) a
 * tool-calling conversation that drops it from an earlier assistant turn.
 * The reasoning rides the run's history as a `thinking` block and goes back
 * out where the config asks for it (`echoReasoning`).
 */

export const OPENROUTER_URL = env.OPENROUTER_CHAT_URL
export const GEMINI_OPENAI_URL = env.GEMINI_OPENAI_CHAT_URL
export const DEEPSEEK_URL = env.DEEPSEEK_CHAT_URL
export const KIMI_URL = env.KIMI_CHAT_URL
export const KIMI_CODE_URL = env.KIMI_CODE_CHAT_URL

export const IMAGE_OMITTED_NOTE = '[image omitted — the selected model cannot view images]'

const APP_ORIGIN = env.BETTER_AUTH_URL

export interface ChatCompletionsConfig {
  /** one of the fixed URL constants above, or a custom provider's URL — which
   *  then comes with the guarded `fetch` */
  url: string
  headers: Record<string, string>
  model: string
  /** for error messages, e.g. "OpenRouter" */
  label: string
  /** false = strip every image into a text note before sending */
  vision: boolean
  /** true = send earlier turns' reasoning back as `reasoning_content` */
  echoReasoning?: boolean
  /** the field the output budget goes in; `max_tokens` when unset */
  tokenParam?: CustomTokenParam
  /** how hard the model thinks, in its provider's own word (shared/effort.ts);
   *  unset sends nothing, for a model with no effort control */
  effort?: EffortLevel
  /** the field the effort goes in: `reasoning_effort` when unset, or
   *  OpenRouter's `reasoning: { effort }` */
  effortParam?: 'reasoning_effort' | 'reasoning'
  /** true = ask for OpenRouter's usage accounting, which adds the billed cost */
  usageAccounting?: boolean
  /** the transport for the request; the global fetch when unset */
  fetch?: (url: string, init: RequestInit) => Promise<Response>
}

export function openrouterConfig(apiKey: string, model: string, vision: boolean): ChatCompletionsConfig {
  return {
    url: OPENROUTER_URL,
    /* the attribution headers are how OpenRouter credits the calling app */
    headers: { Authorization: `Bearer ${apiKey}`, 'HTTP-Referer': APP_ORIGIN, 'X-Title': 'Diazo' },
    model,
    label: 'OpenRouter',
    vision,
    effortParam: 'reasoning',
    usageAccounting: true,
  }
}

export function geminiConfig(apiKey: string, model: string, vision: boolean): ChatCompletionsConfig {
  return {
    url: GEMINI_OPENAI_URL,
    headers: { Authorization: `Bearer ${apiKey}` },
    model,
    label: 'Gemini',
    vision,
  }
}

export function deepseekConfig(apiKey: string, model: string, vision: boolean): ChatCompletionsConfig {
  return {
    url: DEEPSEEK_URL,
    headers: { Authorization: `Bearer ${apiKey}` },
    model,
    label: 'DeepSeek',
    vision,
    echoReasoning: true,
  }
}

export function kimiConfig(apiKey: string, model: string, vision: boolean): ChatCompletionsConfig {
  return {
    url: KIMI_URL,
    headers: { Authorization: `Bearer ${apiKey}` },
    model,
    label: 'Kimi',
    vision,
    echoReasoning: true,
  }
}

export function kimiCodeConfig(apiKey: string, model: string, vision: boolean): ChatCompletionsConfig {
  return {
    url: KIMI_CODE_URL,
    /* Kimi Code's terms ask every tool to name itself truthfully; a disguised
       client can cost the member their plan */
    headers: { Authorization: `Bearer ${apiKey}`, 'User-Agent': `Diazo/${packageJson.version}` },
    model,
    label: 'Kimi Code',
    vision,
    echoReasoning: true,
  }
}

/* ---------------------------------------------------------------- */
/* Anthropic messages -> Chat Completions messages                  */
/* ---------------------------------------------------------------- */

type ChatPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }

type ChatMessage =
  | { role: 'system' | 'user'; content: string | ChatPart[] }
  | { role: 'assistant'; content: string | null; tool_calls?: ChatToolCall[]; reasoning_content?: string }
  | { role: 'tool'; tool_call_id: string; content: string }

interface ChatToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

function toMessages(
  system: string,
  messages: Anthropic.MessageParam[],
  vision: boolean,
  echoReasoning = false,
): ChatMessage[] {
  const out: ChatMessage[] = [{ role: 'system', content: system }]
  for (const message of messages) {
    if (typeof message.content === 'string') {
      out.push(
        message.role === 'assistant'
          ? { role: 'assistant', content: message.content }
          : { role: 'user', content: message.content },
      )
      continue
    }
    if (message.role === 'assistant') {
      const texts: string[] = []
      const thoughts: string[] = []
      const calls: ChatToolCall[] = []
      for (const block of message.content) {
        if (block.type === 'text') texts.push(block.text)
        else if (block.type === 'thinking') thoughts.push(block.thinking)
        else if (block.type === 'tool_use') {
          calls.push({
            id: block.id,
            type: 'function',
            function: { name: block.name, arguments: JSON.stringify(block.input ?? {}) },
          })
        }
      }
      out.push({
        role: 'assistant',
        content: texts.length > 0 ? texts.join('\n') : null,
        ...(calls.length > 0 ? { tool_calls: calls } : {}),
        ...(echoReasoning && thoughts.length > 0 ? { reasoning_content: thoughts.join('\n') } : {}),
      })
      continue
    }
    /* a user message: tool results first (they must directly follow the
       assistant's tool_calls), then any remaining text/images, then the
       images the text-only tool messages had to leave behind */
    const userParts: ChatPart[] = []
    const trailingImages: ChatPart[] = []
    for (const block of message.content) {
      switch (block.type) {
        case 'tool_result': {
          const { text, images } = flattenToolResult(block)
          out.push({
            role: 'tool',
            tool_call_id: block.tool_use_id,
            content: vision
              ? text
              : text.replaceAll('[image returned — see the attached image below]', IMAGE_OMITTED_NOTE),
          })
          if (vision) {
            for (const image of images) {
              if (image.type === 'input_image')
                trailingImages.push({ type: 'image_url', image_url: { url: image.image_url } })
            }
          }
          break
        }
        case 'text':
          userParts.push({ type: 'text', text: block.text })
          break
        case 'image': {
          if (!vision) {
            userParts.push({ type: 'text', text: IMAGE_OMITTED_NOTE })
            break
          }
          const image = imagePart(block.source as never)
          if (image && image.type === 'input_image') {
            userParts.push({ type: 'image_url', image_url: { url: image.image_url } })
          }
          break
        }
        default:
          break
      }
    }
    if (userParts.length > 0) out.push({ role: 'user', content: userParts })
    if (trailingImages.length > 0) {
      out.push({ role: 'user', content: [...trailingImages, { type: 'text', text: IMAGE_NOTE }] })
    }
  }
  return out
}

/** The resident's tools as Chat Completions takes them. Exported for tests. */
export function toTools(tools: Anthropic.Tool[]): unknown[] {
  return tools.map((tool) => ({
    type: 'function',
    function: { name: tool.name, description: tool.description ?? '', parameters: tool.input_schema },
  }))
}

/* ---------------------------------------------------------------- */
/* Chat Completions output -> Anthropic blocks                      */
/* ---------------------------------------------------------------- */

interface CompletionBody {
  /** the model that ran (OpenRouter names the routed one) */
  model?: string
  usage?: unknown
  /* OpenRouter reports some failures as an error object on a 200 */
  error?: { message?: string } | null
  choices?: {
    finish_reason?: string
    message?: {
      content?: string | null
      reasoning_content?: string | null
      refusal?: string | null
      tool_calls?: { id?: string; function?: { name?: string; arguments?: string } }[]
    }
  }[]
}

function fromCompletion(body: CompletionBody, label: string, model = ''): TurnResult {
  if (body.error?.message) {
    throw isModelUnavailable(body.error.message)
      ? new ModelUnavailableError(`${label}: ${body.error.message}`)
      : new Error(`${label}: ${body.error.message}`)
  }
  const choice = body.choices?.[0]
  if (!choice?.message) throw new Error(`${label} returned an empty response`)
  const content: TurnBlock[] = []
  /* kept for the next request, never shown: the signature is Anthropic's and
     this block never reaches the Messages API */
  if (choice.message.reasoning_content) {
    content.push({ type: 'thinking', thinking: choice.message.reasoning_content, signature: '' })
  }
  if (choice.message.content) content.push({ type: 'text', text: choice.message.content })
  const refused = Boolean(choice.message.refusal)
  let toolCalls = 0
  for (const call of choice.message.tool_calls ?? []) {
    toolCalls++
    let input: unknown
    try {
      input = call.function?.arguments ? JSON.parse(call.function.arguments) : {}
    } catch {
      /* a malformed argument blob becomes an empty call; the tool's own
         validation then returns a usable error to the model */
      input = {}
    }
    content.push({
      type: 'tool_use',
      id: call.id || `call_${randomUUID()}`,
      name: call.function?.name || 'unknown',
      input: input as Record<string, unknown>,
    })
  }
  const truncated = choice.finish_reason === 'length'
  const stop: StopReason = refused ? 'refusal' : toolCalls > 0 ? 'tool_use' : truncated ? 'max_tokens' : 'end_turn'
  /* a response with nothing in it would end the loop silently; make it a
     visible failure instead */
  if (!content.some((block) => block.type !== 'thinking') && !refused)
    throw new Error(`${label} returned an empty response`)
  const ran = body.model || model
  return {
    content,
    stop_reason: stop,
    ...(body.usage && ran ? { usage: fromChatCompletionsUsage(ran, body.usage) } : {}),
  }
}

/* ---------------------------------------------------------------- */
/* transport                                                        */
/* ---------------------------------------------------------------- */

function effortField({ effort, effortParam }: ChatCompletionsConfig) {
  if (!effort) return {}
  return effortParam === 'reasoning' ? { reasoning: { effort } } : { reasoning_effort: effort }
}

export async function runChatCompletionsTurn(config: ChatCompletionsConfig, req: TurnRequest): Promise<TurnResult> {
  const send = config.fetch ?? fetch
  /* the built-in providers stream when the run follows the text live; a
     custom provider's endpoint may not, so it answers in one piece */
  const streaming = Boolean(req.onText) && !config.fetch
  const res = await send(config.url, {
    method: 'POST',
    headers: {
      ...config.headers,
      'Content-Type': 'application/json',
      ...(streaming ? { Accept: 'text/event-stream' } : {}),
    },
    body: JSON.stringify({
      model: config.model,
      messages: toMessages(req.system, req.messages, config.vision, config.echoReasoning),
      tools: toTools(req.tools),
      tool_choice: 'auto',
      [config.tokenParam ?? 'max_tokens']: req.maxTokens,
      ...effortField(config),
      ...(config.usageAccounting ? { usage: { include: true } } : {}),
      ...(streaming ? { stream: true, stream_options: { include_usage: true } } : {}),
    }),
    ...(req.signal ? { signal: req.signal } : {}),
  })
  if (!res.ok) throw await responseError(res, config.label)
  const body = streaming ? await readCompletionStream(res, req.onText) : ((await res.json()) as CompletionBody)
  return fromCompletion(body, config.label, config.model)
}

interface CompletionChunk {
  model?: string
  usage?: unknown
  error?: { message?: string } | null
  choices?: {
    finish_reason?: string | null
    /* Kimi reports the usage on the last choice rather than the chunk */
    usage?: unknown
    delta?: {
      content?: string | null
      reasoning_content?: string | null
      refusal?: string | null
      tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[]
    }
  }[]
}

/**
 * A streamed Chat Completions answer, put back together into the body the
 * one-shot request returns: text and reasoning joined, each tool call's
 * argument fragments joined by index. Text goes to `onText` as it arrives.
 */
export async function readCompletionStream(res: Response, onText?: (delta: string) => void): Promise<CompletionBody> {
  if (!res.body) throw new Error('The model returned no response body')
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let content = ''
  let reasoning = ''
  let refusal = ''
  let finish: string | undefined
  let model: string | undefined
  let usage: unknown
  let error: { message?: string } | undefined
  const calls = new Map<number, { id?: string; name: string; args: string }>()
  const take = (chunk: CompletionChunk) => {
    if (chunk.error?.message) error = chunk.error
    if (chunk.model) model = chunk.model
    if (chunk.usage) usage = chunk.usage
    const choice = chunk.choices?.[0]
    if (!choice) return
    if (choice.usage) usage = choice.usage
    if (choice.finish_reason) finish = choice.finish_reason
    const delta = choice.delta
    if (!delta) return
    if (delta.content) {
      content += delta.content
      onText?.(delta.content)
    }
    if (delta.reasoning_content) reasoning += delta.reasoning_content
    if (delta.refusal) refusal += delta.refusal
    for (const call of delta.tool_calls ?? []) {
      const at = call.index ?? calls.size
      const held = calls.get(at) ?? { name: '', args: '' }
      if (call.id) held.id = call.id
      if (call.function?.name) held.name += call.function.name
      if (call.function?.arguments) held.args += call.function.arguments
      calls.set(at, held)
    }
  }
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let cut = buffer.indexOf('\n')
    for (; cut >= 0; cut = buffer.indexOf('\n')) {
      const line = buffer.slice(0, cut).trim()
      buffer = buffer.slice(cut + 1)
      if (!line.startsWith('data:')) continue
      const payload = line.slice(5).trim()
      if (!payload || payload === '[DONE]') continue
      try {
        take(JSON.parse(payload) as CompletionChunk)
      } catch {
        /* a keep-alive or a malformed line carries nothing we need */
      }
    }
  }
  const toolCalls = [...calls.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, call]) => ({ ...(call.id ? { id: call.id } : {}), function: { name: call.name, arguments: call.args } }))
  return {
    ...(model ? { model } : {}),
    ...(usage ? { usage } : {}),
    ...(error ? { error } : {}),
    choices: [
      {
        ...(finish ? { finish_reason: finish } : {}),
        message: {
          content: content || null,
          ...(reasoning ? { reasoning_content: reasoning } : {}),
          ...(refusal ? { refusal } : {}),
          ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
        },
      },
    ],
  }
}

/* exported for tests */
export const _internal = { toMessages, toTools, fromCompletion, readCompletionStream }
