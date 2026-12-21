import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client as McpClient } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { Client, startServer, type Server } from './harness.ts'
import { page, RunBoard } from './runRig.ts'
import type { Run, RunPage } from '../shared/runs.ts'

/**
 * Outside agents over the REAL server (docs/runs.md, Outside agents): an
 * agent key's MCP client claims a queued card and posts statuses, a person
 * presses Stop through POST /api/runs/:runId/stop, and the agent reads it in
 * its next tool result. No model is configured, so the resident never takes
 * the card first.
 */

let server: Server
let owner: Client
let agent: McpClient
let canvasId: string
const AGENT = 'Claude Code'

beforeAll(async () => {
  server = await startServer({ RESIDENT_TASK_LIMIT: '25' })
  owner = await new Client(server).signUp('external-owner@test.dev', 'Owner')
  canvasId = (await (await owner.post('/api/canvases', { name: 'Outside agents' })).json()).id
  const { secret } = await (await owner.post('/api/agent-keys', { name: 'Outside agent' })).json()
  agent = new McpClient({ name: 'external-runs-http', version: '1.0.0' })
  await agent.connect(
    new StreamableHTTPClientTransport(new URL('/mcp', server.base), {
      requestInit: { headers: { Authorization: `Bearer ${secret}` } },
    }),
  )
}, 70_000)

afterAll(async () => {
  await agent?.close()
  server?.stop()
})

async function call(name: string, args: Record<string, unknown>) {
  const result = (await agent.callTool({ name, arguments: { agent_name: AGENT, ...args } })) as {
    isError?: boolean
    content: { type: string; text?: string }[]
  }
  const texts = result.content.flatMap((block) => (block.type === 'text' && block.text ? [block.text] : []))
  return { isError: !!result.isError, texts }
}

async function runs(): Promise<Run[]> {
  return (await (await owner.get(`/api/canvases/${canvasId}/runs`)).json()) as Run[]
}

describe('a claimed card over the real server', () => {
  it('runs under the agent, stops through the route, and the agent hears it', async () => {
    expect((await owner.post(`/api/canvases/${canvasId}/cards`, { title: 'Design a pricing page' })).status).toBe(200)
    const listed = JSON.parse((await call('list_queued_cards', { canvas_id: canvasId })).texts[0]!) as {
      cards: { run_id: string; title: string }[]
    }
    const card = listed.cards.find((c) => c.title === 'Design a pricing page')!
    expect((await call('claim_card', { canvas_id: canvasId, run_id: card.run_id })).isError).toBe(false)
    expect((await runs()).find((r) => r.id === card.run_id)).toMatchObject({ state: 'running', agent: AGENT })

    const stopped = await owner.post(`/api/runs/${card.run_id}/stop`)
    expect(stopped.status).toBe(200)
    expect(await stopped.json()).toMatchObject({ state: 'stopped' })

    const next = await call('get_canvas', { canvas_id: canvasId })
    expect(next.texts.some((t) => t.startsWith(`RUN STOPPED: run ${card.run_id}`) && t.includes('by Owner'))).toBe(true)
    const finish = await call('finish_card', {
      canvas_id: canvasId,
      run_id: card.run_id,
      outcome: 'done',
      summary: 'Done.',
    })
    expect(finish.isError).toBe(true)
    expect(finish.texts[0]).toContain('was stopped')
  })
})

describe('a claimed card that changed frames', () => {
  it('goes through the same review, and a revert puts its frames back', async () => {
    const board = await RunBoard.open(owner, 'Outside review')
    const on = { canvas_id: board.canvasId }
    const home = await board.addFrame('Home')
    const untouched = await board.addFrame('About')
    const run = await board.runOf(await board.queueCard('Redo the home'), 'queued')
    expect((await call('claim_card', { ...on, run_id: run.id })).isError).toBe(false)
    const edit = { frame_id: home.id, old_str: '<h1>Home</h1>', new_str: '<h1>Tiers</h1>' }
    expect((await call('edit_frame_html', edit)).isError).toBe(false)
    expect((await call('create_frame', { ...on, name: 'Pricing', html: page('Pricing') })).isError).toBe(false)

    const finished = await call('finish_card', { ...on, run_id: run.id, outcome: 'done', summary: 'Two frames.' })
    expect(JSON.parse(finished.texts[0]!)).toMatchObject({ state: 'needs_review', card: 'done' })
    /* what it does next is no longer the card's */
    await call('edit_frame_html', { frame_id: untouched.id, old_str: '<h1>About</h1>', new_str: '<h1>Us</h1>' })

    const { frames } = await board.review(run.id)
    expect(frames.map((f) => [f.name, f.change, f.decision, f.editedSince])).toEqual([
      ['Home', 'changed', 'pending', false],
      ['Pricing', 'created', 'pending', false],
    ])
    expect((await board.decide(run.id, 'revert')).status).toBe(200)
    expect((await board.run(run.id)).run).toMatchObject({ state: 'done', outcome: 'reverted' })
    const left = await board.frames()
    expect(left.map((f) => f.name).sort()).toEqual(['About', 'Home'])
    expect(left.find((f) => f.id === home.id)?.html).toBe(home.html)
    expect(left.find((f) => f.id === untouched.id)?.html).toContain('Us')
  })
})

describe('an external run over the real server', () => {
  it('opens on set_status, is read with its steps, and stops through the route', async () => {
    await call('set_status', { canvas_id: canvasId, status: 'Designing the FAQ' })
    const run = (await runs()).find((r) => r.kind === 'external')!
    expect(run).toMatchObject({ state: 'running', agent: AGENT, title: 'Designing the FAQ', owner: { name: 'Owner' } })
    const page = (await (await owner.get(`/api/runs/${run.id}`)).json()) as RunPage
    expect(page.events.map((e) => e.type)).toEqual(['state', 'state', 'step_start'])

    expect((await owner.post(`/api/runs/${run.id}/stop`)).status).toBe(200)
    expect((await owner.post(`/api/runs/${run.id}/stop`)).status).toBe(409)
    expect((await runs()).find((r) => r.id === run.id)?.state).toBe('stopped')
    const next = await call('set_status', { canvas_id: canvasId, status: '' })
    expect(next.texts.some((t) => t.startsWith(`RUN STOPPED: run ${run.id}`))).toBe(true)
  })
})
