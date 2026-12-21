import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import { Client, startServer, type Server } from './harness.ts'
import type { Run, RunPage } from '../shared/runs.ts'

/**
 * Runs over the REAL server (./harness.ts, docs/runs.md): an ask or a card
 * opens a run, the room hears it in `init` and live, GET /api/runs/:id reads
 * it with its events by seq, and Stop ends it `stopped`. Reading follows the
 * chat and the task list (anyone who can view the canvas), stopping follows a
 * card's Stop (editors). No model is configured, so every run stays queued
 * until it is stopped.
 */

let server: Server
let owner: Client
let commenter: Client
let stranger: Client
let canvasId: string
/** a canvas nobody shares: the stranger's 403s are measured here */
let privateId: string

beforeAll(async () => {
  server = await startServer({ RESIDENT_TASK_LIMIT: '25' })
  owner = await new Client(server).signUp('runs-owner@test.dev', 'Owner')
  commenter = await new Client(server).signUp('runs-commenter@test.dev', 'Commenter')
  stranger = await new Client(server).signUp('runs-stranger@test.dev', 'Stranger')
  canvasId = (await (await owner.post('/api/canvases', { name: 'Runs' })).json()).id
  await owner.patch(`/api/canvases/${canvasId}`, { linkAccess: 'comment' })
  privateId = (await (await owner.post('/api/canvases', { name: 'Private runs' })).json()).id
}, 70_000)

afterAll(() => server?.stop())

async function ask(text: string, on = canvasId): Promise<{ id: string }> {
  return (await (await owner.post(`/api/canvases/${on}/chat`, { text })).json()) as { id: string }
}

async function runOf(predicate: (run: Run) => boolean, on = canvasId): Promise<Run> {
  const list = (await (await owner.get(`/api/canvases/${on}/runs`)).json()) as Run[]
  const run = list.find(predicate)
  if (!run) throw new Error('no such run')
  return run
}

/** Open the room as `client` and collect what it says. */
async function room(client: Client) {
  const ws = new WebSocket(`ws://localhost:${server.port}/ws`, { headers: { Cookie: client.header() } })
  const messages: { type: string; runs?: Run[]; run?: Run; event?: { runId: string; seq: number; type: string } }[] = []
  ws.on('message', (data) => messages.push(JSON.parse(String(data))))
  await new Promise<void>((resolve) => ws.on('open', () => resolve()))
  ws.send(JSON.stringify({ type: 'join', canvasId, clientId: `runs-${Math.random()}`, name: 't', kind: 'user' }))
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

describe('a chat ask opens a run', () => {
  it('is listed queued and read with its first event', async () => {
    const message = await ask('Plan a pricing page')
    const run = await runOf((r) => r.chatMessageId === message.id)
    expect(run).toMatchObject({ kind: 'chat', state: 'queued', title: 'Plan a pricing page', owner: { name: 'Owner' } })
    const page = (await (await owner.get(`/api/runs/${run.id}`)).json()) as RunPage
    expect(page.run.id).toBe(run.id)
    expect(page.events).toEqual([
      { runId: run.id, seq: 1, at: expect.any(Number), type: 'state', payload: { from: null, to: 'queued' } },
    ])
    expect(page.nextAfter).toBeUndefined()
    /* paged by seq: nothing after the last one */
    expect(((await (await owner.get(`/api/runs/${run.id}?after=1`)).json()) as RunPage).events).toEqual([])
  })

  it('stops, once, for an editor; Retry queues it again as a new attempt', async () => {
    const message = await ask('Draft the onboarding')
    const run = await runOf((r) => r.chatMessageId === message.id)
    expect((await commenter.post(`/api/chat/${message.id}/stop`)).status).toBe(403)
    const stopped = await owner.post(`/api/chat/${message.id}/stop`)
    expect(stopped.status).toBe(200)
    expect(await stopped.json()).toMatchObject({ failureReason: 'Stopped by Owner.' })
    expect((await owner.post(`/api/chat/${message.id}/stop`)).status).toBe(409)
    const page = (await (await owner.get(`/api/runs/${run.id}`)).json()) as RunPage
    expect(page.run.state).toBe('stopped')
    expect(page.events.at(-1)).toMatchObject({
      seq: 2,
      type: 'state',
      payload: { from: 'queued', to: 'stopped', by: 'Owner' },
    })

    expect((await owner.post(`/api/chat/${message.id}/retry`)).status).toBe(200)
    expect((await runOf((r) => r.id === run.id)).attempt).toBe(2)
  })
})

describe('who may read and stop a run', () => {
  it('lets a viewer read and leaves Stop to editors', async () => {
    const message = await ask('Review the hero')
    const run = await runOf((r) => r.chatMessageId === message.id)
    expect((await commenter.get(`/api/runs/${run.id}`)).status).toBe(200)
    expect((await commenter.get(`/api/canvases/${canvasId}/runs`)).status).toBe(200)
    expect((await commenter.post(`/api/runs/${run.id}/stop`)).status).toBe(403)
    expect((await new Client(server).get(`/api/runs/${run.id}`)).status).toBe(401)
    expect((await owner.get('/api/runs/run_nope')).status).toBe(404)
  })

  it('keeps a stranger out of a canvas nobody shared', async () => {
    const message = await ask('Private brief', privateId)
    const run = await runOf((r) => r.chatMessageId === message.id, privateId)
    expect((await stranger.get(`/api/runs/${run.id}`)).status).toBe(403)
    expect((await stranger.get(`/api/canvases/${privateId}/runs`)).status).toBe(403)
    expect((await stranger.post(`/api/runs/${run.id}/stop`)).status).toBe(403)
    expect((await stranger.post(`/api/chat/${message.id}/stop`)).status).toBe(403)
  })
})

describe('the room', () => {
  it('carries the runs in init, then each new run and event live, in seq order', async () => {
    const before = await ask('Something already asked')
    const { ws, messages } = await room(owner)
    try {
      const init = messages.find((m) => m.type === 'init')!
      expect(init.runs?.some((r) => r.chatMessageId === before.id)).toBe(true)

      const card = (await (
        await owner.post(`/api/canvases/${canvasId}/cards`, { title: 'Tighten the footer' })
      ).json()) as {
        id: string
      }
      await waitFor(() => messages.some((m) => m.type === 'run' && m.run?.taskId === card.id))
      const run = messages.find((m) => m.type === 'run' && m.run?.taskId === card.id)!.run!
      expect(run).toMatchObject({ kind: 'task', state: 'queued' })

      /* Stop through the run itself */
      const stop = await owner.post(`/api/runs/${run.id}/stop`)
      expect(stop.status).toBe(200)
      expect(((await stop.json()) as Run).state).toBe('stopped')
      await waitFor(() =>
        messages.some((m) => m.type === 'run:event' && m.event?.runId === run.id && m.event.seq === 2),
      )
      const seqs = messages.flatMap((m) => (m.type === 'run:event' && m.event?.runId === run.id ? [m.event.seq] : []))
      expect(seqs).toEqual([1, 2])
      /* a stopped run is not stopped twice */
      expect((await owner.post(`/api/runs/${run.id}/stop`)).status).toBe(200)
      expect((await runOf((r) => r.id === run.id)).state).toBe('stopped')
    } finally {
      ws.close()
    }
  })
})
