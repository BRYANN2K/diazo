import { initDb } from './db/index.ts'
import { env } from './env.ts'
import { followControl, openChannel, publishRunWrites } from './runBridge.ts'
import { Runner, runnerName, type RunExecutor } from './runner.ts'
import { flushRuns } from './runs.ts'

/**
 * `bun run worker`: the process meant to execute the agent's runs when
 * DOOP_AGENT_RUNNER=separate (docs/runs.md, Modes). It shares the run queue
 * with the web process through Postgres: it would take queued runs with a
 * lease, write their events (the web process hears them over LISTEN/NOTIFY
 * and sends them to the canvas room), and hear a Stop the same way.
 *
 * Not ready to switch on: the Diazo Agent's work reads and writes the canvas,
 * which lives in the web process's memory, so this worker takes no run yet
 * and says so. The next step is for the worker to run the model loop and call
 * the shared canvas tools on the web process through the per-run MCP endpoint.
 */

/** Nothing the resident does can run here yet: no kind is taken or resumed. */
const refusing: RunExecutor = {
  kinds: [],
  execute: async () => {},
  timeOut: () => {},
  resume: () => false,
  fail: () => {},
}

if (!env.DATABASE_URL) {
  console.error('[worker] separate mode needs DATABASE_URL: an embedded PGlite cannot be shared by two processes.')
  process.exit(1)
}
if (env.DOOP_AGENT_RUNNER !== 'separate')
  console.warn('[worker] DOOP_AGENT_RUNNER is not `separate`: the web process runs the agent itself.')
console.warn(
  '[worker] separate mode is not ready: this worker does not run the Diazo Agent’s work yet, so it takes no run ' +
    '(docs/runs.md, Modes).',
)

await initDb({ migrate: false })
const runner = new Runner({
  executor: refusing,
  owner: runnerName('worker'),
  claim: true,
  cap: env.DOOP_RUNNER_CONCURRENCY,
  timeoutMs: env.DOOP_RUN_TIMEOUT_MS,
  graceMs: env.DOOP_RUNNER_GRACE_MS,
  maxResumes: env.DOOP_RUN_MAX_RESUMES,
  leaseMs: env.DOOP_RUNNER_LEASE_MS,
}).start()
const channel = await openChannel()
publishRunWrites(channel)
await followControl(channel, runner)
console.log(`[worker] up: ${runner.owner}, ${runner.cap} slot(s)`)

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    setTimeout(() => process.exit(0), env.DOOP_RUNNER_GRACE_MS + 5_000).unref()
    runner
      .drain()
      .then(() => flushRuns())
      .then(() => channel.close())
      .catch((err: unknown) => console.error('[worker] shutdown failed', err))
      .finally(() => process.exit(0))
  })
}
