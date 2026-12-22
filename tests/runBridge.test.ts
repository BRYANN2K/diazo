import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import type { RunExecutor, Runner as RunnerType } from '../server/runner.ts'

/**
 * Separate mode (docs/runs.md, Modes): the web process tells its workers over
 * Postgres LISTEN/NOTIFY that work is waiting and that a run is over. The two
 * processes are two separate module graphs here (their own run registry,
 * runner and bridge) sharing one database, as the web server and `bun run
 * worker` share one. That the connection is opened again after it dropped is
 * tested on real processes (workerRestarts.test.ts).
 */

const shared = vi.hoisted(() => ({ pg: undefined as PGlite | undefined }))

vi.mock('../server/db/index.ts', async () => {
  const { PGlite } = await import('@electric-sql/pglite')
  const { drizzle } = await import('drizzle-orm/pglite')
  const schema = await import('../server/db/schema.ts')
  shared.pg ??= new PGlite()
  return { db: drizzle(shared.pg, { schema }), pglite: shared.pg, initDb: async () => {} }
})

const { drizzle } = await import('drizzle-orm/pglite')
const { migrate } = await import('drizzle-orm/pglite/migrator')

/* the web process */
const web = {
  runs: await import('../server/runs.ts'),
  bridge: await import('../server/runBridge.ts'),
  link: await import('../server/workerLink.ts'),
}
vi.resetModules()
/* the worker: the same modules, loaded again */
const worker = {
  runs: await import('../server/runs.ts'),
  bridge: await import('../server/runBridge.ts'),
  runner: await import('../server/runner.ts'),
}

let runner: RunnerType
/** the runs the worker is at work on, and how to end each */
const working = new Map<string, () => void>()

beforeAll(async () => {
  await migrate(drizzle(shared.pg!), { migrationsFolder: path.resolve('server/db/migrations') })
  expect(worker.runs).not.toBe(web.runs)
  web.runs.wireRuns(() => {})
  web.link.linkWorkers(web.bridge.pgliteChannel(shared.pg!))

  const executor: RunExecutor = {
    kinds: ['task'],
    async execute(job) {
      const id = job.run!.id
      await new Promise<void>((resolve) => working.set(id, resolve))
      working.delete(id)
      await runner.handBack(id)
    },
    timeOut: () => {},
    resume: () => false,
    fail: () => {},
    stop(runId) {
      working.get(runId)?.()
      return working.has(runId)
    },
  }
  runner = new worker.runner.Runner({
    executor,
    claim: true,
    cap: 2,
    timeoutMs: 60_000,
    graceMs: 1_000,
    maxResumes: 2,
    /* it never looks by itself: what it does, it was told */
    heartbeatMs: 3_600_000,
    pollMs: 3_600_000,
    log: () => {},
  })
  await worker.bridge.followControl(worker.bridge.pgliteChannel(shared.pg!), runner)
  runner.start()
  await runner.poke()
}, 60_000)

afterAll(() => runner?.close())

/** A run the web process opens (a card queued in the browser), written. */
async function queue(canvasId: string) {
  const run = web.runs.openRun({ canvasId, kind: 'task', agent: 'Diazo', owner: { name: 'Ann' }, title: 'Draw' })
  await web.runs.flushRuns()
  return run.id
}

/** The run's work is over, as the web process writes it. */
async function end(runId: string, as: 'done' | 'stopped') {
  web.runs.moveRun(runId, 'running')
  web.runs.moveRun(runId, as)
  await web.runs.flushRuns()
}

const atWork = (...ids: string[]) =>
  vi.waitFor(() => expect([...working.keys()].sort()).toEqual([...ids].sort()), { timeout: 10_000, interval: 10 })

describe('separate mode, over LISTEN/NOTIFY (AC-5)', () => {
  it('a worker takes a run as soon as the web process says that work is waiting', async () => {
    const id = await queue('c1')
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect([...working.keys()]).toEqual([])
    await web.link.callWorkers('c1')
    await atWork(id)
    await end(id, 'done')
    working.get(id)!()
    await runner.idle()
  })

  it('a Stop reaches the worker that holds the run, and only that run', async () => {
    const [stopped, other] = [await queue('c2'), await queue('c3')]
    await web.link.callWorkers('c2')
    await atWork(stopped, other)
    await end(stopped, 'stopped')
    web.link.dismissWorker(stopped)
    await atWork(other)
    await vi.waitFor(() => expect(runner.stats().held).toBe(1))
    /* said again, or of a run nobody holds: nothing happens */
    web.link.dismissWorker(stopped)
    web.link.dismissWorker('nobody-has-it')
    await new Promise((resolve) => setTimeout(resolve, 50))
    await atWork(other)
    await end(other, 'done')
    working.get(other)!()
    await runner.idle()
    expect(runner.stats().held).toBe(0)
  })
})
