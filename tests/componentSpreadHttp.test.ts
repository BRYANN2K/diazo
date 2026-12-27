import path from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { Client as McpClient } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, startServer, until, type Room, type Server } from './harness.ts'
import { RUN_ENV, RunBoard } from './runRig.ts'
import { StubModel, hang } from './stubModel.ts'
import { referenceTiming } from './timeBudget.ts'
import type { ActivityItem, Frame } from '../shared/types.ts'

/**
 * A component used in 100 frames changes, over the REAL server (DIA-76):
 * everybody else is answered meanwhile, what a person does to a frame that
 * still waits for its turn is kept, each frame is written once, and a server
 * asked to stop in the middle finishes first.
 */

const USING = 100
/** What the server may take to answer somebody else, on the reference machine. */
const ANSWER_MS = 500
/** How long a stopping server waits for its runs. */
const GRACE_MS = 1500
const ENV = { ...RUN_ENV, DOOP_RUNNER_GRACE_MS: String(GRACE_MS) }

/* 60 KB of design around the instances: a full screen, which the change takes milliseconds to go through */
const ROWS = Array.from(
  { length: 450 },
  (_, i) =>
    `<div class="row r${i % 12}"><h3>Interview ${i}</h3><p style="margin:0">Notes about the onboarding step, and what to try next.</p></div>`,
).join('\n')
const doc = (body: string) =>
  `<!doctype html><html><head><style>.btn{padding:8px;color:#fff;background:#111}.row{display:flex}</style></head><body>${body}</body></html>`

let server: Server
let owner: Client
let other: Client
let quietId: string
let stub: StubModel
let canvasId: string
let mainId: string
let componentId: string
let frameIds: string[]

const read = async <T>(client: Client, url: string) => (await (await client.get(url)).json()) as T
const framesOf = async (client: Client) =>
  new Map((await read<{ frames: Frame[] }>(client, `/api/canvases/${canvasId}`)).frames.map((f) => [f.id, f]))
const looks = (html: string) => [...html.matchAll(/<button[^>]*class="btn([^"]*)"/g)].map((m) => m[1]!.trim())

async function restart(change: (pg: PGlite) => Promise<void> = async () => {}) {
  server.stop({ keepData: true })
  await server.stopped
  const pg = new PGlite(path.join(server.dataDir, 'data', 'pg'))
  await change(pg)
  await pg.close()
  server = await startServer(ENV, server.dataDir)
}

/** Give the main a new class, the way the editor saves it. */
async function restyle(look: string) {
  const html = (await framesOf(owner)).get(mainId)!.html
  return owner.patch(`/api/frames/${mainId}`, { html: html.replace(/class="btn[^"]*"/, `class="btn ${look}"`) })
}

/** The frames the room has seen take this look, in the order they did. */
const reached = (room: Room, look: string) => [
  ...new Set(
    room.messages.flatMap((m) => {
      const frame = m.type === 'frame:updated' ? (m.frame as Frame) : undefined
      return frame && frame.id !== mainId && looks(frame.html).includes(look) ? [frame.id] : []
    }),
  ),
]

const spreadLines = (items: ActivityItem[]) => items.filter((item) => /^updated “Button” in/.test(item.message))
const heardLines = (room: Room) =>
  spreadLines(room.messages.flatMap((m) => (m.type === 'activity' ? [m.item as ActivityItem] : [])))

/** Another request every 50 ms until stopped: how long the slowest answer took. */
function askMeanwhile() {
  const took: number[] = []
  const asked: Promise<void>[] = []
  const timer = setInterval(() => {
    const at = performance.now()
    asked.push(
      other.get(`/api/canvases/${quietId}`).then(async (res) => {
        await res.text()
        if (res.status !== 200) throw new Error(`answered ${res.status}`)
        took.push(performance.now() - at)
      }),
    )
  }, 50)
  return async () => {
    clearInterval(timer)
    await Promise.all(asked)
    const slowest = Math.max(...took)
    /* a slower machine gets more time, by how much slower it is */
    const factor = referenceTiming(() => undefined).factors.sort((a, b) => a - b)[1] ?? 1
    console.log(
      `[spread] ${USING} frames: slowest of ${took.length} answers ${slowest.toFixed(0)} ms, machine x${factor.toFixed(1)}`,
    )
    expect(took.length).toBeGreaterThan(1)
    expect(slowest).toBeLessThan(ANSWER_MS * factor)
  }
}

beforeAll(async () => {
  stub = await StubModel.start()
  server = await startServer(ENV)
  owner = await new Client(server).signUp('wide@spread.test', 'Wide')
  other = await new Client(server).signUp('quiet@spread.test', 'Quiet')
  const canvas = async (client: Client, name: string) =>
    ((await (await client.post('/api/canvases', { name })).json()) as { id: string }).id
  quietId = await canvas(other, 'Quiet')
  canvasId = await canvas(owner, 'Wide')
  const frame = async (name: string, html: string) =>
    ((await (await owner.post(`/api/canvases/${canvasId}/frames`, { name, html })).json()) as Frame).id
  mainId = await frame('Main', doc('<button class="btn" data-doop-id="mainbt">Buy</button>'))
  const made = await owner.post(`/api/canvases/${canvasId}/components`, {
    name: 'Button',
    frameId: mainId,
    element: 'mainbt',
  })
  componentId = ((await made.json()) as { component: { id: string } }).component.id
  const uses = `<doop-use component="${componentId}"></doop-use>`.repeat(4)
  frameIds = []
  for (let i = 0; i < USING; i++) frameIds.push(await frame(`Screen ${i}`, doc(uses + ROWS)))
  /* from here on the database counts the writes each frame gets */
  await restart(async (pg) => {
    await pg.exec(`
      CREATE TABLE frame_writes (frame_id text, html text);
      CREATE FUNCTION count_frame_write() RETURNS trigger AS $$
        BEGIN INSERT INTO frame_writes VALUES (NEW.id, NEW.html); RETURN NEW; END $$ LANGUAGE plpgsql;
      CREATE TRIGGER count_frame_write AFTER INSERT OR UPDATE ON frames
        FOR EACH ROW EXECUTE FUNCTION count_frame_write();`)
  })
}, 120_000)

afterAll(async () => {
  server?.stop()
  await stub?.stop()
})

describe('a component used in 100 frames changes', () => {
  it('with one write of each frame in the database', async () => {
    const room = await owner.room(canvasId)
    expect((await restyle('first')).status).toBe(200)
    await until(() => heardLines(room).length > 0, 'the change to be told', 60_000)
    room.close()
    /* past the pause that a frame's write waits for */
    await new Promise((resolve) => setTimeout(resolve, 1500))
    let writes: { frame_id: string; n: number }[] = []
    await restart(async (pg) => {
      const counted = 'SELECT frame_id, count(*)::int n FROM frame_writes GROUP BY 1'
      writes = (await pg.query<(typeof writes)[number]>(counted)).rows
    })
    const counted = new Map(writes.map((row) => [row.frame_id, row.n]))
    expect([mainId, ...frameIds].filter((id) => counted.get(id) !== 1)).toEqual([])
  }, 120_000)

  it('while everybody else is answered, and what people do to the frames that wait is kept', async () => {
    const room = await owner.room(canvasId)
    const approved = frameIds[60]!
    const signOff = { status: 'ready_for_dev', expectedUpdatedAt: (await framesOf(owner)).get(approved)!.updatedAt }
    expect((await owner.put(`/api/frames/${approved}/approval`, signOff)).status).toBe(200)
    const before = await framesOf(owner)
    const stop = askMeanwhile()
    expect((await restyle('second')).status).toBe(200)

    /* two frames that have not had their turn: one gets an id and a text, one goes */
    await until(() => reached(room, 'second').length > 0, 'the first frame to follow')
    const waiting = frameIds.filter((id) => id !== approved && !reached(room, 'second').includes(id))
    const [written, deleted] = [waiting.at(-1)!, waiting.at(-2)!]
    const html = before
      .get(written)!
      .html.replace('<h3>Interview 7</h3>', '<h3 data-doop-id="strok7">Written meanwhile</h3>')
    const [wrote, removed] = await Promise.all([
      owner.patch(`/api/frames/${written}`, { html, expectedUpdatedAt: before.get(written)!.updatedAt }),
      owner.delete(`/api/frames/${deleted}`),
    ])
    frameIds = frameIds.filter((id) => id !== deleted)
    expect([wrote.status, removed.status]).toEqual([200, 200])

    /* a save from before a frame's turn is no conflict: only the component moved since */
    const [turned] = reached(room, 'second')
    const stale = before.get(turned!)!
    const late = { html: stale.html.replace('Interview 9<', 'Saved late<'), expectedUpdatedAt: stale.updatedAt }
    expect((await owner.patch(`/api/frames/${turned}`, late)).status).toBe(200)
    /* what a person really changed since still is one, and a sign-off names what was reviewed */
    expect((await owner.patch(`/api/frames/${turned}`, late)).status).toBe(409)
    const unseen = { status: 'ready_for_dev', expectedUpdatedAt: before.get(reached(room, 'second')[1]!)!.updatedAt }
    expect((await owner.put(`/api/frames/${reached(room, 'second')[1]}/approval`, unseen)).status).toBe(409)
    expect(reached(room, 'second').length, 'the change is still spreading').toBeLessThan(USING)

    await until(() => heardLines(room).length > 0, 'the change to be told', 60_000)
    await stop()

    const after = await framesOf(owner)
    expect(after.has(deleted)).toBe(false)
    expect(after.get(written)!.html).toContain('<h3 data-doop-id="strok7">Written meanwhile</h3>')
    for (const id of frameIds) expect(looks(after.get(id)!.html), id).toEqual(Array(4).fill('second'))

    expect(after.get(turned!)!.html).toContain('Saved late')

    /* told once, with the sign-off it took */
    expect(after.get(approved)!.approval?.status).toBe('needs_review')
    const lines = heardLines(room)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({
      actorName: 'Wide',
      /* the frame a person saved meanwhile took the design with their own write */
      message: `updated “Button” in ${USING - 2} frames; 1 approved frame now needs review`,
    })
    room.close()
  }, 120_000)

  it('by an agent, who is answered when every frame has it', async () => {
    const { secret } = (await (await owner.post('/api/agent-keys', { name: 'Spread' })).json()) as { secret: string }
    const agent = new McpClient({ name: 'spread', version: '1.0.0' })
    const requestInit = { headers: { Authorization: `Bearer ${secret}` } }
    await agent.connect(new StreamableHTTPClientTransport(new URL('/mcp', server.base), { requestInit }))
    const stop = askMeanwhile()
    const answer = (await agent.callTool({
      name: 'update_component',
      arguments: { agent_name: 'Tess', canvas_id: canvasId, component: 'Button', find: 'second', replace: 'agent' },
    })) as { content: { text: string }[] }
    const after = await framesOf(owner)
    await stop()
    await agent.close()
    for (const id of frameIds) expect(looks(after.get(id)!.html), id).toEqual(Array(4).fill('agent'))
    const told = answer.content.map((part) => part.text).find((text) => text.includes('"impact"'))!
    expect(
      JSON.parse(told)
        .impact.frames.map((frame: { id: string }) => frame.id)
        .sort(),
    ).toEqual([...frameIds].sort())
  }, 120_000)

  it('again before the end: every frame ends with the last design', async () => {
    const room = await owner.room(canvasId)
    expect((await restyle('third')).status).toBe(200)
    await until(() => reached(room, 'third').length > 0, 'the first frame to follow')
    expect(reached(room, 'third').length).toBeLessThan(frameIds.length)
    expect((await restyle('fourth')).status).toBe(200)
    await until(() => heardLines(room).length === 2, 'both changes to be told', 60_000)
    const after = await framesOf(owner)
    for (const id of frameIds) expect(looks(after.get(id)!.html), id).toEqual(Array(4).fill('fourth'))
    room.close()
  }, 120_000)

  it('finishes before the server stops', async () => {
    const room = await owner.room(canvasId)
    expect((await restyle('last')).status).toBe(200)
    await until(() => reached(room, 'last').length > 0, 'the first frame to follow')
    expect(reached(room, 'last').length, 'stopped in the middle').toBeLessThan(frameIds.length)
    room.close()
    let stored: { id: string; html: string }[] = []
    await restart(async (pg) => {
      stored = (await pg.query<(typeof stored)[number]>('SELECT id, html FROM frames WHERE canvas_id = $1', [canvasId]))
        .rows
    })
    const html = new Map(stored.map((row) => [row.id, row.html]))
    for (const id of frameIds) expect(looks(html.get(id)!), id).toEqual(Array(4).fill('last'))
  }, 120_000)

  it('finishes when the time given to the runs is over', async () => {
    await stub.connect(owner)
    stub.says(hang)
    const board = await RunBoard.open(owner, 'Busy')
    await board.runOf(await board.ask('Think for ever'), 'running')
    const at = performance.now()
    server.stop({ keepData: true })
    /* a change in the last moments of the wait, while the server still answers */
    await new Promise((resolve) => setTimeout(resolve, GRACE_MS - 400))
    expect((await restyle('parting')).status).toBe(200)
    await server.stopped
    expect(performance.now() - at, 'waited for the run').toBeGreaterThanOrEqual(GRACE_MS)
    server = await startServer(ENV, server.dataDir)
    const after = await framesOf(owner)
    for (const id of frameIds) expect(looks(after.get(id)!.html), id).toEqual(Array(4).fill('parting'))
  }, 120_000)
})
