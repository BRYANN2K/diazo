import path from 'node:path'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { createHash } from 'node:crypto'
import express from 'express'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import type { CallAnswer } from '../server/agentLoop.ts'
import type { SettleRequest } from '../server/jobContract.ts'
import { statesOf } from './runRig.ts'

/**
 * The web process's side of a worker's run (server/jobHost.ts), on a session
 * the test holds in its hand: one whose tool call takes as long as the test
 * wants, and one that breaks in the middle of settling its run.
 */

const shared = vi.hoisted(() => ({ pg: undefined as PGlite | undefined }))

vi.mock('../server/db/index.ts', async () => {
  const { PGlite } = await import('@electric-sql/pglite')
  const { drizzle } = await import('drizzle-orm/pglite')
  const schema = await import('../server/db/schema.ts')
  shared.pg ??= new PGlite()
  return { db: drizzle(shared.pg, { schema }), pglite: shared.pg }
})

/** What the session does, and what was asked of it. */
const session = vi.hoisted(() => ({
  said: [] as string[],
  runId: '',
  canvasId: '',
  call: async (): Promise<unknown> => ({}),
  settle: async (_request: unknown): Promise<void> => {},
}))

vi.mock('../server/resident.ts', async () => {
  const runs = await import('../server/runs.ts')
  return {
    LATER_MS: 30_000,
    onFeedback: () => {},
    isRepeatable: () => false,
    toolsNamed: () => [],
    reviveSession: () => undefined,
    claimRun: async (runId: string) => {
      runs.moveRun(runId, 'running')
      return { status: 'claimed', claim: {}, model: {} }
    },
    openSession: () => ({
      id: 'execution-1',
      kind: 'design',
      canvasId: session.canvasId,
      runIds: [session.runId],
      over: () => false,
      attach: async () => {},
      prepare: async () => ({
        kind: 'design',
        canvasId: session.canvasId,
        system: [],
        tools: [{ name: 'draw', input_schema: { type: 'object' } }],
        prompt: 'Draw.',
        maxTurns: 3,
        maxTokens: 100,
      }),
      call: () => session.call(),
      settle: (request: unknown) => session.settle(request),
      save: () => ({}),
      close: (outcome?: string) => void session.said.push(`closed ${outcome ?? 'by itself'}`),
    }),
  }
})

const { drizzle } = await import('drizzle-orm/pglite')
const { migrate } = await import('drizzle-orm/pglite/migrator')
const runs = await import('../server/runs.ts')
const { store } = await import('../server/store.ts')
const { agentJobsRouter, followJobs } = await import('../server/jobHost.ts')

const TOKEN = 'the-token-of-the-worker'
let server: http.Server
let unfollow: () => void

beforeAll(async () => {
  await migrate(drizzle(shared.pg!), { migrationsFolder: path.resolve('server/db/migrations') })
  server = http.createServer(express().use(express.json(), agentJobsRouter()))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  runs.wireRuns(() => {})
  unfollow = followJobs()
}, 60_000)

afterAll(async () => {
  unfollow()
  await new Promise<void>((resolve) => server.close(() => resolve()))
})

async function post(verb: string, body: unknown = {}): Promise<number> {
  const { port } = server.address() as AddressInfo
  const res = await fetch(`http://127.0.0.1:${port}/${session.runId}-job/${verb}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${TOKEN}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify(body),
  })
  await res.text()
  return res.status
}

const draw = () =>
  post('mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'draw', _meta: { 'doop/call': '1' } } })

const row = async () =>
  (
    await shared.pg!.query<{ ended_at: number | null }>('select ended_at from agent_jobs where id = $1', [
      `${session.runId}-job`,
    ])
  ).rows[0]

/** A run a worker holds the lease of, opened. */
beforeEach(async () => {
  session.canvasId = store.createCanvas('Jobs', 'ann').id
  session.runId = runs.openRun({
    canvasId: session.canvasId,
    kind: 'task',
    agent: 'Diazo',
    owner: { name: 'Ann' },
    title: 'Draw',
  }).id
  session.said = []
  await runs.flushRuns()
  await shared.pg!.query(`update runs set lease_owner = 'runner:a', lease_until = $1 where id = $2`, [
    Date.now() + 60_000,
    session.runId,
  ])
  const hash = createHash('sha256').update(TOKEN).digest('hex')
  await shared.pg!.query(
    `insert into agent_jobs (id, run_id, owner, token_hash, created_at) values ($1, $2, 'runner:a', $3, $4)`,
    [`${session.runId}-job`, session.runId, hash, Date.now()],
  )
  expect(await post('open')).toBe(200)
})

it('lets the call under way end before it closes the session of a stopped run', async () => {
  let end!: () => void
  const drawn = new Promise<void>((resolve) => (end = resolve))
  session.call = async (): Promise<CallAnswer> => {
    session.said.push('call')
    await drawn
    session.said.push('its frame is written')
    return { result: { type: 'tool_result', tool_use_id: '1', content: 'ok' } }
  }
  const call = draw()
  await vi.waitFor(() => expect(session.said).toEqual(['call']))
  runs.moveRun(session.runId, 'stopped', { by: 'Bob' })
  /* its worker hears at once that it is over */
  expect(await post('settle', { end: 'finished', turns: 1, summary: '' })).toBe(410)
  expect(session.said).toEqual(['call'])
  end()
  await call
  await vi.waitFor(() => expect(session.said).toEqual(['call', 'its frame is written', 'closed stopped']))
  await vi.waitFor(async () => expect((await row())?.ended_at).toBeTruthy())
})

it('settles a run once, also when that broke after it told a part', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const asked: SettleRequest[] = []
  session.settle = async (request) => {
    asked.push(request as SettleRequest)
    runs.emit(session.runId, { type: 'text', payload: { delta: 'Ready.' } })
    throw new Error('broken half-way')
  }
  const outcome = { end: 'finished', turns: 1, summary: 'Ready.' }
  expect(await post('settle', outcome)).toBe(200)
  expect(await post('settle', outcome)).toBe(410)
  expect(asked).toHaveLength(1)
  const { run, events } = (await runs.readRun(session.runId))!
  expect(run.state).toBe('failed')
  expect(events.filter((event) => event.type === 'text')).toHaveLength(1)
  expect(statesOf(events)).toEqual(['queued', 'running', 'failed'])
  expect(session.said).toEqual(['closed by itself'])
  error.mockRestore()
})
