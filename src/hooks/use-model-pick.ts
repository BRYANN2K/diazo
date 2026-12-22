import { resolveRunnerPick, type AgentRunner } from '../../shared/agentRunner'
import { posthog } from '../lib/posthog'
import { useAgentRunners, useRunnerPick } from '../lib/runnerPick'

/** The composer's model and effort: what the next ask runs on, resolved
 *  against what is connected, and the two ways to change it. */
export function useModelPick() {
  const runners = useAgentRunners()
  const stored = useRunnerPick((s) => s.stored)
  const setPick = useRunnerPick((s) => s.setPick)
  const resolved = resolveRunnerPick(runners, stored)

  function chooseModel(runner: AgentRunner, model: string) {
    const effort = resolved?.runner.provider === runner.provider ? resolved.pick.effort : runner.effort
    setPick({ provider: runner.provider, model, ...(effort ? { effort } : {}) })
    posthog.capture('agent_runner_picked', { provider: runner.provider, model, via: 'composer' })
  }

  function chooseEffort(effort: string | undefined) {
    if (!resolved) return
    /* "Default" is a real choice: the pick stops carrying an effort */
    const { effort: _effort, ...rest } = resolved.pick
    setPick(effort ? { ...rest, effort } : rest)
    posthog.capture('agent_effort_changed', {
      effort: effort ?? 'default',
      provider: resolved.runner.provider,
      via: 'composer',
    })
  }

  return { runners, resolved, chooseModel, chooseEffort }
}
