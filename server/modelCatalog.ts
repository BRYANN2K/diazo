import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import { env } from './env.ts'
import { personAnthropicClient } from './personAnthropicClient.ts'
import type { BuiltinAccountKind, ModelAccount } from './modelAccounts.ts'
import packageJson from '../package.json' with { type: 'json' }
import { EFFORT_LEVELS, orderedLevels } from '../shared/effort.ts'
import {
  ACCOUNT_KIND_LABELS,
  kimiModelName,
  openaiModelName,
  wordedModelName,
  type ModelOption,
} from '../shared/modelMenu.ts'

/**
 * The models a connected account can run right now, asked of the provider
 * with the user's own credential: its ids, its names, its order. Nothing is
 * added to the answer, so what a menu offers is what the account has, and a
 * release is on it the day the provider lists it.
 *
 * The picker asks when it opens and Settings when it loads, one catalog call
 * each, well under a second on every provider. When the call fails the last
 * list this process received is served, else none, with `live: false` and a
 * message saying which: a menu never makes up for a list it could not read.
 *
 * The catalogs of Anthropic, OpenAI and Google do not say what a model can do,
 * so each of these loaders keeps a family filter of its own: the agent needs
 * tools, screenshots and room for a full turn, and a catalog lists plenty of
 * models that offer none of that (embeddings, audio, image generation,
 * realtime). Those filters admit new revisions of a known family; a new family is
 * a review, not a regex edit. OpenRouter, DeepSeek and Kimi do say it: whether a
 * model sees images and which efforts it takes come from their answer, and are
 * kept with the account for its runs (server/modelAccounts.ts).
 * A name that moves (`gemini-flash-latest`) is left out: the model behind it is
 * listed under its own.
 */

export interface ModelCatalog {
  models: ModelOption[]
  /** true when `models` is what the provider answers now; false for the last
   *  list it gave, or none */
  live: boolean
  /** why the provider's list could not be loaded, for the picker's caption */
  error?: string
}

/* the output budget resident.ts asks for per turn; a model capped lower would 400 */
const TURN_OUTPUT_TOKENS = 16_000

/** Ids shaped like something each provider's API will accept as a model. The
 *  catalog decides what is offered; the run decides what works. OpenAI is
 *  held to the reasoning families (GPT-5 and later, the o-series): the runner
 *  always sends `reasoning.effort`, which GPT-4-era models reject outright. */
export const CLAUDE_API_MODEL = /^claude-[a-z0-9][a-z0-9.-]{0,98}$/
export const OPENAI_API_MODEL = /^(?:gpt-(?:[5-9]|\d{2,})|o[1-9])[a-z0-9.-]{0,98}$/
export const GEMINI_API_MODEL = /^gemini-[a-z0-9][a-z0-9.-]{0,98}$/

/* catalog entries that are not a chat model the agent could drive */
const NOT_AN_AGENT_MODEL =
  /realtime|audio|tts|transcribe|embedding|image|moderation|search|instruct|chat|live|robotics|-latest$/

class CatalogAccessError extends Error {}

/** One catalog request. Only the provider's status crosses this boundary;
 *  the body is parsed by the caller's schema and the credential never leaves. */
async function fetchCatalog(url: URL, headers: Record<string, string>, signal: AbortSignal): Promise<unknown> {
  const res = await fetch(url, { headers, signal, redirect: 'error' })
  if (!res.ok) {
    await res.body?.cancel()
    if (res.status === 401 || res.status === 403) throw new CatalogAccessError()
    throw new Error(`catalog request failed with ${res.status}`)
  }
  return res.json()
}

/** Messages models with image input and room for a full turn, newest first.
 *  The SDK pages through `/v1/models` itself and honours ANTHROPIC_BASE_URL. */
async function anthropicModels(apiKey: string, signal: AbortSignal): Promise<ModelOption[]> {
  const client = personAnthropicClient(apiKey, { maxRetries: 0 })
  const models: (ModelOption & { createdAt: string })[] = []
  try {
    for await (const model of client.models.list({ limit: 1000 }, { signal })) {
      if (!CLAUDE_API_MODEL.test(model.id)) continue
      if (model.capabilities && !model.capabilities.image_input.supported) continue
      if (model.max_tokens != null && model.max_tokens < TURN_OUTPUT_TOKENS) continue
      models.push({ id: model.id, name: model.display_name, blurb: '', vision: true, createdAt: model.created_at })
    }
  } catch (error) {
    if (error instanceof Anthropic.APIError && (error.status === 401 || error.status === 403))
      throw new CatalogAccessError()
    throw error
  }
  return models
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
    .map(({ createdAt: _createdAt, ...model }) => model)
}

const openaiPage = z.object({ data: z.array(z.object({ id: z.string(), created: z.number() }).passthrough()) })

/** The reasoning GPT and o-series families, newest first. `/v1/models` says
 *  nothing about capabilities, so the family filter stands in; every model it
 *  admits speaks the Responses API with tools, images and a reasoning block. */
async function openaiModels(apiKey: string, signal: AbortSignal): Promise<ModelOption[]> {
  const page = openaiPage.parse(
    await fetchCatalog(new URL(env.OPENAI_MODELS_URL), { Authorization: `Bearer ${apiKey}` }, signal),
  )
  return page.data
    .filter((model) => OPENAI_API_MODEL.test(model.id) && !NOT_AN_AGENT_MODEL.test(model.id))
    .sort((a, b) => b.created - a.created || a.id.localeCompare(b.id))
    .map((model) => ({ id: model.id, name: openaiModelName(model.id), blurb: '', vision: true }))
}

const geminiPage = z.object({
  models: z.array(
    z
      .object({
        name: z.string(),
        displayName: z.string().optional(),
        supportedGenerationMethods: z.array(z.string()).default([]),
        outputTokenLimit: z.number().optional(),
      })
      .passthrough(),
  ),
  nextPageToken: z.string().optional(),
})

/** Gemini models that answer `generateContent` with room for a turn. The
 *  catalog lists newest first already; Google gives no release date to sort on. */
async function geminiModels(apiKey: string, signal: AbortSignal): Promise<ModelOption[]> {
  const models: ModelOption[] = []
  const url = new URL(env.GEMINI_MODELS_URL)
  url.searchParams.set('pageSize', '1000')
  for (let pages = 0; pages < 20; pages++) {
    const page = geminiPage.parse(await fetchCatalog(url, { 'x-goog-api-key': apiKey }, signal))
    for (const model of page.models) {
      const id = model.name.replace(/^models\//, '')
      if (!GEMINI_API_MODEL.test(id) || NOT_AN_AGENT_MODEL.test(id)) continue
      if (!model.supportedGenerationMethods.includes('generateContent')) continue
      if (model.outputTokenLimit != null && model.outputTokenLimit < TURN_OUTPUT_TOKENS) continue
      models.push({ id, name: model.displayName || id, blurb: '', vision: true })
    }
    if (!page.nextPageToken) return models
    url.searchParams.set('pageToken', page.nextPageToken)
  }
  throw new Error('Gemini catalog did not end')
}

const codexPage = z.object({
  models: z.array(
    z
      .object({
        slug: z.string(),
        display_name: z.string().optional(),
        description: z.string().optional(),
        visibility: z.string().optional(),
        input_modalities: z.array(z.string()).default([]),
      })
      .passthrough(),
  ),
})

/** What a ChatGPT subscription may run through the Codex backend, from the
 *  same undocumented catalog the Codex CLI reads: the backend answers for a
 *  CLI version it knows (`CHATGPT_CODEX_CLIENT_VERSION`), lists only what the
 *  account's plan unlocks, and says which models take images. The same
 *  reasoning-family filter applies: the transport always sends a reasoning
 *  block. The catalog's own order is kept; it carries no release date. */
async function chatgptModels(account: ModelAccount, signal: AbortSignal): Promise<ModelOption[]> {
  if (!account.accessToken) throw new CatalogAccessError()
  const url = new URL(env.CHATGPT_MODELS_URL)
  url.searchParams.set('client_version', env.CHATGPT_CODEX_CLIENT_VERSION)
  const page = codexPage.parse(
    await fetchCatalog(
      url,
      {
        Authorization: `Bearer ${account.accessToken}`,
        'User-Agent': env.CHATGPT_AUTH_USER_AGENT,
        originator: env.CHATGPT_ORIGINATOR,
        ...(account.accountId ? { 'chatgpt-account-id': account.accountId } : {}),
      },
      signal,
    ),
  )
  return page.models
    .filter(
      (model) =>
        (model.visibility ?? 'list') === 'list' &&
        model.input_modalities.includes('text') &&
        model.input_modalities.includes('image') &&
        OPENAI_API_MODEL.test(model.slug) &&
        !NOT_AN_AGENT_MODEL.test(model.slug),
    )
    .map((model) => ({
      id: model.slug,
      name: openaiModelName(model.slug, model.display_name),
      blurb: model.description ?? '',
      vision: true,
    }))
}

/* ---- the providers that say what each model can do ---- */

/** A provider's list sits beside its chat endpoint, so an operator who moves one
 *  (`KIMI_CHAT_URL`, for a key of Moonshot's China platform) moves both. */
function besideChat(chatUrl: string, path: string): URL {
  return new URL(chatUrl.replace(/\/chat\/completions\/?$/, '') + path)
}

/** The entries of `{ data: […] }` that have the shape asked for. One the
 *  provider writes otherwise is left out, and does not cost the whole list. */
function listedEntries<T>(answer: unknown, shape: z.ZodType<T, z.ZodTypeDef, unknown>): T[] {
  const { data } = z.object({ data: z.array(z.unknown()) }).parse(answer)
  return data.flatMap((entry) => {
    const parsed = shape.safeParse(entry)
    return parsed.success ? [parsed.data] : []
  })
}

const openrouterModel = z.object({
  id: z.string(),
  name: z.string(),
  created: z.number().default(0),
  architecture: z.object({
    input_modalities: z.array(z.string()),
    output_modalities: z.array(z.string()).default(['text']),
  }),
  supported_parameters: z.array(z.string()),
  top_provider: z.object({ max_completion_tokens: z.number().nullish() }).nullish(),
  reasoning: z.object({ supported_efforts: z.array(z.string()).nullish() }).nullish(),
  /* on a name that moves: the model it is today */
  alias_target: z.object({ slug: z.string() }).nullish(),
})
type OpenrouterModel = z.infer<typeof openrouterModel>

/* `~openai/gpt-sol-latest`, `openai/gpt-chat-latest`, and OpenRouter's own
   routers (`openrouter/auto`), which choose a model at each request */
const OPENROUTER_MOVES = /^~|^openrouter\/|-latest(?::|$)/

const makerOf = (id: string) => id.slice(0, id.indexOf('/'))

/** The efforts OpenRouter says a model takes: its list, any of them for a null
 *  one, no control when the model has no list at all. */
function openrouterEfforts({ reasoning }: OpenrouterModel) {
  const efforts = reasoning?.supported_efforts
  if (efforts === null) return EFFORT_LEVELS.filter((level) => level !== 'none')
  return orderedLevels(efforts ?? [])
}

/** The few models OpenRouter's menu opens on: OpenRouter keeps names that follow
 *  the current model of a line ("GPT Sol Latest"); of the models these are today,
 *  the newest one of each maker. */
function currentOfMakers(listed: readonly OpenrouterModel[], offered: readonly OpenrouterModel[]): Set<string> {
  const current = new Set(
    listed.flatMap(({ id, alias_target }) => (alias_target && !id.includes(':') ? [alias_target.slug] : [])),
  )
  const newest = new Map<string, string>()
  /* `offered` is newest first */
  for (const { id } of offered) if (current.has(id) && !newest.has(makerOf(id))) newest.set(makerOf(id), id)
  return new Set(newest.values())
}

/** What OpenRouter sells this account, newest first: the list for the key, which
 *  follows the person's own privacy and provider settings there. It says for each
 *  model whether it takes tools and images, and its efforts. A variant
 *  (`:free`, `:batch`) is the same model sold another way: it is left out beside
 *  the model itself, and `:batch`, which answers hours later, always. */
async function openrouterModels(apiKey: string, signal: AbortSignal): Promise<ModelOption[]> {
  const listed = listedEntries(
    await fetchCatalog(
      besideChat(env.OPENROUTER_CHAT_URL, '/models/user'),
      { Authorization: `Bearer ${apiKey}` },
      signal,
    ),
    openrouterModel,
  )
  const able = listed.filter(
    (model) =>
      model.supported_parameters.includes('tools') &&
      model.architecture.output_modalities.includes('text') &&
      (model.top_provider?.max_completion_tokens ?? TURN_OUTPUT_TOKENS) >= TURN_OUTPUT_TOKENS &&
      !OPENROUTER_MOVES.test(model.id),
  )
  const ids = new Set(able.map((model) => model.id))
  const offered = able
    .filter(({ id }) => {
      const [model = id, variant] = id.split(':')
      return !variant || (variant !== 'batch' && !ids.has(model))
    })
    .sort((a, b) => b.created - a.created || a.id.localeCompare(b.id))
  const first = currentOfMakers(listed, offered)
  return offered.map((model) => {
    /* "OpenAI: GPT-6.3 Astra": the maker is the blurb, as the id has it too */
    const [, maker = '', name = model.name] = /^([^:]+): (.+)$/.exec(model.name) ?? []
    return {
      id: model.id,
      name,
      blurb: maker,
      vision: model.architecture.input_modalities.includes('image'),
      efforts: openrouterEfforts(model),
      ...(first.has(model.id) ? { recommended: true } : {}),
    }
  })
}

const deepseekModel = z.object({
  id: z.string(),
  name: z.string().optional(),
  input_modalities: z.array(z.string()).default([]),
  max_output_tokens: z.number().optional(),
  effort: z.object({ supported_levels: z.array(z.string()) }).optional(),
})

/** DeepSeek's chat models, in its order. Its list says which see images and the
 *  efforts of each; tools it does not mention, since every one takes them. */
async function deepseekModels(apiKey: string, signal: AbortSignal): Promise<ModelOption[]> {
  const url = besideChat(env.DEEPSEEK_CHAT_URL, '/models')
  return listedEntries(await fetchCatalog(url, { Authorization: `Bearer ${apiKey}` }, signal), deepseekModel)
    .filter((model) => (model.max_output_tokens ?? TURN_OUTPUT_TOKENS) >= TURN_OUTPUT_TOKENS)
    .map((model) => ({
      id: model.id,
      name: wordedModelName(model.name ?? model.id),
      blurb: '',
      vision: model.input_modalities.includes('image'),
      efforts: orderedLevels(model.effort?.supported_levels ?? []),
    }))
}

/* Kimi writes the same facts in two ways: its platform with flags
   (`supports_image_in`, `think_efforts`), Kimi Code with groups (`modalities`,
   `reasoning`). Neither is whole in its documentation; both are what Kimi's own
   client reads (MoonshotAI/kimi-code, providerCatalog) */
const kimiModel = z.object({
  id: z.string(),
  display_name: z.string().nullish(),
  supports_tool_use: z.boolean().nullish(),
  supports_image_in: z.boolean().nullish(),
  think_efforts: z.object({ support: z.boolean().nullish(), valid_efforts: z.array(z.string()).nullish() }).nullish(),
  modalities: z.object({ input: z.array(z.string()).nullish() }).nullish(),
  reasoning: z.object({ effort: z.object({ valid: z.array(z.string()).nullish() }).nullish() }).nullish(),
})

function kimiOptions(answer: unknown): ModelOption[] {
  return listedEntries(answer, kimiModel)
    .filter((model) => model.supports_tool_use !== false && !/-latest$/.test(model.id))
    .map((model) => {
      const { think_efforts: flagged, reasoning } = model
      const efforts = reasoning?.effort?.valid ?? (flagged?.support ? flagged.valid_efforts : undefined)
      return {
        id: model.id,
        name: model.display_name || kimiModelName(model.id),
        blurb: '',
        vision: model.supports_image_in ?? model.modalities?.input?.includes('image') ?? false,
        efforts: orderedLevels(efforts ?? []),
      }
    })
}

/** Kimi's K models, in its order. The platform still lists the older
 *  `moonshot-v1` ones, whose windows are too small for a run. */
async function kimiModels(apiKey: string, signal: AbortSignal): Promise<ModelOption[]> {
  const url = besideChat(env.KIMI_CHAT_URL, '/models')
  const options = kimiOptions(await fetchCatalog(url, { Authorization: `Bearer ${apiKey}` }, signal))
  return options.filter((model) => model.id.startsWith('kimi-k'))
}

/** What a Kimi membership runs. Kimi Code's terms ask every tool to name itself. */
async function kimiCodeModels(apiKey: string, signal: AbortSignal): Promise<ModelOption[]> {
  const url = besideChat(env.KIMI_CODE_CHAT_URL, '/models')
  const headers = { Authorization: `Bearer ${apiKey}`, 'User-Agent': `Diazo/${packageJson.version}` }
  return kimiOptions(await fetchCatalog(url, headers, signal))
}

const keyed =
  (load: (apiKey: string, signal: AbortSignal) => Promise<ModelOption[]>): Loader =>
  (account, signal) => {
    if (!account.apiKey) throw new CatalogAccessError()
    return load(account.apiKey, signal)
  }

type Loader = (account: ModelAccount, signal: AbortSignal) => Promise<ModelOption[]>

const LOADERS: Partial<Record<BuiltinAccountKind, Loader>> = {
  chatgpt: chatgptModels,
  'anthropic-key': keyed(anthropicModels),
  'openai-key': keyed(openaiModels),
  'gemini-key': keyed(geminiModels),
  'openrouter-key': keyed(openrouterModels),
  'deepseek-key': keyed(deepseekModels),
  'kimi-key': keyed(kimiModels),
  'kimi-code': keyed(kimiCodeModels),
}

/* the last list each account's provider gave, for the times it does not answer.
   In memory only: a fresh process asks again before it has any */
const lastLists = new Map<string, ModelOption[]>()
const LAST_LISTS_MAX = 1_000

function remember(key: string, models: ModelOption[]) {
  lastLists.delete(key)
  lastLists.set(key, models)
  const oldest = lastLists.size > LAST_LISTS_MAX ? lastLists.keys().next().value : undefined
  if (oldest !== undefined) lastLists.delete(oldest)
}

/** The menu for this account: what its provider lists, or what the person of a
 *  custom provider wrote (`written`). */
export async function modelCatalogFor(account: ModelAccount, written: ModelOption[]): Promise<ModelCatalog> {
  /* a custom provider's menu is the list its person wrote, which is as live
     as it gets: Settings fetches the endpoint's own list while editing */
  if (account.custom) return { models: written, live: true }
  const kind = account.kind as BuiltinAccountKind
  const load = LOADERS[kind]
  const label = kind === 'elevenlabs-key' ? 'ElevenLabs' : ACCOUNT_KIND_LABELS[kind]
  if (!load) return { models: [], live: false }
  const key = `${account.userId}:${kind}`
  try {
    const models = await load(account, AbortSignal.timeout(8_000))
    if (models.length) {
      remember(key, models)
      return { models, live: true }
    }
    /* a plan with no eligible tier, or an answer that lost its modalities */
    lastLists.delete(key)
    return { models: [], live: false, error: `${label} lists no model the agent can run on this account.` }
  } catch (error) {
    if (error instanceof CatalogAccessError) {
      /* the list belonged to the key that is refused now */
      lastLists.delete(key)
      return { models: [], live: false, error: `${label} rejected the connected key. Reconnect it to see its models.` }
    }
    const models = lastLists.get(key) ?? []
    return {
      models,
      live: false,
      error: models.length
        ? `${label} did not answer. These are the models it listed last.`
        : `${label} did not answer, so its models are missing. Open this menu again in a moment.`,
    }
  }
}
