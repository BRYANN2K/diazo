/**
 * Which connection a Doop Agent task runs on.
 *
 * A person can have two connections at once: the one model account
 * (ChatGPT, or an OpenAI / Claude / OpenRouter / Gemini / DeepSeek / Kimi key) and the Claude
 * Plan on their desktop. The composer offers every connected one and the
 * card carries the pick, so a task runs on what the person chose for it.
 * Work the resident picks up on its own — @mention comments, automations —
 * carries no pick and runs on the Settings default.
 */
import {
  ACCOUNT_KIND_LABELS,
  ANTHROPIC_MODELS,
  DEEPSEEK_MODELS,
  GEMINI_MODELS,
  KIMI_CODE_MODELS,
  KIMI_MODELS,
  OPENROUTER_MODELS,
  openaiModelName,
  type AccountKindName,
} from './modelMenu.ts'
import { CLAUDE_PLAN_MODELS } from './localAgent.ts'
import { effortLevels, effortNotches, resolveEffort } from './effort.ts'
import { toRunEffort, type RunEffort } from './runs.ts'
import type { FavoriteView, LastPick } from './modelPreferences.ts'
import { isCustomProviderKind, type CustomProviderKind } from './customProvider.ts'
import {
  ACP_AGENT_NAMES,
  ACP_RUNNER_PROVIDERS,
  devinModelName,
  GROK_MODELS,
  type AcpRunnerProvider,
} from './acpAgent.ts'

/** The connections that run on the person's own desktop: the Claude Plan,
 *  and the agents spoken to over ACP (shared/acpAgent.ts). */
export type LocalRunnerProvider = 'claude-local' | AcpRunnerProvider

/** A connection by name, or a custom provider (`custom:<id>`) a person added. */
export type RunnerProvider = LocalRunnerProvider | AccountKindName | CustomProviderKind

/** The connections Doop knows by name; custom providers are named by their person. */
export const RUNNER_PROVIDERS: readonly (LocalRunnerProvider | AccountKindName)[] = [
  'claude-local',
  ...ACP_RUNNER_PROVIDERS,
  ...(Object.keys(ACCOUNT_KIND_LABELS) as AccountKindName[]),
]

export const RUNNER_NAMES: Record<LocalRunnerProvider | AccountKindName, string> = {
  'claude-local': 'Claude Plan',
  'devin-local': ACP_AGENT_NAMES.devin,
  'grok-local': ACP_AGENT_NAMES.grok,
  ...ACCOUNT_KIND_LABELS,
}

/** A connection whose runs go to a desktop rather than a provider's API. */
export function isLocalRunner(provider: unknown): provider is LocalRunnerProvider {
  return provider === 'claude-local' || provider === 'devin-local' || provider === 'grok-local'
}

/** What a card asks to run on. The model and effort are checked against the
 *  provider when the run is picked; an id the provider does not know runs on
 *  the connection's configured one. */
export interface RunnerPick {
  provider: RunnerProvider
  model?: string
  effort?: string
}

const MAX_MODEL_ID = 120
const MAX_EFFORT_ID = 20

export function isRunnerProvider(value: unknown): value is RunnerProvider {
  return (
    (typeof value === 'string' && RUNNER_PROVIDERS.some((provider) => provider === value)) ||
    isCustomProviderKind(value)
  )
}

/** The pick a request carried, or nothing when it carried none or nonsense. */
export function parseRunnerPick(value: unknown): RunnerPick | undefined {
  if (!value || typeof value !== 'object') return undefined
  const { provider, model, effort } = value as Record<string, unknown>
  if (!isRunnerProvider(provider)) return undefined
  const text = (field: unknown, max: number) =>
    typeof field === 'string' && field.trim() && field.length <= max ? field.trim() : undefined
  const pick: RunnerPick = { provider }
  const modelId = text(model, MAX_MODEL_ID)
  if (modelId) pick.model = modelId
  const effortId = text(effort, MAX_EFFORT_ID)
  if (effortId) pick.effort = effortId
  return pick
}

/** One run claims only work that agrees on this: the same connection, model
 *  and effort. No pick is the Settings default, keyed as the empty string. */
export function runnerKey(pick: RunnerPick | undefined): string {
  if (!pick) return ''
  return [pick.provider, pick.model ?? '', pick.effort ?? ''].join('|')
}

/** A model id as the menus name it, without asking a catalog: the Claude
 *  rosters for the Claude connections, the one OpenAI spelling for the
 *  OpenAI ones, Devin's ids read out, the id itself for anything else. For
 *  lines written after the fact, such as a duel entry's label. */
export function knownModelName(provider: RunnerProvider, id: string): string {
  if (provider === 'claude-local' || provider === 'anthropic-key')
    return (CLAUDE_PLAN_MODELS.find((m) => m.id === id) ?? ANTHROPIC_MODELS.find((m) => m.id === id))?.name ?? id
  if (provider === 'chatgpt' || provider === 'openai-key') return openaiModelName(id)
  if (provider === 'devin-local') return devinModelName(id)
  return id
}

/** Every curated roster, for a model id whose provider is not known. */
const ROSTERS: readonly (readonly { id: string; name: string }[])[] = [
  CLAUDE_PLAN_MODELS,
  ANTHROPIC_MODELS,
  OPENROUTER_MODELS,
  GEMINI_MODELS,
  DEEPSEEK_MODELS,
  KIMI_MODELS,
  KIMI_CODE_MODELS,
  GROK_MODELS,
]

/** A model id as the menus name it when the line carries no provider (a
 *  usage total, summed over runs): the first roster that lists it, the one
 *  OpenAI spelling for a GPT or o-series id, else the id itself. */
export function modelNameForId(id: string): string {
  for (const roster of ROSTERS) {
    const known = roster.find((m) => m.id === id)
    if (known) return known.name
  }
  return /^(gpt|o)-?\d/i.test(id) ? openaiModelName(id) : id
}

export interface RunnerOption {
  id: string
  name: string
  blurb: string
  /** a curated or alias entry the menus show up front; unflagged rows fold
   *  under "Older" once any row of the group is flagged */
  recommended?: boolean
  /** a model entry of a connection: the effort notches it accepts, none for
   *  a model with no effort control (shared/effort.ts) */
  notches?: RunEffort[]
}

/** One connection the composer may send a task to, as the server lists it. */
export interface AgentRunner {
  provider: RunnerProvider
  /** 'Claude Plan', 'ChatGPT', 'OpenAI'… */
  name: string
  email?: string
  /** a desktop connection: whether the desktop that runs it is polling right now */
  online?: boolean
  /** what the connection runs on when a pick names no model */
  model: string
  effort?: string
  models: RunnerOption[]
  /** the effort dial, where the provider has one */
  efforts?: RunnerOption[]
}

export interface AgentRunners {
  runners: AgentRunner[]
  /** what work without a pick runs on: the Settings default. Absent when the
   *  person has no connection of their own (the server tier runs it). */
  default?: RunnerProvider | 'gemini-cloud'
  /** the person's starred models, in their order (server/agentPreferences.ts);
   *  absent when they could not be read, which is not an empty list */
  favorites?: FavoriteView[]
  /** what the person picked last, on whichever browser */
  lastPick?: LastPick
}

/** The effort notches one model of a connection accepts, lowest first; none
 *  for a model with no effort control. An id its menu does not list (a pinned
 *  one) is read from the table the server sends by. */
export function modelNotches(runner: AgentRunner, model: string): RunEffort[] {
  return (
    runner.models.find((option) => option.id === model)?.notches ?? effortNotches(effortLevels(runner.provider, model))
  )
}

/** The pick resolved against what is connected now: a stored pick names a
 *  connection that is gone, and the default takes over. Its effort is the
 *  notch the model will really run at for the one chosen (Medium when nobody
 *  chose), absent for a model with no effort control, so what the menu shows
 *  is what a card carries. Nothing when there is nothing to pick from. */
export function resolveRunnerPick(
  runners: AgentRunners | null,
  stored: RunnerPick | null,
): { runner: AgentRunner; pick: RunnerPick; notches: RunEffort[] } | undefined {
  if (!runners || runners.runners.length === 0) return undefined
  const runner =
    (stored && runners.runners.find((r) => r.provider === stored.provider)) ??
    runners.runners.find((r) => r.provider === runners.default) ??
    runners.runners[0]
  if (!runner) return undefined
  const model = stored?.provider === runner.provider && stored.model ? stored.model : runner.model
  const notches = modelNotches(runner, model)
  const effort = resolveEffort(notches, toRunEffort(stored?.effort))?.notch
  return { runner, notches, pick: { provider: runner.provider, model, ...(effort ? { effort } : {}) } }
}
