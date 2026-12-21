/**
 * The connections a person's composer may send a task to, as
 * `GET /api/agent-runners` lists them: the Claude Plan while it is on, the
 * desktop agents over ACP (Devin, Grok) that are on, and every model
 * account that is on. `default` is what work carrying no pick
 * runs on (agentDefaults.ts). The Settings pane gets every account, on or
 * off, through `accountsView`.
 */
import { AGENT_MODELS, effortFor } from './openaiAgent.ts'
import { geminiCloudWorkerFor } from './geminiCloudRuns.ts'
import { localAgentRuns } from './localAgentRuns.ts'
import { readConnections } from './agentDefaults.ts'
import { modelCatalogFor, type ModelCatalog } from './modelCatalog.ts'
import {
  accountEffortLevels,
  accountModelFor,
  chatgptConnectEnabled,
  isKnownAccountModel,
  statusOf,
  takesReasoningEffort,
  withFreshToken,
  type AccountStatus,
  type BuiltinAccountKind,
  type ModelAccount,
} from './modelAccounts.ts'
import { customMenu } from './customProviders.ts'
import { customProvidersEnabled } from './customProviderFetch.ts'
import { CLAUDE_EFFORT_OPTIONS, CLAUDE_PLAN_MODELS, isClaudeAlias, isClaudeModel } from '../shared/localAgent.ts'
import { ACP_AGENTS, ACP_RUNNER, acpEffortLevels, acpMenu, isAcpModel } from '../shared/acpAgent.ts'
import { effortLevels, effortNotches, type EffortLevel } from '../shared/effort.ts'
import {
  ANTHROPIC_MODELS,
  DEEPSEEK_MODELS,
  GEMINI_MODELS,
  KIMI_CODE_MODELS,
  KIMI_MODELS,
  OPENROUTER_MODELS,
  reasoningEffortOptions,
} from '../shared/modelMenu.ts'
import type { ModelOption } from '../shared/modelMenu.ts'
import {
  isRunnerProvider,
  RUNNER_NAMES,
  type AgentRunner,
  type AgentRunners,
  type RunnerOption,
  type RunnerProvider,
} from '../shared/agentRunner.ts'

/** the curated menu each built-in account kind's picker opens with */
export const MODEL_MENUS: Record<BuiltinAccountKind, ModelOption[]> = {
  chatgpt: AGENT_MODELS.map((m) => ({ ...m, vision: true })),
  'openai-key': AGENT_MODELS.map((m) => ({ ...m, vision: true })),
  'anthropic-key': ANTHROPIC_MODELS,
  'openrouter-key': OPENROUTER_MODELS,
  'gemini-key': GEMINI_MODELS,
  'deepseek-key': DEEPSEEK_MODELS,
  'kimi-key': KIMI_MODELS,
  'kimi-code': KIMI_CODE_MODELS,
  'elevenlabs-key': [],
}

/** The menu one connected account's picker opens with: the curated one, or
 *  the models a custom provider's person listed. */
export function menuFor(account: ModelAccount): ModelOption[] {
  if (account.custom) return customMenu(account.custom)
  return MODEL_MENUS[account.kind as BuiltinAccountKind]
}

/** What the composer and the meter call a connection. */
function nameOf(account: ModelAccount): string {
  if (account.kind === 'elevenlabs-key') return 'ElevenLabs'
  return account.custom?.name ?? RUNNER_NAMES[account.kind as Exclude<BuiltinAccountKind, 'elevenlabs-key'>]
}

/** The models one connected account can really run, for every menu that
 *  lists them: the provider's own catalog merged over the curated roster
 *  (modelCatalog.ts). A ChatGPT token may have lapsed since the last run; a
 *  refresh that fails leaves the stale token to be refused, which the
 *  catalog reports as "reconnect" rather than this call failing outright. */
export async function catalogForAccount(account: ModelAccount): Promise<ModelCatalog> {
  const live = await Promise.race([
    withFreshToken(account).catch(() => account),
    /* the refresh has no timeout of its own; a stalled token endpoint must
       not hold the picker past the catalog's own budget */
    new Promise<ModelAccount>((resolve) => setTimeout(resolve, 8_000, account).unref()),
  ])
  return modelCatalogFor(live, menuFor(account))
}

/** A connection's menu, each model with the effort notches it accepts. */
function withNotches(models: readonly RunnerOption[], levelsOf: (id: string) => readonly EffortLevel[]) {
  return models.map((model) => ({ ...model, notches: effortNotches(levelsOf(model.id)) }))
}

/** The connections, and whether one of them can run a model right now. */
export interface RunnerMenu extends AgentRunners {
  offers: (provider: RunnerProvider, model: string) => boolean
}

export async function listRunners(userId: string): Promise<AgentRunners> {
  const { offers: _offers, ...runners } = await runnerMenu(userId)
  return runners
}

export async function runnerMenu(userId: string): Promise<RunnerMenu> {
  const connections = await readConnections(userId)
  const runners: AgentRunner[] = []
  /* ids a connection runs although its menu does not list them: a pinned
     Claude Code id, a desktop CLI's models while that desktop is away, any
     id of the right shape while the provider's catalogue cannot be read */
  const unlisted = new Map<RunnerProvider, (model: string) => boolean>()
  const { plan } = connections
  if (plan.enabled) {
    unlisted.set('claude-local', isClaudeModel)
    runners.push({
      provider: 'claude-local',
      name: RUNNER_NAMES['claude-local'],
      online: localAgentRuns.online(userId),
      model: plan.model,
      ...(plan.effort ? { effort: plan.effort } : {}),
      /* the aliases ("Latest Opus") are the recommended entries; the pinned
         ids fold under the menu's Older section */
      models: withNotches(
        CLAUDE_PLAN_MODELS.map((model) => (isClaudeAlias(model.id) ? { ...model, recommended: true } : model)),
        (id) => effortLevels('claude-local', id),
      ),
      efforts: CLAUDE_EFFORT_OPTIONS,
    })
  }
  /* a desktop agent's menu: the curated one widened by what its CLI listed
     on the desktop, while that desktop polls */
  for (const agent of ACP_AGENTS) {
    const preference = connections.acp?.[agent]
    if (!preference?.enabled) continue
    const provider = ACP_RUNNER[agent]
    const catalog = localAgentRuns.catalog(userId, agent)
    const menu = acpMenu(agent, catalog)
    if (!catalog.length) unlisted.set(provider, isAcpModel)
    runners.push({
      provider,
      name: RUNNER_NAMES[provider],
      online: localAgentRuns.online(userId, Date.now(), agent),
      model: preference.model,
      ...(preference.effort ? { effort: preference.effort } : {}),
      models: withNotches(menu.models, (id) => acpEffortLevels(agent, id, catalog)),
      efforts: menu.efforts,
    })
  }
  /* the menu must list what the connection can actually run, so it comes
     from the provider's own catalog — every account's asked at once, bounded
     by the slowest rather than their sum (each loader bounds itself at 8s) */
  const enabled = connections.accounts.filter(
    (account): account is ModelAccount & { kind: Exclude<ModelAccount['kind'], 'elevenlabs-key'> } =>
      account.enabled && isRunnerProvider(account.kind),
  )
  const catalogs = await Promise.all(enabled.map((account) => catalogForAccount(account)))
  for (const [i, account] of enabled.entries()) {
    const effort = takesReasoningEffort(account.kind) ? effortFor(account) : undefined
    if (catalogs[i]?.error) unlisted.set(account.kind, (model) => isKnownAccountModel(account, model))
    runners.push({
      provider: account.kind,
      name: nameOf(account),
      ...(account.email ? { email: account.email } : {}),
      model: accountModelFor(account),
      ...(effort ? { effort } : {}),
      /* the catalog merge flags the curated entries it confirmed; the menu
         folds everything else under Older */
      models: withNotches(
        (catalogs[i]?.models ?? menuFor(account)).map(({ id, name, blurb, recommended }) => ({
          id,
          name,
          blurb,
          ...(recommended ? { recommended: true } : {}),
        })),
        (id) => accountEffortLevels(account, id),
      ),
      ...(effort ? { efforts: reasoningEffortOptions(effort) } : {}),
    })
  }
  const fallback = geminiCloudWorkerFor(userId) ? ('gemini-cloud' as const) : connections.default
  const offers = (provider: RunnerProvider, model: string) => {
    const runner = runners.find((candidate) => candidate.provider === provider)
    if (!runner) return false
    return (
      runner.model === model ||
      runner.models.some((option) => option.id === model) ||
      Boolean(unlisted.get(provider)?.(model))
    )
  }
  return { runners, ...(fallback ? { default: fallback } : {}), offers }
}

/** What the Settings pane renders: every connected account, on or off, and
 *  which connection is the default. Every account route answers with it, so
 *  the pane re-renders straight from the response. */
export interface AccountsView {
  accounts: AccountStatus[]
  default?: RunnerProvider
  chatgptEnabled: boolean
  /** the menu per kind: the built-in curated ones, and each connected
   *  custom provider's own list */
  menus: Record<string, ModelOption[]>
  /** whether this server lets people add custom providers at all */
  customProviders: boolean
}

export async function accountsView(userId: string): Promise<AccountsView> {
  const connections = await readConnections(userId)
  return {
    accounts: connections.accounts.map(statusOf),
    ...(connections.default ? { default: connections.default } : {}),
    chatgptEnabled: chatgptConnectEnabled(),
    menus: {
      ...MODEL_MENUS,
      ...Object.fromEntries(connections.accounts.flatMap((a) => (a.custom ? [[a.kind, customMenu(a.custom)]] : []))),
    },
    customProviders: customProvidersEnabled(),
  }
}
