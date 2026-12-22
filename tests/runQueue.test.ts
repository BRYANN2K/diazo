import path from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import type { RunJob, RunExecutor, Runner as RunnerType } from '../server/runner.ts'

/**
 * The run queue (docs/runs.md, The queue) on a real Postgres (an in-memory
 * PGlite): runners lease runs with a compare-and-set, never execute the same
 * run twice, hold at most their cap at once, end a run past its time, and
 * resume a run whose runner died (its lease ran out) as a new attempt told
 * what the last one did, until the max, then fail it.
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
const runs = await import('../server/runs.ts')
const { queueDeps } = await import('../server/runQueue.ts')
const { callWorkers, linkWorkers } = await import('../server/workerLink.ts')
const { Runner, LEASE_MS, GAVE_UP_REASON, timeoutReason } = await import('../server/runner.ts')

const pg = () => shared.pg!

beforeAll(async () => {
  await migrate(drizzle(pg()), { migrationsFolder: path.resolve('server/db/migrations') })
}, 60_000)

let runners: RunnerType[] = []
let clock = 0

beforeEach(async () => {
  await pg().exec('DELETE FROM runs; DELETE FROM run_events;')
  runs._resetRuns()
  runs.wireRuns(() => {})
  runners = []
  clock = Date.now()
  /* the registry's clock is the runners': `queued` makes each run a ms older than the next */
  runs.runDeps.now = () => clock
})

afterEach(() => {
  for (const runner of runners) runner.close()
})

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Queued runs, written. */
async function queued(count: number, canvasId = 'c1') {
  const ids: string[] = []
  for (let i = 0; i < count; i++) {
    ids.push(runs.openRun({ canvasId, kind: 'task', agent: 'Diazo', owner: { name: 'Ann' }, title: `Card ${i}` }).id)
    clock += 1
  }
  await runs.flushRuns()
  return ids
}

async function row(id: string) {
  const result = await pg().query<{ state: string; lease_owner: string | null; lease_until: number; attempt: number }>(
    'SELECT state, lease_owner, lease_until, attempt FROM runs WHERE id = $1',
    [id],
  )
  return result.rows[0]!
}

/** A stand-in for the resident: works a claimed run the way it would. */
function stub(work: (job: RunJob, runner: RunnerType) => Promise<void>): RunExecutor & { timedOut: string[] } {
  const timedOut: string[] = []
  return {
    kinds: ['task'],
    timedOut,
    execute: work,
    timeOut(runId, reason) {
      timedOut.push(runId)
      runs.emit(runId, { type: 'error', payload: { reason, retryable: true } })
      runs.moveRun(runId, 'failed', { error: reason })
    },
    resume: (runId, reason) => Boolean(runs.moveRun(runId, 'queued', { reason, resumed: true })),
    fail: (runId, reason) => void runs.moveRun(runId, 'failed', { error: reason }),
    stop: (runId, by) => Boolean(runs.moveRun(runId, 'stopped', { by, reason: `Stopped by ${by}.` })),
  }
}

function runner(
  executor: RunExecutor,
  options: { cap?: number; timeoutMs?: number; claim?: boolean; log?: (line: string) => void } = {},
) {
  const r = new Runner({
    executor,
    cap: options.cap ?? 2,
    timeoutMs: options.timeoutMs ?? 60_000,
    graceMs: 1_000,
    maxResumes: 2,
    claim: options.claim ?? true,
    heartbeatMs: 3_600_000,
    pollMs: 3_600_000,
    now: () => clock,
    log: options.log ?? (() => {}),
  })
  runners.push(r)
  return r
}

/** Hold the run, run it, finish it: what one execution does. */
async function workIt(job: RunJob, steps: (runId: string) => Promise<void> | void = () => {}) {
  const id = job.run!.id
  await runs.holdRun(id)
  runs.moveRun(id, 'running')
  await steps(id)
  if (runs.getRun(id)?.state === 'running') runs.moveRun(id, 'done')
}

describe('leases', () => {
  it('two owners taking the same run at once: exactly one gets it', async () => {
    const [id] = await queued(1)
    const now = clock
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) => queueDeps.take(id!, `runner:${i}`, now + LEASE_MS, now)),
    )
    expect(results.filter(Boolean)).toHaveLength(1)
    /* free again only once it ran out */
    expect(await queueDeps.take(id!, 'runner:late', now + LEASE_MS, now + 1)).toBe(false)
    expect(await queueDeps.take(id!, 'runner:late', now + 2 * LEASE_MS, now + LEASE_MS)).toBe(true)
  })

  it('a claim from the queue leases one run, the oldest', async () => {
    const ids = await queued(4)
    const row = await queueDeps.claimNext('runner:a', clock + LEASE_MS, clock, ['task'])
    expect(row?.id).toBe(ids[0])
    const held = await pg().query("SELECT id FROM runs WHERE lease_owner = 'runner:a'")
    expect(held.rows).toEqual([{ id: ids[0] }])
    expect(await queueDeps.claimNext('runner:a', clock + LEASE_MS, clock, ['chat'])).toBeUndefined()
  })

  it('logs one line per claim, settle and release', async () => {
    const [id] = await queued(1)
    const lines: string[] = []
    const r = runner(
      stub((job) => workIt(job)),
      { log: (line) => lines.push(line) },
    )
    r.start()
    await vi.waitFor(() => expect(lines.some((line) => line.startsWith('[runner] release'))).toBe(true))
    expect(lines.map((line) => line.split(' ')[1])).toEqual(['claim', 'settle', 'release'])
    expect(lines.every((line) => line.includes(`run=${id}`))).toBe(true)
    expect((await row(id!)).lease_owner).toBeNull()
  })

  it('an outside agent’s claim is never taken by a runner', async () => {
    const [id] = await queued(1)
    await queueDeps.setClaim(id!, 'Claude Code', 'mcp:ann', clock + 600_000)
    expect(await queueDeps.take(id!, 'runner:a', clock + LEASE_MS, clock + 700_000)).toBe(false)
    expect(await queueDeps.claimNext('runner:a', clock + LEASE_MS, clock, ['task'])).toBeUndefined()
  })
})

describe('two runners on one database (AC-2)', () => {
  it('never execute the same run: each queued run is executed once', async () => {
    const ids = await queued(12)
    const executed: { runner: string; runId: string }[] = []
    const make = (name: string) =>
      runner(
        stub((job) =>
          workIt(job, async () => {
            executed.push({ runner: name, runId: job.run!.id })
            await sleep(5 + Math.floor(Math.random() * 15))
          }),
        ),
        { cap: 3 },
      )
    const a = make('a').start()
    const b = make('b').start()
    await vi.waitFor(
      async () => {
        await Promise.all([a.poke(), b.poke()])
        expect(ids.map((id) => runs.getRun(id)?.state)).toEqual(ids.map(() => 'done'))
      },
      { timeout: 15_000, interval: 20 },
    )
    await Promise.all([a.idle(), b.idle()])
    await runs.flushRuns()
    expect(executed.map((e) => e.runId).sort()).toEqual([...ids].sort())
    expect(new Set(executed.map((e) => e.runner)).size).toBe(2)
    for (const id of ids) expect(await row(id)).toMatchObject({ state: 'done', lease_owner: null, lease_until: 0 })
  })

  it('adopting the same runs from two runners: each run goes to one of them', async () => {
    const ids = await queued(6)
    const idle = stub(async () => {})
    const a = runner(idle, { claim: false })
    const b = runner(idle, { claim: false })
    const [fromA, fromB] = await Promise.all([a.adopt('c1', ids), b.adopt('c1', [...ids].reverse())])
    expect([...fromA, ...fromB].sort()).toEqual([...ids].sort())
    expect(fromA.filter((id) => fromB.includes(id))).toEqual([])
  })
})

describe('resume (AC-3)', () => {
  it('a runner killed mid-run: the run is queued again as attempt + 1, the next runner is told what it did, and past the max it fails', async () => {
    const [id] = await queued(1)
    const notes: (string | undefined)[] = []
    /* each execution reports some work, then hangs: its process is killed */
    const hangs = (frame: string, words: string) =>
      stub(async (job) => {
        notes.push(job.note)
        await runs.holdRun(job.run!.id)
        runs.moveRun(job.run!.id, 'running')
        runs.emit(job.run!.id, {
          type: 'step_start',
          payload: { stepId: `s-${frame}`, tool: 'edit_frame_html', summary: `Edit ${frame}` },
        })
        runs.emit(job.run!.id, {
          type: 'step_end',
          payload: { stepId: `s-${frame}`, tool: 'edit_frame_html', ok: true },
        })
        runs.touchFrame(job.run!.id, `frm_${frame}`, { name: frame, created: true })
        runs.emit(job.run!.id, { type: 'text', payload: { delta: words } })
        await new Promise(() => {})
      })

    const first = runner(hangs('Hero', 'Laying out the hero.')).start()
    await vi.waitFor(() => expect(runs.getRun(id!)?.state).toBe('running'))
    await runs.flushRuns()
    first.close() /* killed: no more heartbeat, nothing released */
    expect(await row(id!)).toMatchObject({ state: 'running', attempt: 1 })

    /* before the lease runs out, nobody touches it */
    const second = runner(hangs('Pricing', 'Now the pricing table.'))
    second.start()
    await second.poke()
    expect(runs.getRun(id!)).toMatchObject({ state: 'running', attempt: 1 })

    clock += LEASE_MS + 1
    await second.poke() /* resumes it: queued, attempt 2 */
    await runs.flushRuns()
    await second.poke() /* and takes it */
    await vi.waitFor(() => expect(runs.getRun(id!)).toMatchObject({ state: 'running', attempt: 2 }))
    expect(notes[0]).toBeUndefined()
    expect(notes[1]).toContain('cut off')
    expect(notes[1]).toContain('Frames it touched: “Hero” (frm_Hero, created)')
    expect(notes[1]).toContain('Its last steps: Edit Hero (done)')
    expect(notes[1]).toContain('Its last words: “Laying out the hero.”')
    expect(notes[1]).not.toContain('Pricing')
    await runs.flushRuns()
    second.close()

    clock += LEASE_MS + 1
    const third = runner(hangs('Footer', 'Footer next.')).start()
    await third.poke()
    await runs.flushRuns()
    await third.poke()
    await vi.waitFor(() => expect(runs.getRun(id!)).toMatchObject({ state: 'running', attempt: 3 }))
    /* the note is about the attempt just before, not the first one */
    expect(notes[2]).toContain('“Pricing” (frm_Pricing, created)')
    expect(notes[2]).toContain('Now the pricing table.')
    expect(notes[2]).not.toContain('Hero')
    await runs.flushRuns()
    third.close()

    /* the third death is one too many (two resumes allowed): it fails */
    clock += LEASE_MS + 1
    const fourth = runner(hangs('Never', 'never')).start()
    await fourth.poke()
    await runs.flushRuns()
    expect(runs.getRun(id!)).toMatchObject({ state: 'failed', attempt: 3, error: GAVE_UP_REASON })
    expect(notes).toHaveLength(3)
    await fourth.idle()
    expect(await row(id!)).toMatchObject({ state: 'failed', lease_owner: null, lease_until: 0 })
    const queuedMoves = (await runs.readEventsOfTypes(id!, ['state'])).flatMap((e) =>
      e.type === 'state' && e.payload.to === 'queued' ? [e.payload] : [],
    )
    expect(queuedMoves.map((p) => p.resumed ?? false)).toEqual([false, true, true])
  })

  it('a shutdown past the grace ends the leases at once: the next runner resumes without waiting', async () => {
    const [id] = await queued(1)
    const stuck = runner(
      stub(async (job) => {
        await runs.holdRun(job.run!.id)
        runs.moveRun(job.run!.id, 'running')
        await new Promise(() => {})
      }),
    ).start()
    await vi.waitFor(() => expect(runs.getRun(id!)?.state).toBe('running'))
    await stuck.drain(50)
    await runs.flushRuns()
    expect(await row(id!)).toMatchObject({ state: 'running', lease_until: 0 })
    expect(stuck.stats()).toMatchObject({ held: 0, draining: true })
    /* no clock change: the lease already ended */
    const next = runner(stub((job) => workIt(job))).start()
    await next.poke()
    await runs.flushRuns()
    await next.poke()
    await vi.waitFor(() => expect(runs.getRun(id!)).toMatchObject({ state: 'done', attempt: 2 }))
  })
})

describe('the cap and the clock (AC-4)', () => {
  it('holds at most `cap` runs at once', async () => {
    const ids = await queued(5)
    let now = 0
    let most = 0
    const gates = new Map<string, () => void>()
    const r = runner(
      stub((job) =>
        workIt(job, async (id) => {
          most = Math.max(most, ++now)
          await new Promise<void>((resolve) => gates.set(id, resolve))
          now--
        }),
      ),
      { cap: 2 },
    ).start()
    await vi.waitFor(() => expect(gates.size).toBe(2))
    await r.poke()
    await sleep(30)
    expect(gates.size).toBe(2)
    expect(r.stats()).toMatchObject({ executing: 2, held: 2 })
    while (ids.some((id) => runs.getRun(id)?.state !== 'done')) {
      for (const [id, open] of gates) {
        gates.delete(id)
        open()
      }
      await sleep(10)
      await r.poke()
    }
    expect(most).toBe(2)
  })

  it('sweeps at most `cap` canvases at once, and one asked again mid-sweep once more after', async () => {
    let now = 0
    let most = 0
    const swept: string[] = []
    const gates: (() => void)[] = []
    const r = runner(
      stub(async (job) => {
        swept.push(job.canvasId)
        most = Math.max(most, ++now)
        await new Promise<void>((resolve) => gates.push(resolve))
        now--
      }),
      { cap: 2, claim: false },
    )
    for (const canvasId of ['a', 'b', 'c', 'd']) r.request(canvasId)
    r.request('a') /* new work on a canvas being swept */
    expect(r.stats()).toMatchObject({ executing: 2, waiting: 2 })
    while (swept.length < 5 || gates.length > 0) {
      gates.shift()?.()
      await sleep(5)
    }
    await r.idle()
    expect(most).toBe(2)
    expect(swept.sort()).toEqual(['a', 'a', 'b', 'c', 'd'])
  })

  it('ends a run past its wall-clock budget, failed with the reason, and lets it go', async () => {
    const [id] = await queued(1)
    const executor = stub((job) =>
      workIt(job, async (runId) => {
        while (runs.getRun(runId)?.state === 'running') await sleep(10)
      }),
    )
    const r = runner(executor, { timeoutMs: 80 }).start()
    await vi.waitFor(() => expect(runs.getRun(id!)?.state).toBe('failed'), { timeout: 2_000 })
    expect(executor.timedOut).toEqual([id])
    expect(runs.getRun(id!)?.error).toBe(timeoutReason(80))
    await r.idle()
    await runs.flushRuns()
    expect(await row(id!)).toMatchObject({ state: 'failed', lease_owner: null })
    const errors = await runs.readEventsOfTypes(id!, ['error'])
    expect(errors.map((e) => e.type === 'error' && e.payload.reason)).toEqual([timeoutReason(80)])
  })
})

describe('a claimed run nothing works', () => {
  /** A worker's registry: it knows no run but through the database. */
  const asWorker = async (count: number) => {
    const ids = await queued(count)
    runs._resetRuns()
    return ids
  }

  it('goes back for later when its history cannot be read, and its canvas is free', async () => {
    const [broken, next] = await asWorker(2)
    const read = vi.spyOn(runs.runDeps, 'loadEventsOfTypes').mockRejectedValueOnce(new Error('Connection terminated'))
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const executed: string[] = []
    const r = runner(
      stub(async (job, self) => {
        executed.push(job.run!.id)
        await self.handBack(job.run!.id, clock + 3_600_000)
      }),
      { cap: 1 },
    ).start()
    await vi.waitFor(() => expect(executed).toEqual([next]))
    await r.idle()
    expect(r.stats()).toMatchObject({ held: 0, executing: 0 })
    expect(await row(broken!)).toMatchObject({ state: 'queued', lease_owner: null, lease_until: clock + LEASE_MS })
    /* a lease later, it is worked like any other */
    clock += LEASE_MS + 1
    await r.poke()
    await vi.waitFor(() => expect(executed).toEqual([next, broken]))
    await r.idle()
    read.mockRestore()
    error.mockRestore()
  })

  it('makes the runner leave the queue alone when what it needs does not answer', async () => {
    const [first, second] = await asWorker(2)
    const executed: string[] = []
    const r = runner(
      stub(async (job, self) => {
        executed.push(job.run!.id)
        if (executed.length === 1) self.rest(5_000)
        await self.handBack(job.run!.id, clock + 3_600_000)
      }),
      { cap: 1 },
    ).start()
    await vi.waitFor(() => expect(executed).toEqual([first]))
    await r.idle()
    await r.poke()
    expect(executed).toEqual([first])
    clock += 5_000
    await r.poke()
    await vi.waitFor(() => expect(executed).toEqual([first, second]))
    await r.idle()
  })
})

describe('what workers add to the queue (docs/runs.md, Modes)', () => {
  const claim = (owner: string, at = clock) =>
    queueDeps.claimNext(owner, at + LEASE_MS, at, ['task'], { onePerCanvas: true })

  it('gives workers racing for the queue one run each, never the same', async () => {
    const ids = [...(await queued(1, 'a')), ...(await queued(1, 'b')), ...(await queued(1, 'c'))]
    const taken = await Promise.all(Array.from({ length: 8 }, (_, i) => claim(`runner:${i}`)))
    expect(taken.flatMap((run) => (run ? [run.id] : [])).sort()).toEqual([...ids].sort())
  })

  it('passes over a canvas another run of is leased, until it is let go', async () => {
    const [first, second] = await queued(2, 'busy')
    const [elsewhere] = await queued(1, 'free')
    expect((await claim('runner:a'))?.id).toBe(first)
    expect((await claim('runner:b'))?.id).toBe(elsewhere)
    expect(await claim('runner:c')).toBeUndefined()
    runs.moveRun(first!, 'stopped', { by: 'Ann' })
    await runs.flushRuns()
    await queueDeps.handBack(first!, 'runner:a')
    expect((await claim('runner:c'))?.id).toBe(second)
  })

  it('takes a run back: free at once, for later, or left to be resumed', async () => {
    const [id] = await queued(1)
    await claim('runner:a')
    await queueDeps.handBack(id!, 'runner:b') /* not its own to give */
    expect((await row(id!)).lease_owner).toBe('runner:a')
    await queueDeps.handBack(id!, 'runner:a', clock + 30_000)
    expect(await claim('runner:b')).toBeUndefined()
    expect((await claim('runner:b', clock + 30_000))?.id).toBe(id)

    /* handed back for later, then something changed on the canvas */
    await queueDeps.handBack(id!, 'runner:b', clock + 60_000)
    await queueDeps.offerAgain('c1')
    expect((await claim('runner:c'))?.id).toBe(id)

    /* still at work: it keeps its owner with a lease that is over */
    runs.moveRun(id!, 'running')
    await runs.flushRuns()
    await queueDeps.handBack(id!, 'runner:c', clock + 60_000)
    expect(await row(id!)).toMatchObject({ lease_owner: 'runner:c', lease_until: 0 })
    expect((await queueDeps.expired(clock, ['task'], false)).map((run) => run.id)).toEqual([id])
  })

  it('hands a live lease over, and renews none of a run that settled', async () => {
    const [id] = await queued(1)
    await claim('runner:worker')
    const until = clock + LEASE_MS
    expect(await queueDeps.handOver(id!, 'runner:other', 'runner:web', until, clock)).toBe(false)
    expect(await queueDeps.handOver(id!, 'runner:worker', 'runner:web', until, clock)).toBe(true)
    expect(await queueDeps.renew('runner:worker', [id!], until)).toEqual([])
    expect(await queueDeps.renew('runner:web', [id!], until)).toEqual([id])
    runs.moveRun(id!, 'stopped', { by: 'Ann' })
    await runs.flushRuns()
    expect(await queueDeps.renew('runner:web', [id!], until)).toEqual([])
  })

  it('calls them for a canvas with a run that waits, and for no other', async () => {
    const [id] = await queued(1, 'waiting')
    await claim('runner:a')
    await queueDeps.handBack(id!, 'runner:a', clock + 60_000)
    const notify = vi.fn(async () => {})
    linkWorkers({ notify, listen: async () => {}, close: async () => {} })
    const offered = vi.spyOn(queueDeps, 'offerAgain')
    /* a desktop app comes online: every canvas its person can edit is asked for */
    await Promise.all(['one', 'two', 'three', 'waiting'].map(callWorkers))
    linkWorkers(undefined)
    expect(offered.mock.calls).toEqual([['waiting']])
    expect(notify).toHaveBeenCalledTimes(1)
    offered.mockRestore()
    expect((await claim('runner:b'))?.id).toBe(id)
  })
})
