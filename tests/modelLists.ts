import type { KnownModel } from '../shared/knownModels.ts'
import type { EffortLevel } from '../shared/effort.ts'

/**
 * The lists of the providers that say what each model can do, short and in each
 * one's own words. OpenRouter's entries are cut from its public list and
 * DeepSeek's from its documentation; Kimi's two are written as Kimi's own client
 * reads them. `KNOWN` is what Diazo must understand of them.
 */

/** Each of these kinds, and the variable that moves its provider. */
export const LISTING_PROVIDERS = {
  'openrouter-key': 'OPENROUTER_CHAT_URL',
  'deepseek-key': 'DEEPSEEK_CHAT_URL',
  'kimi-key': 'KIMI_CHAT_URL',
  'kimi-code': 'KIMI_CODE_CHAT_URL',
} as const

export type ListingKind = keyof typeof LISTING_PROVIDERS
export type ModelLists = Partial<Record<ListingKind, unknown[]>>

interface OpenrouterFacts {
  created: number
  tools?: boolean
  input?: string[]
  output?: string[]
  room?: number | null
  /** undefined: the model has no reasoning at all */
  efforts?: string[] | null
  alias?: string
}

function openrouter(id: string, name: string, facts: OpenrouterFacts) {
  const { created, tools = true, input = ['text'], output = ['text'], room = 65_536, efforts, alias } = facts
  return {
    id,
    name,
    created,
    architecture: { input_modalities: input, output_modalities: output, tokenizer: 'Other' },
    supported_parameters: ['max_tokens', 'temperature', ...(tools ? ['tools', 'tool_choice'] : [])],
    top_provider: { context_length: 256_000, max_completion_tokens: room, is_moderated: false },
    ...(efforts === undefined ? {} : { reasoning: { mandatory: false, supported_efforts: efforts } }),
    ...(alias ? { alias_target: { slug: alias } } : {}),
  }
}

const SEES = ['text', 'image']

export const MODEL_LISTS = {
  'openrouter-key': [
    openrouter('google/gemini-3.7-flash', 'Google: Gemini 3.7 Flash', { created: 700, input: SEES, efforts: null }),
    openrouter('moonshotai/kimi-k3', 'MoonshotAI: Kimi K3', {
      created: 800,
      input: SEES,
      efforts: ['max', 'high', 'low'],
    }),
    openrouter('moonshotai/kimi-k3.1-pro', 'MoonshotAI: Kimi K3.1 Pro', {
      created: 950,
      input: SEES,
      efforts: ['max', 'high', 'low'],
    }),
    openrouter('z-ai/glm-5.3', 'Z.ai: GLM 5.3', { created: 850, efforts: ['high'] }),
    openrouter('moonshotai/kimi-k2.6', 'MoonshotAI: Kimi K2.6', { created: 600, input: SEES }),
    openrouter('deepseek/deepseek-v4-pro', 'DeepSeek: DeepSeek V4 Pro', { created: 750, efforts: ['xhigh', 'high'] }),
    /* no room said is no reason to leave a model out */
    openrouter('qwen/qwen3.8-max-0902', 'Qwen: Qwen3.8 Max', { created: 900, input: SEES, efforts: null, room: null }),
    /* the same model sold another way: out beside the model, and `:batch` always */
    openrouter('z-ai/glm-5.3:free', 'Z.ai: GLM 5.3 (free)', { created: 850, efforts: ['high'] }),
    openrouter('acme/night-1:batch', 'Acme: Night 1 (batch)', { created: 940 }),
    /* sold in one way only: in */
    openrouter('acme/gift-1:free', 'Acme: Gift 1 (free)', { created: 500 }),
    /* names that move: out, and the current model of each line leads */
    openrouter('~moonshotai/kimi-latest', 'MoonshotAI: Kimi Latest', {
      created: 999,
      alias: 'moonshotai/kimi-k3.1-pro',
    }),
    openrouter('~moonshotai/kimi-lite-latest', 'MoonshotAI: Kimi Lite Latest', {
      created: 999,
      alias: 'moonshotai/kimi-k3',
    }),
    openrouter('~z-ai/glm-latest', 'Z.ai: GLM Latest', { created: 999, alias: 'z-ai/glm-5.3' }),
    openrouter('openai/gpt-chat-latest', 'OpenAI: GPT Chat Latest', { created: 999 }),
    openrouter('openrouter/auto', 'Auto Router', { created: 999, input: SEES }),
    /* nothing an agent can work with: no tools, no text, no room for a turn */
    openrouter('acme/poet-1', 'Acme: Poet 1', { created: 960, tools: false }),
    openrouter('acme/painter-1', 'Acme: Painter 1', { created: 960, output: ['image'] }),
    openrouter('acme/tiny-1', 'Acme: Tiny 1', { created: 960, room: 4_096 }),
    /* an entry with another shape costs itself, not the list */
    { id: 'acme/odd-1', name: 'Acme: Odd 1' },
  ],
  'deepseek-key': [
    {
      id: 'deepseek-flash',
      object: 'model',
      name: 'deepseek-v4.1-flash',
      input_modalities: SEES,
      max_output_tokens: 384_000,
      effort: { supported_levels: ['low', 'high', 'max'] },
    },
    {
      id: 'deepseek-v4-pro',
      object: 'model',
      name: 'deepseek-v4-pro',
      input_modalities: ['text'],
      max_output_tokens: 384_000,
      effort: { supported_levels: ['high', 'max'] },
    },
  ],
  'kimi-key': [
    {
      id: 'kimi-k3.1-pro',
      object: 'model',
      supports_image_in: true,
      supports_reasoning: true,
      think_efforts: { support: true, valid_efforts: ['low', 'high', 'max'], default_effort: 'high' },
    },
    { id: 'kimi-k3', object: 'model', supports_image_in: false, supports_reasoning: true },
    { id: 'kimi-k2-say', object: 'model', supports_image_in: true, supports_tool_use: false },
    { id: 'moonshot-v1-128k', object: 'model', supports_image_in: false },
  ],
  'kimi-code': [
    {
      id: 'k3.1-pro',
      display_name: 'Kimi K3.1 Pro',
      modalities: { input: SEES, output: ['text'] },
      reasoning: { effort: { valid: ['low', 'high', 'max'], default: 'high' } },
    },
    { id: 'k3', display_name: 'Kimi K3', modalities: { input: ['text'] } },
  ],
} satisfies Record<ListingKind, unknown[]>

const known = (id: string, vision: boolean, ...efforts: EffortLevel[]): KnownModel => ({ id, vision, efforts })

/** The same models as an account keeps them, in the menu's order. */
export const KNOWN: Record<ListingKind, KnownModel[]> = {
  'openrouter-key': [
    known('moonshotai/kimi-k3.1-pro', true, 'low', 'high', 'max'),
    known('qwen/qwen3.8-max-0902', true, 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'),
    known('z-ai/glm-5.3', false, 'high'),
    known('moonshotai/kimi-k3', true, 'low', 'high', 'max'),
    known('deepseek/deepseek-v4-pro', false, 'high', 'xhigh'),
    known('google/gemini-3.7-flash', true, 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'),
    known('moonshotai/kimi-k2.6', true),
    known('acme/gift-1:free', false),
  ],
  'deepseek-key': [known('deepseek-flash', true, 'low', 'high', 'max'), known('deepseek-v4-pro', false, 'high', 'max')],
  'kimi-key': [known('kimi-k3.1-pro', true, 'low', 'high', 'max'), known('kimi-k3', false)],
  'kimi-code': [known('k3.1-pro', true, 'low', 'high', 'max'), known('k3', false)],
}
