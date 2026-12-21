import { hostname } from 'node:os'
import { nanoid } from 'nanoid'
import type { RunKind } from '../shared/runs.ts'
import * as runs from './runs.ts'
import { queueDeps, type LeaseRow } from './runQueue.ts'
import { attemptHistory } from './runResume.ts'

/**
 * The runner (docs/runs.md, The queue): what executes the agent's runs, with
 * a lease on each one in Postgres (server/runQueue.ts).
 *
 * It starts at most `cap` executions at once. An execution is either a
 * canvas's waiting work (the resident sweeps it, oldest first, and leases
 * each run it takes with `adopt`) or, for a runner that `claim`s, the oldest
 * queued run it serves, leased straight from the queue. While a run is held
 * its lease is renewed on a heartbeat; it is released when the run leaves
 * `running`. A run held past `timeoutMs` is ended by the executor. A run whose
 * lease ran out (its process died) is resumed: back in the queue as a new
 * attempt, up to `maxResumes` times in a row, then failed. On shutdown the
 * runner stops starting work, gives running executions `graceMs`, and ends the
 * leases of what is still running so the next runner resumes it.
 */

export type RunnerMode = 'inline' | 'separate'

export interface RunJob {
  canvasId: string
  /** the run taken from the queue for this execution (a claiming runner) */
  run?: LeaseRow
  /** what the attempt before it did, when the run was resumed */
  note?: string
}

export interface RunExecutor {
  /** the kinds of run it executes: what it takes from the queue and resumes */
  readonly kinds: readonly RunKind[]
  /** one execution; it leases each run it takes with `runner.adopt` */
  execute(job: RunJob, runner: Runner): Promise<void>
  /** the run went past its wall-clock budget: end it, failed */
  timeOut(runId: string, reason: string): void
  /** its lease ran out: put its work back in the queue as a new attempt
   *  (`moveRun(…, 'queued', { resumed: true })`); false when it cannot be */
  resume(runId: string, reason: string): boolean
  /** its lease ran out and it is not resumed: end it, failed */
  fail(runId: string, reason: string): void
  /** a person stopped it from another process (separate mode) */
  stop?(runId: string, by: string): boolean
}

export interface RunnerOptions {
  executor: RunExecutor
  /** this runner's name on the leases it holds */
  owner?: string
  cap: number
  timeoutMs: number
  graceMs: number
  maxResumes: number
  /** take queued runs from the database (a worker), rather than being told */
  claim?: boolean
  /** how long a lease lasts without a heartbeat; the heartbeat and the queue
   *  sweep follow it unless they are set */
  leaseMs?: number
  heartbeatMs?: number
  pollMs?: number
  log?: (line: string) => void
  now?: () => number
}

/** How long a lease lasts without a heartbeat. */
export const LEASE_MS = 60_000
/** The most time between two looks at the queue. */
const POLL_MS = 5_000
/** A lease is renewed this many times before it would run out. */
const BEATS_PER_LEASE = 4

/** A duration in words: "20 minutes", "1 minute", "45 seconds". */
function durationWords(ms: number): string {
  const [count, unit] =
    ms >= 60_000 ? [Math.round(ms / 60_000), 'minute'] : [Math.max(1, Math.round(ms / 1000)), 'second']
  return `${count} ${unit}${count === 1 ? '' : 's'}`
}

export const timeoutReason = (ms: number) =>
  `Stopped after ${durationWords(ms)}: a run may take at most that long. Retry when you are ready.`
export const RESUME_REASON = 'Picked up again: the process running it stopped before it finished.'
export const GAVE_UP_REASON =
  'The process running it stopped too many times before it finished. Retry when you are ready.'

/** A runner's name: where it runs, and a nonce so a restart is a new owner. */
export function runnerName(role: string): string {
  return `runner:${role}:${hostname()}:${process.pid}:${nanoid(6)}`
}

interface Held {
  canvasId: string
  timer: ReturnType<typeof setTimeout>
}

export class Runner {
  readonly owner: string
  readonly cap: number
  private readonly options: RunnerOptions
  private readonly leaseMs: number
  private readonly heartbeatMs: number
  private readonly pollMs: number
  private readonly now: () => number
  private readonly log: (line: string) => void
  /** running executions: by canvas (a sweep) or `run:<id>` (a claimed run) */
  private readonly active = new Map<string, Promise<void>>()
  /** canvases waiting for a slot, oldest request first */
  private readonly pending: string[] = []
  /** canvases asked for again while their execution ran */
  private readonly again = new Set<string>()
  private readonly held = new Map<string, Held>()
  /** runs whose lease is being taken right now */
  private readonly adopting = new Set<string>()
  /** each run's lease writes, chained so a release never lands after the next take */
  private readonly leaseWrites = new Map<string, Promise<void>>()
  private draining = false
  private startedAt = 0
  private timers: ReturnType<typeof setInterval>[] = []
  private ticking: Promise<void> | undefined
  private readonly unsubscribe: () => void

  constructor(options: RunnerOptions) {
    this.options = options
    this.owner = options.owner ?? runnerName('inline')
    this.cap = Math.max(1, options.cap)
    this.leaseMs = options.leaseMs ?? LEASE_MS
    this.heartbeatMs = options.heartbeatMs ?? Math.max(1, Math.floor(this.leaseMs / BEATS_PER_LEASE))
    this.pollMs = options.pollMs ?? Math.min(POLL_MS, this.heartbeatMs)
    this.now = options.now ?? Date.now
    this.log = options.log ?? ((line) => console.log(line))
    /* a held run that leaves `running` (settles, waits on a person, goes down
       its pipeline) is let go at once */
    this.unsubscribe = runs.onRunMoved((run) => {
      if (run.state !== 'running' && this.held.has(run.id)) this.settle(run.id, run.state)
    })
  }

  /** Begin the heartbeat and the queue sweep; the first sweep also resumes
   *  the runs left without a lease by a process that died before taking one. */
  start(): this {
    if (this.startedAt) return this
    this.startedAt = this.now()
    this.timers.push(setInterval(() => void this.heartbeat(), this.heartbeatMs))
    this.timers.push(setInterval(() => void this.tick(false), this.pollMs))
    for (const timer of this.timers) timer.unref?.()
    void this.tick(true)
    return this
  }

  /** Look at the queue now: resume what expired and, claiming, take work. */
  poke(): Promise<void> {
    return this.tick(false)
  }

  /** How it is doing, for /healthz. */
  stats() {
    return {
      owner: this.owner,
      cap: this.cap,
      executing: this.active.size,
      waiting: this.pending.length,
      held: this.held.size,
      draining: this.draining,
    }
  }

  /** Runs this runner holds now. */
  heldRuns(): string[] {
    return [...this.held.keys()]
  }

  /** A canvas has work waiting: sweep it when a slot is free. Asked again
   *  while its sweep runs, it is swept once more after. */
  request(canvasId: string) {
    if (this.draining) return
    if (this.active.has(canvasId)) {
      this.again.add(canvasId)
      return
    }
    if (!this.pending.includes(canvasId)) this.pending.push(canvasId)
    this.pump()
  }

  /**
   * Lease the runs an execution is about to take, oldest first. Returns the
   * ones it now holds: a run another runner holds is left to it.
   */
  async adopt(canvasId: string, runIds: readonly string[]): Promise<string[]> {
    const adopted: string[] = []
    for (const id of runIds) {
      if (this.held.has(id)) {
        adopted.push(id)
        continue
      }
      this.adopting.add(id)
      try {
        await runs.whenWritten(id)
        const now = this.now()
        const taken = await this.leaseWrite(id, () => queueDeps.take(id, this.owner, now + this.leaseMs, now))
        if (!taken) {
          this.log(`[runner] skip run=${id} canvas=${canvasId}: another runner holds it`)
          continue
        }
        this.track(id, canvasId)
        this.log(`[runner] claim run=${id} canvas=${canvasId} owner=${this.owner}`)
        adopted.push(id)
      } finally {
        this.adopting.delete(id)
      }
    }
    return adopted
  }

  /** Let a leased run go without it moving: the execution did not take it
   *  after all (someone else claimed or stopped it meanwhile). */
  letGo(runId: string) {
    this.settle(runId, 'not taken')
  }

  /** A person stopped a run this runner holds (from the web process). */
  stop(runId: string, by: string): boolean {
    if (!this.held.has(runId)) return false
    return this.options.executor.stop?.(runId, by) ?? false
  }

  /**
   * Shut down: start nothing new, let running executions finish up to the
   * grace, then end the leases of the runs still running so the next runner
   * resumes them. Work still waiting stays in the queue for the next runner.
   */
  async drain(graceMs = this.options.graceMs): Promise<void> {
    this.draining = true
    this.pending.length = 0
    this.again.clear()
    for (const timer of this.timers.splice(1)) clearInterval(timer)
    const all = Promise.allSettled([...this.active.values()])
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([all, new Promise<void>((resolve) => (timer = setTimeout(resolve, graceMs)))])
    clearTimeout(timer)
    for (const [id, held] of [...this.held]) {
      clearTimeout(held.timer)
      this.held.delete(id)
      this.log(`[runner] release run=${id} canvas=${held.canvasId}: shutting down, the next runner resumes it`)
      void this.leaseWrite(id, () => queueDeps.expire(id, this.owner))
    }
    await Promise.allSettled([...this.leaseWrites.values()])
    this.close()
  }

  /** Stop the timers and the run listener (tests; after drain). */
  close() {
    for (const timer of this.timers.splice(0)) clearInterval(timer)
    for (const held of this.held.values()) clearTimeout(held.timer)
    this.unsubscribe()
  }

  /** Resolves once every execution has ended (tests). */
  async idle(): Promise<void> {
    while (this.active.size > 0) await Promise.allSettled([...this.active.values()])
    await Promise.allSettled([...this.leaseWrites.values()])
  }

  /* ---- inside ---- */

  private pump() {
    while (!this.draining && this.active.size < this.cap && this.pending.length > 0) {
      this.launch({ canvasId: this.pending.shift()! })
    }
    if (this.options.claim && this.startedAt) void this.claimQueued()
  }

  private launch(job: RunJob) {
    const key = job.run ? `run:${job.run.id}` : job.canvasId
    const execution = (async () => {
      try {
        await this.options.executor.execute(job, this)
      } catch (err) {
        console.error(`[runner] an execution on canvas ${job.canvasId} failed`, err)
      }
    })().finally(() => {
      this.active.delete(key)
      if (!job.run && this.again.delete(job.canvasId)) this.request(job.canvasId)
      else this.pump()
    })
    this.active.set(key, execution)
  }

  private track(runId: string, canvasId: string) {
    const timeoutMs = this.options.timeoutMs
    const timer = setTimeout(() => this.timedOut(runId), timeoutMs)
    timer.unref?.()
    this.held.set(runId, { canvasId, timer })
  }

  private timedOut(runId: string) {
    const held = this.held.get(runId)
    if (!held) return
    this.log(`[runner] timeout run=${runId} canvas=${held.canvasId} after ${this.options.timeoutMs}ms`)
    this.options.executor.timeOut(runId, timeoutReason(this.options.timeoutMs))
  }

  private settle(runId: string, state: string) {
    const held = this.held.get(runId)
    if (!held) return
    clearTimeout(held.timer)
    this.held.delete(runId)
    this.log(`[runner] settle run=${runId} canvas=${held.canvasId} state=${state}`)
    /* after the run's state lands: a free lease on a row still reading
       `queued` would let another runner take a run that already ran */
    void this.leaseWrite(runId, async () => {
      await runs.whenWritten(runId)
      await queueDeps.release(runId, this.owner)
      this.log(`[runner] release run=${runId} canvas=${held.canvasId}`)
    })
  }

  /** Lease writes for one run land in the order they were asked for. */
  private leaseWrite<T>(runId: string, write: () => Promise<T>): Promise<T> {
    const before = this.leaseWrites.get(runId) ?? Promise.resolve()
    const result = before.then(write)
    const done = result.then(
      () => undefined,
      (err: unknown) => console.error(`[runner] a lease write for run ${runId} failed`, err),
    )
    this.leaseWrites.set(runId, done)
    void done.then(() => {
      if (this.leaseWrites.get(runId) === done) this.leaseWrites.delete(runId)
    })
    return result
  }

  private async heartbeat() {
    const ids = [...this.held.keys()]
    if (ids.length === 0) return
    try {
      const still = new Set(await queueDeps.renew(this.owner, ids, this.now() + this.leaseMs))
      for (const id of ids) {
        const held = this.held.get(id)
        if (!held || still.has(id)) continue
        /* another runner resumed it: this one's heartbeat stopped for longer than a lease */
        clearTimeout(held.timer)
        this.held.delete(id)
        this.log(`[runner] lost run=${id} canvas=${held.canvasId}: its lease ran out`)
      }
    } catch (err) {
      console.error('[runner] could not renew the leases', err)
    }
  }

  private tick(boot: boolean): Promise<void> {
    this.ticking ??= (async () => {
      try {
        await this.resumeExpired(boot)
        if (this.options.claim) await this.claimQueued()
      } catch (err) {
        console.error('[runner] the queue sweep failed', err)
      } finally {
        this.ticking = undefined
      }
    })()
    return this.ticking
  }

  /** Runs whose lease ran out: back in the queue, or failed past the max. */
  private async resumeExpired(boot: boolean) {
    const { executor, maxResumes } = this.options
    const now = this.now()
    const rows = await queueDeps.expired(now, executor.kinds, boot)
    for (const row of rows) {
      if (this.held.has(row.id) || this.adopting.has(row.id)) continue
      /* never leased: only a run from before this runner started */
      if (row.leaseOwner === null && (row.startedAt ?? 0) >= this.startedAt) continue
      if (!(await queueDeps.takeExpired(row, this.owner, now + this.leaseMs))) continue
      const { resumes } = await attemptHistory(row.id)
      const resumed = resumes < maxResumes && executor.resume(row.id, RESUME_REASON)
      if (resumed) this.log(`[runner] resume run=${row.id} canvas=${row.canvasId} attempt=${row.attempt + 1}`)
      else {
        executor.fail(row.id, resumes < maxResumes ? runs.INTERRUPTED_REASON : GAVE_UP_REASON)
        this.log(`[runner] fail run=${row.id} canvas=${row.canvasId} after ${resumes} resume(s)`)
      }
      void this.leaseWrite(row.id, () => queueDeps.release(row.id, this.owner))
    }
  }

  /** A claiming runner fills its free slots from the queue, oldest first. */
  private claiming = false
  private async claimQueued() {
    if (this.claiming) return
    this.claiming = true
    try {
      while (!this.draining && this.active.size < this.cap) {
        const now = this.now()
        const row = await queueDeps.claimNext(this.owner, now + this.leaseMs, now, this.options.executor.kinds)
        if (!row) break
        this.track(row.id, row.canvasId)
        this.log(`[runner] claim run=${row.id} canvas=${row.canvasId} owner=${this.owner}`)
        const { note } = await attemptHistory(row.id)
        this.launch({ canvasId: row.canvasId, run: row, ...(note ? { note } : {}) })
      }
    } catch (err) {
      console.error('[runner] could not claim from the queue', err)
    } finally {
      this.claiming = false
    }
  }
}
