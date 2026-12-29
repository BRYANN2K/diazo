import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client as McpClient } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { Client, startServer, type Server } from './harness.ts'
import { page, RunBoard } from './runRig.ts'
import type { AgentRun } from '../shared/outsideAgents.ts'
import type { Run, RunPage } from '../shared/runs.ts'
import type { Canvas } from '../shared/types.ts'

/**
 * Outside agents over the REAL server (docs/runs.md, Outside agents): an
 * agent key's MCP client claims a queued card and posts statuses, a person
 * presses Stop through POST /api/runs/:runId/stop, and the agent reads it in
 * its next tool result. No model is configured, so the resident never takes
 * the card first.
 */

let server: Server
let secret: string
let owner: Client
let agent: McpClient
let canvasId: string
const AGENT = 'Claude Code'

/** One session of an agent, on the owner's key. */
async function connect(): Promise<McpClient> {
  const client = new McpClient({ name: 'external-runs-http', version: '1.0.0' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL('/mcp', server.base), {
      requestInit: { headers: { Authorization: `Bearer ${secret}` } },
    }),
  )
  return client
}

beforeAll(async () => {
  server = await startServer({ RESIDENT_TASK_LIMIT: '25' })
  owner = await new Client(server).signUp('external-owner@test.dev', 'Owner')
  canvasId = (await (await owner.post('/api/canvases', { name: 'Outside agents' })).json()).id
  secret = (await (await owner.post('/api/agent-keys', { name: 'Outside agent' })).json()).secret
  agent = await connect()
}, 70_000)

afterAll(async () => {
  await agent?.close()
  server?.stop()
})

async function call(name: string, args: Record<string, unknown>, session = agent) {
  const result = (await session.callTool({ name, arguments: { agent_name: AGENT, ...args } })) as {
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

describe('comments a person asks an outside agent for', () => {
  const ask = async (board: RunBoard, agent: string, ids: string[]) =>
    expect((await owner.post(`/api/canvases/${board.canvasId}/asks`, { agent, commentIds: ids })).status).toBe(200)
  const told = ({ texts }: { texts: string[] }) => texts.filter((text) => text.startsWith('ASKED OF YOU'))

  it('are told once, whatever the tool, and once more after a restart', async () => {
    const board = await RunBoard.open(owner, 'Asked outside')
    const on = { canvas_id: board.canvasId }
    const home = await board.addFrame('Home')
    const clicked = { selector: 'h1', x: 5, y: 5, text: 'Bigger' }
    const first = (await (await owner.post(`/api/frames/${home.id}/comments`, clicked)).json()) as { id: string }
    const second = await board.comment('Darker')
    await ask(board, 'claude code', [first.id, second.id])

    /* no name, and another name, hear nothing */
    expect(told(await call('get_canvas', { ...on, agent_name: undefined }))).toEqual([])
    expect(told(await call('set_status', { ...on, agent_name: 'Codex', status: 'Looking' }))).toEqual([])
    /* two sessions of the same agent: the first one that calls, with a tool that only reads */
    const other = await connect()
    const [note] = told(await call('check_frame', { frame_id: home.id }))
    expect(note).toContain('“Owner” asks you to do 2 comments on “Home” and the canvas itself')
    expect(told(await call('check_frame', { frame_id: home.id }, other))).toEqual([])
    await other.close()

    server.stop({ keepData: true })
    await server.stopped
    server = await startServer({ RESIDENT_TASK_LIMIT: '25' }, server.dataDir)
    agent = await connect()
    const [again] = told(await call('set_status', { ...on, status: 'Back' }))
    expect(again).toBe(note)
    expect(told(await call('set_status', { ...on, status: 'Back' }))).toEqual([])

    /* the call it names takes them, and after that a restart says nothing */
    const args = JSON.parse(/get_review\((\{.*?\})\)/.exec(again!)![1]!) as Record<string, unknown>
    const taken = JSON.parse((await call('get_review', { ...args, include_images: false })).texts[0]!)
    expect(taken).toMatchObject({ review: { agent: 'claude code', author: 'Owner' } })
    expect(taken.marks.map((m: { status: string }) => m.status)).toEqual(['claimed', 'claimed'])
  }, 70_000)

  it('are left by every other agent, which hears who was asked', async () => {
    const board = await RunBoard.open(owner, 'Kept for one')
    const on = { canvas_id: board.canvasId, agent_name: 'Codex' }
    const [kept, free] = [await board.comment('Bigger'), await board.comment('Darker')]
    await ask(board, AGENT, [kept.id])
    const refusal = 'Error: “Claude Code” was asked for this comment. Leave it.'
    for (const [tool, more] of [
      ['resolve_comment', {}],
      ['reply_to_comment', { text: 'Mine' }],
    ] as const) {
      const answer = await call(tool, { ...on, comment_id: kept.id, ...more })
      expect([answer.isError, answer.texts[0]]).toEqual([true, refusal])
    }
    const all = await call('get_review', { ...on, claim_all: true, include_images: false })
    const read = JSON.parse(all.texts[0]!) as {
      marks: { commentId: string }[]
      withAnotherAgent: { commentId: string; asked?: string }[]
      reviews: { id: string; agent?: string; waiting?: number }[]
    }
    expect(read.marks.map((m) => m.commentId)).toEqual([free.id])
    expect(read.withAnotherAgent).toMatchObject([{ commentId: kept.id, asked: AGENT }])
    expect(read.reviews).toMatchObject([{ agent: AGENT, waiting: 1 }])
    const byId = await call('get_review', {
      ...on,
      review_id: read.reviews[0]!.id,
      claim: true,
      include_images: false,
    })
    expect(byId.texts.join('\n')).toContain('“Claude Code” was asked for it. Leave it.')
    expect(await board.commentNow(kept.id)).not.toHaveProperty('claimedBy')
    /* a person can always answer and solve */
    expect((await owner.post(`/api/comments/${kept.id}/replies`, { text: 'Thanks' })).status).toBe(200)
    expect((await owner.post(`/api/comments/${kept.id}/resolve`)).status).toBe(200)
  })
})

describe('the outside agents of a canvas, for the menu that asks one', () => {
  const agents = async (reader: Client, board: RunBoard) => {
    const res = await reader.get(`/api/canvases/${board.canvasId}/outside-agents`)
    if (!res.ok) return res.status
    return ((await res.json()) as { runs: AgentRun[] }).runs.map((run) => [run.agent, run.owner.name, run.frameIds])
  }

  it('are read from every run, also after a restart, and by editors alone', async () => {
    const board = await RunBoard.open(owner, 'Who was here')
    const on = { canvas_id: board.canvasId }
    const home = await board.addFrame('Home')
    const edit = { frame_id: home.id, old_str: '<h1>Home</h1>', new_str: '<h1>Tiers</h1>' }
    for (const name of ['Codex', 'Claude Code']) await call('set_status', { ...on, agent_name: name, status: 'Here' })
    expect((await call('edit_frame_html', edit)).isError).toBe(false)
    const all = [
      ['Claude Code', 'Owner', [home.id]],
      ['Codex', 'Owner', []],
    ]
    await expect.poll(() => agents(owner, board)).toEqual(all)

    server.stop({ keepData: true })
    await server.stopped
    server = await startServer({ RESIDENT_TASK_LIMIT: '25' }, server.dataDir)
    agent = await connect()
    expect(await agents(owner, board)).toEqual(all)

    const other = await new Client(server).signUp('external-reader@test.dev', 'Reader')
    for (const [linkAccess, seen] of [
      ['edit', all],
      ['comment', 403],
      ['view', 403],
    ] as const) {
      await owner.patch(`/api/canvases/${board.canvasId}`, { linkAccess })
      expect(await agents(other, board), linkAccess).toEqual(seen)
    }
    expect(await agents(new Client(server), board)).toBe(401)
  }, 70_000)

  it('cannot be asked for a comment somebody still writes, and the room hears when it is finished', async () => {
    const board = await RunBoard.open(owner, 'Being written')
    const { pages } = (await (await owner.get(`/api/canvases/${board.canvasId}`)).json()) as Canvas
    const room = await owner.room(board.canvasId)
    const lists = () => room.messages.flatMap((m) => (m.type === 'comments:unfinished' ? [m.ids] : []))
    const place = { pageId: pages![0]!.id, x: 1, y: 1 }
    const made = await owner.post(`/api/canvases/${board.canvasId}/comments`, {
      ...place,
      text: 'Big',
      done: false,
    })
    const { id } = (await made.json()) as { id: string }
    await expect.poll(lists).toEqual([[id]])
    /* somebody who comes now reads it at once */
    const later = await owner.room(board.canvasId)
    expect(later.messages.find((m) => m.type === 'init')).toMatchObject({ unfinishedComments: [id] })
    later.close()
    expect((await owner.patch(`/api/comments/${id}/mark`, { note: 'Bigger', done: true })).status).toBe(200)
    await expect.poll(lists).toEqual([[id], []])
    room.close()
  })
})
