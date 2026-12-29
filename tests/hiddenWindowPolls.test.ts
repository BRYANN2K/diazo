// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  localAgent: vi.fn(),
  pollLocalAgent: vi.fn(),
  acpAgent: vi.fn(),
  pollAcpAgent: vi.fn(),
  finishLocalAgent: vi.fn(),
}))
vi.mock('../src/lib/api', () => ({ api, ApiError: class extends Error {} }))
vi.mock('../src/lib/store', () => ({ useStore: { getState: () => ({ allowanceChanged: () => {} }) } }))
import { startLocalAgent } from '../src/lib/localAgent'
import { startAcpAgents } from '../src/lib/acpAgent'

/**
 * Chromium gives the timers of a page hidden for a while one call a minute, and
 * leaves those of a worker alone. Here the page's own are that slow, so whatever
 * keeps its pace has its clock in a worker.
 */

const SECOND = 1_000
const MINUTE = 60 * SECOND

class WorkerClock {
  static made: WorkerClock[] = []
  static broken = false
  onmessage?: () => void
  onerror?: () => void
  private timer?: ReturnType<typeof setInterval>
  constructor() {
    WorkerClock.made.push(this)
    if (WorkerClock.broken) queueMicrotask(() => this.onerror?.())
  }
  postMessage(ms: number) {
    if (!WorkerClock.broken) this.timer = everyMs(() => this.onmessage?.(), ms)
  }
  terminate() {
    clearInterval(this.timer)
  }
}
let everyMs: typeof globalThis.setInterval

const invoke = vi.fn()
const asked = (command: string) => invoke.mock.calls.filter(([name]) => name === command).length
const job = { id: 'job-1', token: 't', model: 'sonnet', prompt: '', system: '', maxTurns: 1 }

beforeEach(() => {
  vi.useFakeTimers()
  everyMs = globalThis.setInterval
  const hidden = (callback: () => void, ms = 0) => everyMs(callback, Math.max(ms, MINUTE))
  vi.stubGlobal('setInterval', hidden)
  window.setInterval = hidden as unknown as typeof window.setInterval
  WorkerClock.made = []
  WorkerClock.broken = false
  vi.stubGlobal('Worker', WorkerClock)
  vi.stubGlobal('__DOOP_CLAUDE_CLI__', true)
  vi.stubGlobal('__DOOP_ACP_AGENTS__', ['devin', 'grok'])
  vi.stubGlobal('__TAURI__', { core: { invoke }, event: { listen: async () => () => {} } })
  invoke.mockImplementation(async (command: string) =>
    command.endsWith('_status')
      ? { installed: true, connected: true, enabled: true, models: [{ id: 'm' }] }
      : undefined,
  )
  api.localAgent.mockResolvedValue({ enabled: true, model: 'sonnet' })
  api.acpAgent.mockResolvedValue({ enabled: true, model: 'm' })
  api.pollLocalAgent.mockResolvedValue({ job: null, enabled: true })
  api.pollAcpAgent.mockResolvedValue({ job: null, enabled: true })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it('keeps Claude Code, Devin and Grok polling every three seconds', async () => {
  const stops = [startLocalAgent('alice'), startAcpAgents('alice')]
  await vi.advanceTimersByTimeAsync(5 * MINUTE)
  const acpPolls = (agent: string) => api.pollAcpAgent.mock.calls.filter(([name]) => name === agent).length
  for (const polls of [api.pollLocalAgent.mock.calls.length, acpPolls('devin'), acpPolls('grok')])
    expect(polls).toBeGreaterThanOrEqual(99)
  for (const stop of stops) stop()
  const before = api.pollLocalAgent.mock.calls.length + api.pollAcpAgent.mock.calls.length
  await vi.advanceTimersByTimeAsync(5 * MINUTE)
  expect(api.pollLocalAgent.mock.calls.length + api.pollAcpAgent.mock.calls.length).toBe(before)
})

it('stops the CLI within seconds of a Stop', async () => {
  invoke.mockImplementation((command: string) => {
    if (command.endsWith('_run')) return new Promise(() => {})
    return Promise.resolve(
      command.endsWith('_status') ? { installed: true, connected: true, enabled: true, models: [] } : undefined,
    )
  })
  api.pollLocalAgent.mockResolvedValue({ job, enabled: true })
  api.pollAcpAgent.mockImplementation(async (agent: string) => ({ job: { ...job, agent }, enabled: true }))
  const stops = [startLocalAgent('alice'), startAcpAgents('alice')]
  await vi.advanceTimersByTimeAsync(MINUTE)
  expect([asked('claude_run'), asked('acp_run')]).toEqual([1, 2])
  /* one each as they start: what a reloaded page left behind */
  expect([asked('claude_stop'), asked('acp_stop')]).toEqual([1, 2])
  api.pollLocalAgent.mockResolvedValue({ job: null, enabled: true })
  api.pollAcpAgent.mockResolvedValue({ job: null, enabled: true })
  await vi.advanceTimersByTimeAsync(3 * SECOND)
  expect([asked('claude_stop'), asked('acp_stop')]).toEqual([2, 4])
  for (const stop of stops) stop()
})

it('falls back on the page’s own timer when the worker does not start', async () => {
  WorkerClock.broken = true
  const stop = startLocalAgent('alice')
  await vi.advanceTimersByTimeAsync(5 * MINUTE + SECOND)
  expect(WorkerClock.made).toHaveLength(1)
  expect(api.pollLocalAgent.mock.calls.length).toBeGreaterThanOrEqual(4)
  stop()
})
