import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import type { ServerMessage } from '../shared/types.ts'
import type { RunEvent, RunState } from '../shared/runs.ts'
import type { RunExecutor, Runner as RunnerType } from '../server/runner.ts'

/**
 * Separate mode (docs/runs.md, Modes): a worker holds a run and writes its
 * events; the web process hears them through Postgres LISTEN/NOTIFY and sends
 * them to the canvas room in order, with no gap and no duplicate; a Stop the
 * web process passes on stops the worker's run. The two processes are two
 * separate module graphs here (their own run registry, runner and bridge)
 * sharing one database, as the web server and `bun run worker` share one.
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
const { firstGap, mergeRunEvents } = await import('../shared/runs.ts')

/* the web process */
const web = {
  runs: await import('../server/runs.ts'),
  bridge: await import('../server/runBridge.ts'),
}
vi.resetModules()
/* the worker: the same modules, loaded again */
const worker = {
  runs: await import('../server/runs.ts'),
  bridge: await import('../server/runBridge.ts'),
  runner: await import('../server/runner.ts'),
}

/** What a browser in the canvas room received, as its store merges it. */
const room: ServerMessage[] = []
const roomEvents = (runId: string) =>
  room.reduce<RunEvent[]>(
    (events, msg) =>
      msg.type === 'run:event' && msg.event.runId === runId ? mergeRunEvents(events, [msg.event]) : events,
    [],
  )
const roomSeqs = (runId: string) =>
  room.flatMap((msg) => (msg.type === 'run:event' && msg.event.runId === runId ? [msg.event.seq] : []))
const roomState = (runId: string): RunState | undefined =>
  room.flatMap((msg) => (msg.type === 'run' && msg.run.id === runId ? [msg.run.state] : [])).at(-1)

let runner: RunnerType
let webChannel: ReturnType<typeof web.bridge.pgliteChannel>
const stopped: string[] = []
const WORDS = 60

beforeAll(async () => {
  await migrate(drizzle(shared.pg!), { migrationsFolder: path.resolve('server/db/migrations') })
  expect(worker.runs).not.toBe(web.runs)
  web.runs.wireRuns((_canvasId, msg) => void room.push(msg))
  worker.runs.wireRuns(() => {}) /* the worker has no room */
  webChannel = web.bridge.pgliteChannel(shared.pg!)
  await web.bridge.followRemoteRuns(webChannel)

  const executor: RunExecutor = {
    kinds: ['task'],
    async execute(job) {
      const id = job.run!.id
      await worker.runs.holdRun(id)
      worker.runs.moveRun(id, 'running')
      const stoppable = worker.runs.getRun(id)?.title === 'Stop me'
      for (let i = 0; i < (stoppable ? 3 : WORDS); i++) {
        worker.runs.emit(id, { type: 'text', payload: { delta: `w${i} ` } })
        if (i % 10 === 0) {
          worker.runs.emit(id, {
            type: 'step_start',
            payload: { stepId: `s${i}`, tool: 'get_frame', summary: 'Read Hero' },
          })
          worker.runs.emit(id, { type: 'step_end', payload: { stepId: `s${i}`, tool: 'get_frame', ok: true } })
        }
        if (i % 7 === 0) await new Promise((resolve) => setTimeout(resolve, 1))
      }
      while (stoppable && worker.runs.getRun(id)?.state === 'running')
        await new Promise((resolve) => setTimeout(resolve, 5))
      if (worker.runs.getRun(id)?.state === 'running') worker.runs.moveRun(id, 'done')
    },
    timeOut: () => {},
    resume: () => false,
    fail: () => {},
    stop(runId, by) {
      stopped.push(runId)
      return Boolean(worker.runs.moveRun(runId, 'stopped', { by, reason: `Stopped by ${by}.` }))
    },
  }
  runner = new worker.runner.Runner({
    executor,
    claim: true,
    cap: 2,
    timeoutMs: 60_000,
    graceMs: 1_000,
    maxResumes: 2,
    heartbeatMs: 3_600_000,
    pollMs: 3_600_000,
    log: () => {},
  })
  const workerChannel = worker.bridge.pgliteChannel(shared.pg!)
  worker.bridge.publishRunWrites(workerChannel)
  await worker.bridge.followControl(workerChannel, runner)
  runner.start()
}, 60_000)

afterAll(() => runner?.close())

/** A run the web process opens (a card queued in the browser), written. */
async function queue(title: string) {
  const run = web.runs.openRun({ canvasId: 'c1', kind: 'task', agent: 'Diazo', owner: { name: 'Ann' }, title })
  await web.runs.flushRuns()
  return run.id
}

describe('separate mode, over LISTEN/NOTIFY (AC-5)', () => {
  it('the worker’s events reach the room in order, with no gap and no duplicate', async () => {
    const id = await queue('Make the hero friendlier')
    /* the worker hears there is work at once, without waiting for its poll */
    await web.bridge.requestWake(webChannel)
    await vi.waitFor(() => expect(roomState(id)).toBe('done'), { timeout: 10_000, interval: 10 })
    await worker.runs.flushRuns()

    const stored = (await worker.runs.readRun(id, 0))!.events
    const seqs = roomSeqs(id)
    /* every event once, in the order it happened */
    expect(seqs).toEqual(stored.map((e) => e.seq))
    expect(new Set(seqs).size).toBe(seqs.length)
    const merged = roomEvents(id)
    expect(firstGap(merged)).toBeUndefined()
    expect(merged.map((e) => [e.seq, e.type])).toEqual(stored.map((e) => [e.seq, e.type]))
    expect(merged.filter((e) => e.type === 'text')).toHaveLength(WORDS)
    expect(merged.flatMap((e) => (e.type === 'state' ? [e.payload.to] : []))).toEqual(['queued', 'running', 'done'])
    /* the web process holds the run as the worker left it: REST reads and
       the room's `init` see the same */
    expect(web.runs.getRun(id)?.state).toBe('done')
    expect(web.runs.heldSeq(id)).toBe(stored.at(-1)!.seq)
  })

  it('a Stop passed on by the web process stops the worker’s run, and the room sees it', async () => {
    const id = await queue('Stop me')
    await web.bridge.requestWake(webChannel)
    await vi.waitFor(() => expect(roomState(id)).toBe('running'), { timeout: 10_000, interval: 10 })
    await web.bridge.requestStop(webChannel, id, 'Ann')
    await vi.waitFor(() => expect(roomState(id)).toBe('stopped'), { timeout: 10_000, interval: 10 })
    expect(stopped).toEqual([id])
    const last = roomEvents(id).at(-1)!
    expect(last).toMatchObject({ type: 'state', payload: { to: 'stopped', by: 'Ann' } })
    expect(firstGap(roomEvents(id))).toBeUndefined()
    await runner.idle()
    expect(runner.stats().held).toBe(0)
  })

  it('a notification seen late, twice, or for a run already followed changes nothing', async () => {
    const before = room.length
    const done = web.runs.allOpenRuns().length
    const [any] = await shared
      .pg!.query<{ id: string }>("SELECT id FROM runs WHERE state = 'done' LIMIT 1")
      .then((r) => r.rows)
    await webChannel.notify(web.bridge.RUN_EVENTS, any!.id)
    await webChannel.notify(web.bridge.RUN_EVENTS, any!.id)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(room.length).toBe(before)
    expect(web.runs.allOpenRuns().length).toBe(done)
  })
})
