import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import express from 'express'
import type { Server as HttpServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { LocalAgentJob } from '../shared/localAgent.ts'
import type { Run, RunEvent } from '../shared/runs.ts'
import type { ServerMessage } from '../shared/types.ts'

/**
 * A run of Claude Code that reached its limit of turns, from what the desktop
 * shell hands the page to the words on the card: the page, the route, the relay
 * and the resident are the real ones, and the shell gives what a fake CLI said
 * (`run_result` in desktop/src-tauri/src/claude.rs has its own test).
 */

const page = vi.hoisted(() => ({ localAgent: vi.fn(), pollLocalAgent: vi.fn(), finishLocalAgent: vi.fn() }))
const mocks = vi.hoisted(() => ({ pickModel: vi.fn() }))
vi.mock('../src/lib/api', () => ({ api: page, ApiError: class extends Error {} }))
vi.mock('../src/lib/store', () => ({ useStore: { getState: () => ({ allowanceChanged: () => {} }) } }))
vi.mock('../src/lib/steadyInterval', () => ({
  steadyInterval: (tick: () => void) => {
    const timer = setInterval(tick, 10)
    return () => clearInterval(timer)
  },
}))
vi.mock('../server/db/persist.ts', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return Object.fromEntries(
    Object.entries(actual).map(([key, value]) => [key, typeof value === 'function' ? async () => undefined : value]),
  )
})
vi.mock('../server/lint.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../server/lint.ts')>()),
  lintAndStore: async () => undefined,
}))
vi.mock('../server/agentModel.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../server/agentModel.ts')>()),
  pickModel: mocks.pickModel,
}))
vi.mock('../server/localAgentPreferences.ts', () => ({
  getLocalAgentPreference: async () => ({ enabled: true, model: 'haiku' }),
  saveLocalAgentPreference: async () => undefined,
}))

const actions = await import('../server/actions.ts')
const runs = await import('../server/runs.ts')
const { agentRunDeps } = await import('../server/agentRuns.ts')
const { store } = await import('../server/store.ts')
const { localAgentRuns } = await import('../server/localAgentRuns.ts')
const { localAgentRouter } = await import('../server/localAgent.ts')
await import('../server/resident.ts')
const { startLocalAgent } = await import('../src/lib/localAgent.ts')

const OUT_OF_TURNS = 'Diazo ran out of turns before finishing. Retry when you are ready.'
const SNAG = 'Diazo hit a snag before finishing. Retry when you are ready.'

/** What the shell says of a run that gave no text, the last thing one from before `subtype` knows. */
const noText = {
  success: false,
  text: 'Claude did not complete the task. Check your login and usage limits, then retry.',
  cliUsage: { modelUsage: { 'claude-haiku-5-5': { inputTokens: 2, outputTokens: 122 } } },
}
/** The `subtype` of Claude Code 2.1.354 at its `--max-turns`, read from a real run. */
const stopped = { ...noText, subtype: 'error_max_turns' }

let server: HttpServer
let origin = ''
beforeAll(async () => {
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    ;(req as unknown as { user: { id: string } }).user = { id: 'ann' }
    next()
  })
  app.use('/api/local-agent', localAgentRouter)
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve)
  })
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/local-agent`
})
afterAll(() => new Promise<void>((resolve) => void server.close(() => resolve())))

async function post(path: string, body: unknown) {
  const res = await fetch(origin + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  expect(res.status).toBe(200)
  return res.json()
}

let events: RunEvent[] = []
let canvasId = ''
let frameId = ''
let leave = () => {}
beforeEach(() => {
  events = []
  runs._resetRuns()
  const hear = (_canvasId: string, msg: ServerMessage) => void (msg.type === 'run:event' && events.push(msg.event))
  actions.wire(hear, () => {})
  runs.wireRuns(hear)
  runs.runDeps.saveRun = async () => undefined
  runs.runDeps.saveEvent = async () => undefined
  agentRunDeps.insert = async () => undefined
  canvasId = store.createCanvas('turns', 'ann').id
  frameId = actions.createFrame(
    canvasId,
    { name: 'Hero', html: '<!doctype html><html><body><h1>Hello</h1></body></html>' },
    { name: 'Ann', kind: 'user', color: '#000' },
  )!.id
  mocks.pickModel.mockResolvedValue({
    provider: 'claude-local',
    label: 'Claude CLI (haiku)',
    userId: 'ann',
    vision: false,
    run: () => Promise.reject(new Error('the desktop runs it')),
    runHarness: (request: Parameters<typeof localAgentRuns.start>[2]) =>
      localAgentRuns.start('ann', { model: 'haiku' }, request),
  })
  page.localAgent.mockResolvedValue({ enabled: true, model: 'haiku' })
  page.pollLocalAgent.mockImplementation((deviceId: string) => post('/poll', { deviceId }))
  page.finishLocalAgent.mockImplementation((id: string, deviceId: string, result: object) =>
    post(`/finish/${id}`, { deviceId, ...result }),
  )
})
afterEach(async () => {
  leave()
  await localAgentRuns.cancel('ann')
  vi.unstubAllGlobals()
})

/** The desktop app, whose CLI ends each run on `output` once it has drawn. */
function desktop(output: object, draw?: (job: LocalAgentJob) => Promise<unknown>) {
  const invoke = async (command: string, args?: { job: LocalAgentJob }) => {
    if (command === 'claude_status') return { installed: true, connected: true, enabled: true }
    if (command !== 'claude_run') return undefined
    await draw?.(args!.job)
    return structuredClone(output)
  }
  vi.stubGlobal('__DOOP_CLAUDE_CLI__', true)
  vi.stubGlobal('__TAURI__', { core: { invoke }, event: { listen: async () => () => {} } })
  leave = startLocalAgent('ann')
}

async function failed(run: Run) {
  await vi.waitFor(() => expect(runs.getRun(run.id)?.state).toBe('failed'), { timeout: 5000 })
  await runs.flushRuns()
  return runs.getRun(run.id)!.error
}
const card = () => {
  const task = actions.addQueuedCard(canvasId, 'Make the hero friendlier', 'Ann', undefined, [], 'ann')!
  return { task, run: runs.runForTask(task.id)! }
}
const ask = () => {
  const message = actions.postChatMessage(canvasId, {
    from: 'ann',
    fromUserId: 'ann',
    text: 'What do you think?',
    askAgent: true,
  })!
  return { message, run: runs.runForChat(message.id)! }
}

describe('Claude Code stopped at its limit of turns', () => {
  it('says so on the card, as a connected account does, and keeps what it drew', async () => {
    desktop(stopped, (job) =>
      localAgentRuns.execute(job.id, job.token, 'edit_frame_html', {
        frame_id: frameId,
        find: 'Hello',
        replace: 'Hello there',
      }),
    )
    const { task, run } = card()
    expect(await failed(run)).toBe(OUT_OF_TURNS)
    expect(actions.getTasks(canvasId).find(({ id }) => id === task.id)?.failureReason).toBe(OUT_OF_TURNS)
    expect(store.getFrame(frameId)?.html).toContain('<h1>Hello there</h1>')
    expect(runs.getRun(run.id)).toMatchObject({ frameIds: [frameId], tokensIn: 2, tokensOut: 122 })
    /* the reason is all it says: no words of the agent beside it */
    const own = events.filter((event) => event.runId === run.id)
    expect(own.some((event) => event.type === 'text')).toBe(false)
    expect(own.filter((event) => event.type === 'error').map((event) => event.payload)).toEqual([
      { reason: OUT_OF_TURNS, retryable: true },
    ])
  })

  it('says so once in the thread of an ask', async () => {
    desktop(stopped)
    const { message, run } = ask()
    expect(await failed(run)).toBe(OUT_OF_TURNS)
    const chat = actions.getChat(canvasId)
    expect(chat.find(({ id }) => id === message.id)?.failureReason).toBe(OUT_OF_TURNS)
    expect(chat.filter(({ text }) => text === OUT_OF_TURNS)).toHaveLength(1)
    expect(chat).toHaveLength(2)
  })
})

describe('any other end', () => {
  it.each<[string, object, string]>([
    ['an app from before it said how a run ended', noText, SNAG],
    ['an end that nobody can explain', { ...noText, subtype: 'error_during_execution' }, SNAG],
    [
      'a reason of Claude Code’s own',
      { success: false, text: 'Usage limit reached', subtype: 'success' },
      'Usage limit reached.',
    ],
  ])('is told as it was: %s', async (_what, output, reason) => {
    desktop(output)
    expect(await failed(card().run)).toBe(reason)
    expect(await failed(ask().run)).toBe(reason)
  })

  it('stays a Stop when a person stops it', async () => {
    let started = () => {}
    const working = new Promise<void>((resolve) => (started = resolve))
    desktop(stopped, () => {
      started()
      return new Promise(() => {})
    })
    const { task, run } = card()
    await working
    actions.stopCard(canvasId, task.id, 'Ann')
    await vi.waitFor(() => expect(runs.getRun(run.id)?.state).toBe('stopped'))
    expect(runs.getRun(run.id)?.error).toBeUndefined()
  })

  it('takes a result with the word of a new app from a page that does not read it', async () => {
    const deviceId = crypto.randomUUID()
    await post('/poll', { deviceId })
    const { run } = card()
    const job = await vi.waitFor(async () => {
      const answer = (await post('/poll', { deviceId })) as { job: LocalAgentJob | null }
      expect(answer.job).not.toBeNull()
      return answer.job!
    })
    const { cliUsage: _usage, ...output } = stopped
    await post(`/finish/${job.id}`, { deviceId, ...output })
    expect(await failed(run)).toBe(SNAG)
  })
})
