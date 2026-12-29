import { randomBytes, randomUUID } from 'node:crypto'
import type Anthropic from '@anthropic-ai/sdk'
import {
  DESKTOP_AWAY_REASON,
  type ClaudeCatalogModel,
  type LocalAgentJob,
  type LocalAgentResult,
} from '../shared/localAgent.ts'
import { cliFailure } from './cliFailure.ts'
import type { AcpAgent, AcpCatalogModel } from '../shared/acpAgent.ts'

/** Which desktop agent a run goes to: the Claude Plan, or an ACP agent. */
export type LocalAgentKind = 'claude' | AcpAgent

/** What one run is started with on the desktop. */
export interface LocalRunSettings {
  agent?: LocalAgentKind
  model: string
  effort?: LocalAgentJob['effort']
}

export interface LocalHarnessRequest {
  canvasId: string
  prompt: string
  system: string
  tools: Anthropic.Tool[]
  maxTurns: number
  /** Stops this canvas run without canceling other work for the account. */
  isCanceled?: () => boolean
  /** fires when the run's work is stopped, so the run ends now rather than
   *  on the next expiry sweep */
  signal?: AbortSignal
  execute: (block: Anthropic.ToolUseBlockParam) => Promise<Anthropic.ToolResultBlockParam>
}

interface Run {
  userId: string
  agent: LocalAgentKind
  deviceId?: string
  job: LocalAgentJob
  request: LocalHarnessRequest
  /** when its desktop last polled for it, or its agent last called a tool */
  lastSeen: number
  /** tool calls that have not answered yet */
  calls: number
  startedAt: number
  closing: boolean
  tail: Promise<unknown>
  resolve: (result: LocalAgentResult) => void
}

/** The models each desktop agent's CLI lists, as the page reports them. */
export interface LocalCatalogs {
  claude: ClaudeCatalogModel[]
  devin: AcpCatalogModel[]
  grok: AcpCatalogModel[]
}

/** A list outlives the desktop that gave it: the menu still reads while the
 *  computer sleeps, and its next poll brings the list up to date. */
const CATALOG_TTL_MS = 7 * 24 * 60 * 60_000

/** How long a desktop holds the place of its person's one device after a poll.
 *  Short: a reloaded page is a new device, and waits this long for its turn. */
const DEVICE_LEASE_MS = 30_000

/** How long a run outlives the last sign of its desktop: more than the minute a
 *  hidden page may leave between two polls, and under two with the sweep. */
const DESKTOP_AWAY_MS = 90_000

const MAX_RUN_MS = 30 * 60_000

/** Devices poll per agent, so a desktop running Devin is not the one
 *  holding the Claude Plan by accident. */
const deviceKey = (userId: string, agent: LocalAgentKind) => (agent === 'claude' ? userId : `${agent}:${userId}`)

/** A single server process owns each live canvas sweep, as with resident.ts.
 * Tokens expire with the run. No CLI credentials pass through this relay. */
export class LocalAgentRuns {
  private runs = new Map<string, Run>()
  /** `at`: its last poll. `heard`: it sent its list, or polled again after it was asked for one */
  private devices = new Map<string, { id: string; at: number; heard: boolean }>()
  /** the last sign of life of a person's desktop, a poll or a tool call */
  private signs = new Map<string, number>()
  /** what each desktop's CLI lists, as it last reported it */
  private catalogs = new Map<string, { deviceId: string; models: LocalCatalogs[LocalAgentKind]; at: number }>()

  private seen(userId: string, now: number, agent: LocalAgentKind) {
    return now - (this.devices.get(deviceKey(userId, agent))?.at ?? 0) < DEVICE_LEASE_MS
  }

  /** Whether work can be sent to the desktop now. Devin has an id per model and
   *  effort, which its list alone gives: until that is in, one poll after this
   *  process started, its work waits as it does for a desktop that is away. */
  online(userId: string, now = Date.now(), agent: LocalAgentKind = 'claude') {
    if (!this.seen(userId, now, agent)) return false
    return agent !== 'devin' || !!this.devices.get(deviceKey(userId, agent))?.heard
  }

  /** What the desktop's CLI listed last: empty when it answered nothing,
   *  undefined when no desktop has said (none seen, or an app that never asks). */
  catalog<A extends LocalAgentKind>(userId: string, agent: A): LocalCatalogs[A] | undefined {
    return this.catalogs.get(deviceKey(userId, agent))?.models as LocalCatalogs[A] | undefined
  }

  /** Whether this device has a list to send: it runs the person's work now and
   *  the server holds none of its own (a restart, another computer's). */
  wantsCatalog(userId: string, deviceId: string, agent: LocalAgentKind = 'claude'): boolean {
    const key = deviceKey(userId, agent)
    return this.devices.get(key)?.id === deviceId && this.catalogs.get(key)?.deviceId !== deviceId
  }

  poll<A extends LocalAgentKind = 'claude'>(
    userId: string,
    deviceId: string,
    now = Date.now(),
    agent: A = 'claude' as A,
    catalog?: LocalCatalogs[A],
  ): LocalAgentJob | null {
    const key = deviceKey(userId, agent)
    /* its own run, also when another computer took the place meanwhile */
    const own = this.waiting(userId, agent).find((r) => r.deviceId === deviceId)
    if (own) this.sign(own, now)
    const device = this.devices.get(key)
    if (device && device.id !== deviceId && this.seen(userId, now, agent)) return own?.job ?? null
    const held = this.catalogs.get(key)
    const heard = !!catalog || held?.deviceId === deviceId || device?.id === deviceId
    this.devices.set(key, { id: deviceId, at: now, heard })
    this.signs.set(key, now)
    if (catalog) this.catalogs.set(key, { deviceId, models: catalog, at: now })
    else if (held?.deviceId === deviceId) held.at = now
    const run = own ?? this.waiting(userId, agent).find((r) => !r.deviceId)
    if (!run) return null
    run.deviceId = deviceId
    this.sign(run, now)
    return run.job
  }

  private waiting(userId: string, agent: LocalAgentKind) {
    return [...this.runs.values()].filter(
      (r) => r.userId === userId && r.agent === agent && !r.closing && !r.request.isCanceled?.(),
    )
  }

  private sign(run: Run, now = Date.now()) {
    run.lastSeen = now
    this.signs.set(deviceKey(run.userId, run.agent), now)
  }

  start(
    userId: string,
    { agent = 'claude', model, effort }: LocalRunSettings,
    request: LocalHarnessRequest,
  ): Promise<LocalAgentResult> {
    const id = randomUUID()
    return new Promise((resolve) => {
      const run: Run = {
        userId,
        agent,
        request,
        resolve,
        lastSeen: Date.now(),
        calls: 0,
        startedAt: Date.now(),
        closing: false,
        tail: Promise.resolve(),
        job: {
          id,
          token: randomBytes(32).toString('hex'),
          model,
          ...(effort ? { effort } : {}),
          prompt: request.prompt,
          system: request.system,
          maxTurns: request.maxTurns,
          /* absent for the Plan, so a shell from before ACP reads it unchanged */
          ...(agent !== 'claude' ? { agent, tools: request.tools.map((tool) => tool.name) } : {}),
        },
      }
      this.runs.set(id, run)
      request.signal?.addEventListener('abort', () => void this.close(run, { success: false, text: 'Task stopped.' }), {
        once: true,
      })
    })
  }

  authorized(id: string, token: string): Run | undefined {
    const run = this.runs.get(id)
    return run && !run.closing && !run.request.isCanceled?.() && run.deviceId && token === run.job.token
      ? run
      : undefined
  }

  async execute(id: string, token: string, name: string, input: Record<string, unknown>) {
    const run = this.authorized(id, token)
    if (!run || !run.request.tools.some((tool) => tool.name === name)) throw new Error('Run or tool unavailable')
    this.sign(run)
    run.calls++
    const result = run.tail.then(() => {
      if (run.closing || run.request.isCanceled?.()) throw new Error('Run ended')
      return run.request.execute({ type: 'tool_use', id: randomUUID(), name, input })
    })
    run.tail = result
      .catch(() => {})
      .then(() => {
        run.calls--
        this.sign(run)
      })
    return result
  }

  async finish(id: string, userId: string, deviceId: string, result: LocalAgentResult) {
    const run = this.runs.get(id)
    if (!run || run.userId !== userId || run.deviceId !== deviceId || run.closing) return false
    await this.close(run, run.agent === 'claude' ? cliResult(result) : result)
    return true
  }

  private async close(run: Run, result: LocalAgentResult) {
    if (run.closing) return
    run.closing = true
    await run.tail
    this.runs.delete(run.job.id)
    run.resolve(result)
  }

  async cancel(userId: string, agent: LocalAgentKind = 'claude') {
    this.devices.delete(deviceKey(userId, agent))
    this.catalogs.delete(deviceKey(userId, agent))
    this.signs.delete(deviceKey(userId, agent))
    const name = agent === 'claude' ? 'Claude' : agent === 'devin' ? 'Devin' : 'Grok'
    await Promise.all(
      [...this.runs.values()]
        .filter((r) => r.userId === userId && r.agent === agent && !r.closing)
        .map((r) => this.close(r, failed(`Local ${name} run stopped.`))),
    )
  }

  /** How a run ends that nobody will finish, or nothing while it may go on. */
  private overdue(run: Run, now: number): LocalAgentResult | undefined {
    if (run.request.isCanceled?.()) return { success: false, text: 'Task stopped.' }
    /* one that waits for its turn lives as long as the desktop it waits for */
    const sign = run.deviceId ? run.lastSeen : (this.signs.get(deviceKey(run.userId, run.agent)) ?? 0)
    if (now - sign > DESKTOP_AWAY_MS) return failed(DESKTOP_AWAY_REASON)
    if (now - run.startedAt > MAX_RUN_MS) return failed('The run took more than 30 minutes. Retry when you are ready.')
    return undefined
  }

  async expire(now = Date.now()) {
    /* an agent whose call is still at work here is not away, however long it takes */
    for (const run of this.runs.values()) if (run.calls > 0 && !run.closing) this.sign(run, now)
    await Promise.all(
      [...this.runs.values()].flatMap((run) => {
        const result = run.closing ? undefined : this.overdue(run, now)
        return result ? [this.close(run, result)] : []
      }),
    )
    for (const [key, device] of this.devices) if (now - device.at > DESKTOP_AWAY_MS) this.devices.delete(key)
    for (const [key, at] of this.signs) if (now - at > DESKTOP_AWAY_MS) this.signs.delete(key)
    for (const [key, held] of this.catalogs) if (now - held.at > CATALOG_TTL_MS) this.catalogs.delete(key)
  }
}

const failed = (reason: string): LocalAgentResult => ({ success: false, text: reason, reason })

/** What Claude Code handed back. Of a failure, the words it gave go no further
 *  than this: they may name a file or hold a key. */
function cliResult(result: LocalAgentResult): LocalAgentResult {
  if (result.success) return result
  const { usage, outOfTurns } = result
  /* nothing broke: the run settles as one of a connected account does there */
  if (outOfTurns) return { success: false, text: '', outOfTurns, ...(usage ? { usage } : {}) }
  /* a desktop shell from before the short model names refuses them with a bare
     "Invalid model"; say what the person can do about it */
  const reason = /^invalid model$/i.test(result.text.trim())
    ? 'The Diazo desktop app on this device is too old for that model. Update it, or type an exact model id in Settings.'
    : cliFailure(result.text)
  return {
    ...(reason ? failed(reason) : { success: false, text: 'Claude Code did not finish and gave no reason.' }),
    ...(usage ? { usage } : {}),
  }
}

export const localAgentRuns = new LocalAgentRuns()
const cleanup = setInterval(() => {
  void localAgentRuns.expire()
}, 5_000)
cleanup.unref()
