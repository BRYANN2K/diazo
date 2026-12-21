import path from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { Client as McpClient } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import { Client, startServer, type Server } from './harness.ts'
import type { AgentTask } from '../shared/types.ts'
import type { RunListPage } from '../shared/runList.ts'
import type { Run, RunPage } from '../shared/runs.ts'

/**
 * The runs list and who takes a card over the REAL server (docs/runs.md):
 * what a run cost reaches editors and never a viewer, over REST and in the
 * room; the array the current client reads is unchanged; a card left for an
 * outside agent spends no resident task, survives a restart untouched by the
 * resident and is refused to an agent it does not name; and a canvas with
 * 1,000 runs is timed.
 */

const ENV = { RESIDENT_TASK_LIMIT: '3' }
const T0 = 1_797_800_000_000

let server: Server
let owner: Client
let viewer: Client
let canvasId: string
let bigId: string
let secret: string

beforeAll(async () => {
  server = await startServer(ENV)
  owner = await new Client(server).signUp('list-owner@test.dev', 'Owner')
  viewer = await new Client(server).signUp('list-viewer@test.dev', 'Viewer')
  const create = async (name: string) => {
    const { id } = (await (await owner.post('/api/canvases', { name })).json()) as { id: string }
    await owner.patch(`/api/canvases/${id}`, { linkAccess: 'view' })
    return id
  }
  canvasId = await create('Priced')
  bigId = await create('Busy')
  secret = (await (await owner.post('/api/agent-keys', { name: 'Outside agents' })).json()).secret
  /* priced runs come from a provider: written as one would leave them */
  await restart(async (pg) => {
    await pg.query(
      `INSERT INTO runs (id, canvas_id, kind, agent, owner_name, state, title, cost_usd, created_at, ended_at)
       VALUES ('run_paid', $1, 'task', 'Diazo', 'Owner', 'done', 'Paid', 0.38, ${T0}, ${T0 + 1}),
              ('run_open', $1, 'chat', 'Diazo', 'Owner', 'needs_input', 'Asking', 0.03, ${T0 + 5}, NULL)`,
      [canvasId],
    )
    await pg.query(`INSERT INTO run_events (run_id, seq, at, type, payload) VALUES ('run_paid', 1, 1, 'usage', $1)`, [
      { tokensIn: 10, tokensOut: 5, costUsd: 0.38 },
    ])
    /* a card an outside agent paid for once and left: still in line */
    await pg.query(
      `INSERT INTO tasks (id, canvas_id, agent_name, color, status, started_at, queued_by, stage, route)
       VALUES ('t_paid', $1, '', '#000', 'Watched', ${T0 + 9}, 'Owner', 0, 'outside')`,
      [canvasId],
    )
    await pg.query(
      `INSERT INTO runs (id, canvas_id, kind, agent, owner_name, state, title, cost_usd, created_at, task_id, route)
       VALUES ('run_card', $1, 'task', 'Diazo', 'Owner', 'queued', 'Watched', 0.07, ${T0 + 9}, 't_paid', 'outside')`,
      [canvasId],
    )
    await pg.query(
      `INSERT INTO runs (id, canvas_id, kind, agent, owner_name, state, title, cost_usd, created_at)
       SELECT 'big_' || i, $1, 'task', 'Diazo', 'Owner', (ARRAY['done', 'failed', 'stopped'])[1 + i % 3],
              repeat('A request in some words. ', 20), 0.01, ${T0} + i FROM generate_series(1, 1000) i`,
      [bigId],
    )
  })
}, 120_000)

afterAll(() => server?.stop())

/** Restart on the same database, changing it in between. */
async function restart(change: (pg: PGlite) => Promise<void> = async () => {}) {
  const { port, dataDir } = server
  server.stop({ keepData: true })
  await server.stopped
  const pg = new PGlite(path.join(dataDir, 'data', 'pg'))
  await change(pg)
  await pg.close()
  server = await startServer({ ...ENV, PORT: String(port) }, dataDir)
}

const read = async <T>(client: Client, url: string) => (await (await client.get(url)).json()) as T
const runList = (client: Client, query = '', on = canvasId) =>
  read<RunListPage>(client, `/api/canvases/${on}/run-list${query}`)

interface Heard {
  type: string
  runs?: Run[]
  run?: Run
}

async function room(client: Client) {
  const ws = new WebSocket(`ws://localhost:${server.port}/ws`, { headers: { Cookie: client.header() } })
  const messages: Heard[] = []
  ws.on('message', (data) => messages.push(JSON.parse(String(data)) as Heard))
  await new Promise<void>((resolve) => ws.on('open', () => resolve()))
  ws.send(JSON.stringify({ type: 'join', canvasId, clientId: `list-${Math.random()}`, name: 't', kind: 'user' }))
  await waitFor(() => messages.some((m) => m.type === 'init'))
  return { ws, messages }
}

async function waitFor(check: () => boolean, ms = 8000) {
  const until = Date.now() + ms
  while (!check()) {
    if (Date.now() > until) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

describe('what a run cost', () => {
  it('is on every REST read for an editor and on none for a viewer', async () => {
    const urls = [
      `/api/canvases/${canvasId}/runs`,
      `/api/canvases/${canvasId}/run-list?since=0`,
      '/api/runs/run_paid',
      '/api/runs/run_paid/frames',
    ]
    for (const url of urls) {
      expect(JSON.stringify(await read(owner, url)), url).toContain('"costUsd":0.38')
      const seen = JSON.stringify(await read(viewer, url))
      expect(seen, url).toContain('run_paid')
      expect(seen, url).not.toContain('costUsd')
    }
    expect((await read<RunPage>(owner, '/api/runs/run_paid')).events[0]?.payload).toHaveProperty('costUsd', 0.38)
    expect((await runList(owner, '?since=0')).totals).toEqual({ runs: 3, costUsd: expect.closeTo(0.48, 10) })
    expect((await runList(viewer, '?since=0')).totals).toEqual({ runs: 3 })
  })

  it('reaches the editor in the room, on joining and live, and never the viewer', async () => {
    const editing = await room(owner)
    const viewing = await room(viewer)
    const asking = (runs?: Run[]) => runs?.find((run) => run.id === 'run_open')
    expect(asking(editing.messages.find((m) => m.type === 'init')?.runs)?.costUsd).toBe(0.03)
    const seen = asking(viewing.messages.find((m) => m.type === 'init')?.runs)
    expect(seen).toMatchObject({ state: 'needs_input' })
    expect(seen).not.toHaveProperty('costUsd')

    /* a live change of a priced run */
    expect((await owner.post('/api/runs/run_card/stop')).status).toBe(200)
    const stopped = (messages: Heard[]) =>
      messages.find((m) => m.type === 'run' && m.run?.id === 'run_card' && m.run.state === 'stopped')?.run
    await waitFor(() => !!stopped(editing.messages) && !!stopped(viewing.messages))
    expect(stopped(editing.messages)?.costUsd).toBe(0.07)
    expect(stopped(viewing.messages)).toMatchObject({ title: 'Watched', route: { to: 'outside' } })
    expect(JSON.stringify(viewing.messages)).not.toContain('costUsd')
    editing.ws.close()
    viewing.ws.close()
  })
})

describe('the list', () => {
  it('answers a 400 for a filter it does not have, and a 403 to a stranger', async () => {
    expect((await owner.get(`/api/canvases/${canvasId}/run-list?filter=mine`)).status).toBe(400)
    expect((await owner.get(`/api/canvases/${canvasId}/run-list?cursor=zz`)).status).toBe(400)
    const hidden = (await (await owner.post('/api/canvases', { name: 'Private' })).json()) as { id: string }
    expect((await viewer.get(`/api/canvases/${hidden.id}/run-list`)).status).toBe(403)
  })

  it('times a canvas with 1,000 runs, and pages through all of them', async () => {
    const took: number[] = []
    const seen = new Set<string>()
    let cursor = ''
    let page: RunListPage
    do {
      const at = performance.now()
      page = await runList(owner, `?since=${T0}&limit=50${cursor}`, bigId)
      took.push(performance.now() - at)
      for (const run of page.runs) seen.add(run.id)
      cursor = page.nextCursor ? `&cursor=${page.nextCursor}` : ''
    } while (cursor)
    expect(seen.size).toBe(1000)
    expect(page.counts).toEqual({ needs_me: 0, working: 0, settled: 1000 })
    expect(page.totals).toEqual({ runs: 1000, costUsd: expect.closeTo(10, 6) })
    took.sort((a, b) => a - b)
    console.log(`[run-list] HTTP, 1,000 runs: median ${took[10]!.toFixed(1)} ms, slowest ${took.at(-1)!.toFixed(1)} ms`)
    /* the array the current client reads: newest 50, as before */
    const plain = await read<Run[]>(owner, `/api/canvases/${bigId}/runs`)
    expect(plain.map((run) => run.id)).toEqual(Array.from({ length: 50 }, (_, i) => `big_${1000 - i}`))
  })
})

describe('a card left for an outside agent', () => {
  async function as(name: string) {
    const agent = new McpClient({ name: 'card-route-http', version: '1.0.0' })
    await agent.connect(
      new StreamableHTTPClientTransport(new URL('/mcp', server.base), {
        requestInit: { headers: { Authorization: `Bearer ${secret}` } },
      }),
    )
    const call = async (tool: string, args: Record<string, unknown>) => {
      const result = (await agent.callTool({ name: tool, arguments: { agent_name: name, ...args } })) as {
        isError?: boolean
        content: { type: string; text?: string }[]
      }
      return { isError: !!result.isError, text: result.content[0]?.text ?? '' }
    }
    return { call, close: () => agent.close() }
  }
  const used = async () => (await read<{ used: number }>(owner, '/api/agent-allowance')).used
  const add = async (body: Record<string, unknown>) => owner.post(`/api/canvases/${canvasId}/cards`, body)
  const patch = (client: Client, cardId: string, body: Record<string, unknown>) =>
    client.patch(`/api/canvases/${canvasId}/cards/${cardId}/route`, body)

  it('spends no task until it is given back to anyone, and gives one back when it leaves', async () => {
    const before = await used()
    const card = (await (await add({ title: 'For outside', route: { to: 'outside' } })).json()) as AgentTask
    expect(card.route).toEqual({ to: 'outside' })
    expect(await used()).toBe(before)
    expect((await patch(viewer, card.id, { to: 'any' })).status).toBe(403)
    expect((await patch(owner, card.id, { to: 'diazo' })).status).toBe(400)
    expect((await add({ title: 'Typo', route: 'outside' })).status).toBe(400)
    expect((await patch(owner, card.id, { to: 'outside', agent: 'Codex' })).status).toBe(200)
    expect(await used()).toBe(before)

    expect((await patch(owner, card.id, { to: 'any' })).status).toBe(200)
    expect(await used()).toBe(before + 1)
    expect((await patch(owner, card.id, { to: 'outside' })).status).toBe(200)
    expect(await used()).toBe(before)
    /* stopped and retried, it goes back to waiting for an outside agent */
    expect((await owner.post(`/api/canvases/${canvasId}/cards/${card.id}/stop`)).status).toBe(200)
    expect((await owner.post(`/api/canvases/${canvasId}/cards/${card.id}/retry`)).status).toBe(200)
    expect(await used()).toBe(before)
    expect((await patch(owner, 'missing', { to: 'any' })).status).toBe(404)
  })

  it('waits through a restart, first in line for the agent it names and refused to the others', async () => {
    const card = (await (
      await add({ title: 'For Codex', route: { to: 'outside', agent: 'Codex' } })
    ).json()) as AgentTask
    await restart()
    /* a visit starts the waiting cards the resident may take */
    const visit = await room(owner)
    const listed = (await runList(owner, '?filter=working')).runs.find((run) => run.taskId === card.id)!
    expect(listed).toMatchObject({ state: 'queued', attempt: 1, route: { to: 'outside', agent: 'Codex' } })
    expect(listed.queuePosition).toBeGreaterThan(0)

    const cursor = await as('Cursor')
    const codex = await as('Codex')
    const cards = JSON.parse((await codex.call('list_queued_cards', { canvas_id: canvasId })).text) as {
      cards: { run_id: string; title: string; left_for: string | null }[]
    }
    expect(cards.cards[0]).toMatchObject({ left_for: 'Codex' })
    const refused = await cursor.call('claim_card', { canvas_id: canvasId, run_id: listed.id })
    expect(refused).toMatchObject({ isError: true, text: expect.stringContaining('left for Codex') })
    expect((await codex.call('claim_card', { canvas_id: canvasId, run_id: listed.id })).isError).toBe(false)
    /* taken: its route no longer changes */
    expect((await patch(owner, card.id, { to: 'any' })).status).toBe(409)
    await cursor.close()
    await codex.close()
    visit.ws.close()
  }, 60_000)
})
