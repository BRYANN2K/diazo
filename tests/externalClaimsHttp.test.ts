import { afterAll, beforeAll, expect, it } from 'vitest'
import { Client as McpClient } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { PGlite } from '@electric-sql/pglite'
import path from 'node:path'
import {
  playsDisconnected,
  playsNotDone,
  playsOneThing,
  playsSilence,
  playsStop,
  type AskRunRig,
} from './askRunScenario.ts'
import { Client, startServer, type Server } from './harness.ts'
import type { Run } from '../shared/runs.ts'

/**
 * A claim over the REAL server survives a restart (docs/runs.md, Outside
 * agents): an agent claims a queued card, the server restarts on the same
 * database, and the card is still the agent's, running, not failed as
 * interrupted; the agent then finishes it. /healthz names the runner.
 */

let server: Server
let owner: Client
let canvasId: string
let secret: string
const AGENT = 'Claude Code'
const ENV = { RESIDENT_TASK_LIMIT: '25' }

async function connect(): Promise<McpClient> {
  const agent = new McpClient({ name: 'external-claims-http', version: '1.0.0' })
  await agent.connect(
    new StreamableHTTPClientTransport(new URL('/mcp', server.base), {
      requestInit: { headers: { Authorization: `Bearer ${secret}` } },
    }),
  )
  return agent
}

async function call(agent: McpClient, name: string, args: Record<string, unknown>) {
  const result = (await agent.callTool({ name, arguments: { agent_name: AGENT, ...args } })) as {
    isError?: boolean
    content: { type: string; text?: string }[]
  }
  const texts = result.content.flatMap((block) => (block.type === 'text' && block.text ? [block.text] : []))
  return { isError: !!result.isError, texts }
}

async function runOf(runId: string): Promise<Run | undefined> {
  return ((await (await owner.get(`/api/canvases/${canvasId}/runs`)).json()) as Run[]).find((r) => r.id === runId)
}

beforeAll(async () => {
  server = await startServer(ENV)
  owner = await new Client(server).signUp('claims-owner@test.dev', 'Owner')
  canvasId = (await (await owner.post('/api/canvases', { name: 'Claims' })).json()).id
  secret = (await (await owner.post('/api/agent-keys', { name: 'Outside agent' })).json()).secret
}, 70_000)

afterAll(() => server?.stop())

/** The process dies and starts again on the same database, which `between` may change meanwhile. */
async function restart(between?: string) {
  const { port, dataDir } = server
  await server.crash()
  if (between) {
    const pg = new PGlite(path.join(dataDir, 'data', 'pg'))
    await pg.query(between)
    await pg.close()
  }
  server = await startServer({ ...ENV, PORT: String(port) }, dataDir)
}

const rig = (): AskRunRig => ({ owner, name: 'Owner', base: () => server.base, restart })

it('an ask on comments is one run, and a person stops it after the first comment', () => playsStop(rig()), 60_000)

it('one that the agent did not do leaves the ask, and one may ask for it again', () => playsNotDone(rig()), 120_000)

it('an agent has one thing in hand, and the end of its card says that an ask waits', () => playsOneThing(rig()), 60_000)

it('an ask outlives a restart, and waits again after ten minutes of silence', () => playsSilence(rig()), 120_000)

it(
  'an agent whose key is taken away has its comments no more, and Diazo gets one of them',
  () => playsDisconnected(rig()),
  120_000,
)

it('keeps a claimed card with its agent across a restart', async () => {
  const health = (await (await fetch(`${server.base}/healthz`)).json()) as { ok: boolean; runner: { mode: string } }
  expect(health).toMatchObject({ ok: true, runner: { mode: 'inline', held: 0 } })

  expect((await owner.post(`/api/canvases/${canvasId}/cards`, { title: 'Design a pricing page' })).status).toBe(200)
  let agent = await connect()
  const listed = JSON.parse((await call(agent, 'list_queued_cards', { canvas_id: canvasId })).texts[0]!) as {
    cards: { run_id: string; title: string }[]
  }
  const runId = listed.cards.find((c) => c.title === 'Design a pricing page')!.run_id
  expect((await call(agent, 'claim_card', { canvas_id: canvasId, run_id: runId })).isError).toBe(false)
  expect(await runOf(runId)).toMatchObject({ state: 'running', agent: AGENT })
  await agent.close()

  const { port, dataDir } = server
  server.stop({ keepData: true })
  await server.stopped
  server = await startServer({ ...ENV, PORT: String(port) }, dataDir)

  /* still the agent's: not failed as interrupted, not back in the queue */
  expect(await runOf(runId)).toMatchObject({ state: 'running', agent: AGENT, attempt: 1 })
  agent = await connect()
  const again = await call(agent, 'list_queued_cards', { canvas_id: canvasId })
  expect(again.texts.join('\n')).not.toContain(runId)
  const finished = await call(agent, 'finish_card', {
    canvas_id: canvasId,
    run_id: runId,
    outcome: 'done',
    summary: 'Done.',
  })
  expect(finished.isError).toBe(false)
  expect((await runOf(runId))?.state).toBe('done')
  await agent.close()
}, 120_000)
