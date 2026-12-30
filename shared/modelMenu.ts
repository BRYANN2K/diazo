/**
 * What the model menus share. A connection's models are what its provider lists
 * (server/modelCatalog.ts) or what a CLI lists on the person's desktop
 * (shared/localAgent.ts, shared/acpAgent.ts): no list of models is written here.
 */
import type { EffortLevel } from './effort.ts'

export interface ModelOption {
  id: string
  name: string
  blurb: string
  /** false = the model cannot see images: runs skip visual review entirely */
  vision: boolean
  /** the effort levels its provider says it takes, none for a model without the
   *  control; absent where the provider does not say (shared/effort.ts) */
  efforts?: EffortLevel[]
  /** what the provider itself puts first: a long menu opens on these */
  recommended?: boolean
}

/* The model each connection runs on until its person picks one, or until its
   provider has said which is the newest of that line (`startOnListed` in
   server/modelAccounts.ts) */
export const DEFAULT_OPENROUTER_MODEL = 'moonshotai/kimi-k2.6'
export const DEFAULT_GEMINI_MODEL = 'gemini-3.7-flash'
export const DEFAULT_DEEPSEEK_MODEL = 'deepseek-flash'
export const DEFAULT_KIMI_MODEL = 'kimi-k3.1-pro'
export const DEFAULT_KIMI_CODE_MODEL = 'k3.1-pro'

/**
 * The image-model registry. `provider` names the credential family that can
 * run it — imageGen resolves a generator per provider (user account first,
 * then a server key). Adding a model later is one entry here, plus a new
 * generator in server/imageGen.ts only if it introduces a new provider.
 */
export type ImageProvider = 'openai' | 'gemini' | 'ark'

export interface ImageModelOption {
  id: string
  name: string
  blurb: string
  provider: ImageProvider
}

export const IMAGE_MODELS: ImageModelOption[] = [
  {
    id: 'gpt-image-2',
    name: 'GPT Image 2',
    blurb: 'OpenAI’s image model — reliable text rendering and UI assets.',
    provider: 'openai',
  },
  {
    id: 'gemini-3.1-flash-image',
    name: 'Nano Banana 2',
    blurb: 'Google’s image model — photoreal scenes, editing, 4K.',
    provider: 'gemini',
  },
  {
    id: 'seedream-5-0-pro',
    name: 'Seedream 5 Pro',
    blurb: 'ByteDance’s top image model — rich, painterly quality.',
    provider: 'ark',
  },
  { id: 'seedream-5-0-lite', name: 'Seedream 5 Lite', blurb: 'Faster, cheaper Seedream tier.', provider: 'ark' },
]

export const DEFAULT_ANTHROPIC_MODEL = 'claude-sonnet-5'

/**
 * The small, vision-capable tier an image description runs on, per account
 * kind (shared/imageDescriptions.ts): a paragraph about a screenshot never
 * needs the model the owner picked for design work. The OpenAI kinds are
 * absent on purpose: the ChatGPT backend answers for a short list of models
 * that differs per subscription, so those keep the account's own model and
 * drop to low reasoning effort instead.
 */
export const DESCRIBER_MODELS: Readonly<Record<string, string>> = {
  'anthropic-key': 'claude-haiku-4-5-20251001',
  'gemini-key': 'gemini-3.7-flash',
  'openrouter-key': 'google/gemini-3.7-flash',
}

/** The server tier's describer when DOOP_AGENT_PROVIDER is anthropic. */
export const DESCRIBER_ANTHROPIC_MODEL = 'claude-haiku-4-5-20251001'

/**
 * How hard an OpenAI model thinks per turn, on a ChatGPT subscription or an
 * OpenAI key: the user's pick rides the account (`PATCH /api/model-account`),
 * and the server's `DOOP_AGENT_OPENAI_EFFORT` is what runs until they pick.
 * The picker offers these four; the env var also admits `none` and `max`.
 */
export const REASONING_EFFORTS = ['low', 'medium', 'high', 'xhigh'] as const
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number]

export const REASONING_EFFORT_OPTIONS: { id: ReasoningEffort; name: string; blurb: string }[] = [
  { id: 'low', name: 'Low', blurb: 'Fastest and cheapest — fine for small, mechanical edits' },
  { id: 'medium', name: 'Medium', blurb: 'The everyday setting. A good default for design work' },
  { id: 'high', name: 'High', blurb: 'More thinking per turn — for layouts that have to be right' },
  { id: 'xhigh', name: 'Extra high', blurb: 'The most thinking, and the slowest and priciest turns' },
]

export function isReasoningEffort(value: unknown): value is ReasoningEffort {
  return REASONING_EFFORTS.some((effort) => effort === value)
}

/** The four to offer, plus the effort in effect when it is not one of them
 *  (a server default of `none` or `max`): a picker must show what is active. */
export function reasoningEffortOptions(active: string): { id: string; name: string; blurb: string }[] {
  if (REASONING_EFFORT_OPTIONS.some((option) => option.id === active)) return REASONING_EFFORT_OPTIONS
  return [...REASONING_EFFORT_OPTIONS, { id: active, name: active, blurb: 'The server’s default' }]
}

/**
 * One way to write an OpenAI model's name, whatever the catalog said: the
 * family and version joined by a hyphen, the tier words after a space, each
 * capitalised (`gpt-6.1-sol` and "GPT-6.1-Sol" both read "GPT-6.1 Sol").
 * Anything not shaped like a GPT or o-series name is kept as it is.
 */
export function openaiModelName(id: string, displayName?: string): string {
  const source = displayName?.trim() || id
  const match = /^(gpt|o)(-?[\d.]+)(?:[- ](.*))?$/i.exec(source)
  if (!match) return source
  const [, family = '', version = '', rest] = match
  const head = family.toLowerCase() === 'gpt' ? `GPT-${version.replace(/^-/, '')}` : `o${version}`
  if (!rest) return head
  const words = rest
    .split(/[- ]+/)
    .filter(Boolean)
    .map((word) => (/^[a-z]/.test(word) ? word.charAt(0).toUpperCase() + word.slice(1) : word))
  return [head, ...words].join(' ')
}

/* how a maker writes a word that a plain capital would get wrong */
const SPELLINGS: Readonly<Record<string, string>> = {
  deepseek: 'DeepSeek',
  glm: 'GLM',
  gpt: 'GPT',
  mimo: 'MiMo',
  minimax: 'MiniMax',
}

/** A model's name read off an id made of words: `kimi-k3.1-pro` is "Kimi K3.1
 *  Pro", and `z-ai/glm-5.3` is "GLM 5.3" whoever sells it. */
export function wordedModelName(id: string): string {
  return id
    .slice(id.lastIndexOf('/') + 1)
    .split(/[-_ ]+/)
    .filter(Boolean)
    .map((word) => SPELLINGS[word.toLowerCase()] ?? word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

/** Kimi Code leaves the family out of its ids (`k3.1-pro`). */
export function kimiModelName(id: string): string {
  return wordedModelName(/^k\d/.test(id) ? `kimi-${id}` : id)
}

/** One place for "what do we call this account kind" — Settings, meter lines. */
export const ACCOUNT_KIND_LABELS = {
  chatgpt: 'ChatGPT',
  'openai-key': 'OpenAI',
  'anthropic-key': 'Claude API',
  'openrouter-key': 'OpenRouter',
  'gemini-key': 'Gemini',
  'deepseek-key': 'DeepSeek',
  'kimi-key': 'Kimi',
  'kimi-code': 'Kimi Code',
} as const

export type AccountKindName = keyof typeof ACCOUNT_KIND_LABELS
