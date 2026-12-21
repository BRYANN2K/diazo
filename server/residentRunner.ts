import * as actions from './actions.ts'
import { env } from './env.ts'
import { Runner, runnerName, type RunExecutor, type RunnerMode } from './runner.ts'

/**
 * The runner of this process (docs/runs.md, The queue and Modes). Inline (the
 * default), it executes the Diazo Agent's work here: a canvas with work
 * waiting is swept by the resident (server/resident.ts) when one of
 * DOOP_RUNNER_CONCURRENCY slots is free, and each card, ask or review it
 * takes is leased. Separate, this process executes nothing: it still resumes
 * what an earlier inline process left, and the worker (server/worker.ts) is
 * meant to execute the rest.
 */

export const runnerMode: RunnerMode = env.DOOP_AGENT_RUNNER === 'separate' ? 'separate' : 'inline'

/** The resident's work, as the runner sees it. */
export const residentExecutor: RunExecutor = {
  kinds: ['task', 'chat', 'duel', 'automation', 'review'],
  async execute(job, runner) {
    const { sweepCanvas } = await import('./resident.ts')
    await sweepCanvas(job.canvasId, runner)
  },
  timeOut: (runId, reason) => actions.failLostRun(runId, reason),
  resume: (runId, reason) => actions.resumeLostRun(runId, reason),
  fail: (runId, reason) => actions.failLostRun(runId, reason),
}

export const agentRunner = new Runner({
  executor: residentExecutor,
  owner: runnerName('web'),
  cap: env.DOOP_RUNNER_CONCURRENCY,
  timeoutMs: env.DOOP_RUN_TIMEOUT_MS,
  graceMs: env.DOOP_RUNNER_GRACE_MS,
  maxResumes: env.DOOP_RUN_MAX_RESUMES,
  leaseMs: env.DOOP_RUNNER_LEASE_MS,
})
