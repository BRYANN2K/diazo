import { Client as McpClient } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { isSketch, sketchOf } from '../shared/sketch.ts'
import type { ElementComment } from '../shared/types.ts'
import { Client, startServer, type Server } from './harness.ts'
import { openPost, type Post } from './post.ts'

/* A sketch whose author draws on, over the real server: each stroke is saved once and in its
   place, whoever its words name hears of it once, and no stroke passes a limit that the first
   one has. */

let server: Server
let post: Post
let ada: Client
let bob: Client
let canvasId: string
let pageId: string
let frameId: string

type Path = Array<[number, number]>
const BOX: Path = [
  [100, 100],
  [400, 100],
  [400, 300],
  [100, 300],
  [100, 102],
]
const line = (y: number): Path => [
  [150, y],
  [300, y],
]
const pens = (paths: Path[]) =>
  paths.map((path) => ({ kind: 'pen', points: path.map(([x, y]) => ({ x, y })), ground: 'light' }))
const FRAME = { x: 0, y: 0, width: 800, height: 600 }
const parts = (count: number) => (count ? [{ kind: 'line', count }] : [])

const json = async (res: Promise<Response>) => {
  const answered = await res
  return { status: answered.status, body: (await answered.json()) as Record<string, unknown> }
}
const inkOf = (paths: Path[], more: object = {}) => ({
  strokesIn: 'frame',
  strokes: pens(paths),
  frame: { ...FRAME, updatedAt: Date.now() },
  sketch: { parts: parts(paths.length - 1), below: 'edge' },
  ...more,
})
const patch = (by: Client, id: string, body: object) => json(by.patch(`/api/comments/${id}/mark`, body))
const drawOn = (id: string, paths: Path[], more?: object) => patch(ada, id, { ink: inkOf(paths, more), done: false })
async function sketch(more: object = {}): Promise<ElementComment> {
  const body = { pageId, frameId, strokes: pens([BOX]), sketch: { parts: [] }, done: false, ...more }
  const made = await json(ada.post(`/api/canvases/${canvasId}/marks`, body))
  expect(made.status).toBe(200)
  return made.body as unknown as ElementComment
}
async function saved(id: string): Promise<ElementComment> {
  const room = await ada.room(canvasId)
  room.close()
  return (room.messages.find((m) => m.type === 'init')!.comments as ElementComment[]).find((c) => c.id === id)!
}
const tops = async (id: string) => (await saved(id)).ink!.local!.map((points) => points[0]!.y)

async function restart(env: Record<string, string> = {}) {
  const { dataDir, port } = server
  server.stop({ keepData: true })
  await server.stopped
  const same = { ...post.env, PORT: String(port), REQUIRE_EMAIL_VERIFICATION: 'false' }
  server = await startServer({ ...same, ...env }, dataDir)
}

beforeAll(async () => {
  post = await openPost()
  server = await startServer({ ...post.env, REQUIRE_EMAIL_VERIFICATION: 'false', ANTHROPIC_API_KEY: '' })
  ada = await new Client(server).signUp('ada@sketch.test', 'Ada')
  bob = await new Client(server).signUp('bob@sketch.test', 'Bob')
  const canvas = (await json(ada.post('/api/canvases', { name: 'Sketches' }))).body
  canvasId = String(canvas.id)
  pageId = (canvas.pages as Array<{ id: string }>)[0]!.id
  const frame = { name: 'Pricing', html: '<p>Hello</p>', ...FRAME }
  frameId = String((await json(ada.post(`/api/canvases/${canvasId}/frames`, frame))).body.id)
  await ada.post(`/api/canvases/${canvasId}/members`, { email: 'bob@sketch.test' })
}, 70_000)

afterAll(async () => {
  server?.stop()
  await post?.close()
})

describe('strokes that are refused', () => {
  it('are those of somebody else, of a drawing, and of one that is answered or that an agent has', async () => {
    const { id } = await sketch()
    const two = { ink: inkOf([BOX, line(150)]), done: false }
    expect(await patch(bob, id, two)).toMatchObject({ status: 403, body: { lock: 'author' } })
    await bob.post(`/api/comments/${id}/replies`, { text: 'Nice' })
    expect(await patch(ada, id, two)).toMatchObject({ status: 409, body: { lock: 'answered' } })

    const taken = await sketch({ note: 'Build it', done: true })
    const { secret } = (await json(ada.post('/api/agent-keys', { name: 'Outside' }))).body
    const agent = new McpClient({ name: 'sketch-http', version: '1.0.0' })
    await agent.connect(
      new StreamableHTTPClientTransport(new URL('/mcp', server.base), {
        requestInit: { headers: { Authorization: `Bearer ${String(secret)}` } },
      }),
    )
    const claim = { canvas_id: canvasId, comment_ids: [taken.id], claim: true, agent_name: 'Outside' }
    const claimed = await agent.callTool({ name: 'get_review', arguments: claim })
    await agent.close()
    expect(claimed.isError).toBeFalsy()
    expect(await patch(ada, taken.id, two)).toMatchObject({ status: 409, body: { lock: 'agent' } })

    const drawing = await sketch({ sketch: undefined })
    expect(await patch(ada, drawing.id, two)).toMatchObject({ status: 409, body: { lock: 'strokes' } })
    for (const one of [id, taken.id, drawing.id]) expect(await tops(one)).toEqual([100])
  })

  it('are too many, too long, broken, or not the ones after what is saved', async () => {
    const { id } = await sketch()
    const forty = [BOX, ...Array.from({ length: 39 }, (_, i) => line(110 + 4 * i))]
    const long = Array.from({ length: 2_001 }, (_, i): [number, number] => [100 + i / 10, 150 + (i % 2) * 5])
    expect((await drawOn(id, [...forty, line(290)])).status).toBe(400)
    expect((await drawOn(id, [BOX, long])).status).toBe(400)
    expect((await drawOn(id, [])).status).toBe(400)
    for (const ink of ['ink', 7, null, [], { strokes: 'all' }, { strokes: [{ kind: 'pen', points: [{ x: 'a' }] }] }])
      expect((await patch(ada, id, { ink, done: false })).status, JSON.stringify(ink)).toBe(400)
    expect((await patch(ada, id, { ink: inkOf([BOX]), targets: [], done: false })).status).toBe(400)
    expect((await patch(ada, id, { note: 'a'.repeat(20_000), ink: inkOf([BOX, line(150)]), done: false })).status).toBe(
      400,
    )
    expect(await tops(id)).toEqual([100])
    /* forty in all is what one comment takes, in one request or in several */
    expect((await drawOn(id, forty.slice(0, 30))).status).toBe(200)
    expect((await drawOn(id, forty)).status).toBe(200)
    expect((await drawOn(id, [...forty, line(290)])).status).toBe(400)
    expect(await tops(id)).toHaveLength(40)

    const other = await sketch()
    await drawOn(other.id, [BOX, line(150)])
    expect(await drawOn(other.id, [BOX, line(200)])).toMatchObject({ status: 409, body: { lock: 'strokes' } })
    expect(await tops(other.id)).toEqual([100, 150])
  })
})

it('stays where it was drawn, whatever the page becomes: it is about no thing that could leave', async () => {
  const { id } = await sketch()
  const before = await saved(id)
  const onText = { frameId, elementId: 'new001', selector: 'p', snippet: '<p>New</p>', x: 7, y: 8 }
  const point = (anchor: object) => json(ada.patch(`/api/comments/${id}/anchor`, anchor))
  expect((await point(onText)).status).toBe(400)
  await ada.patch(`/api/frames/${frameId}`, { html: '<p data-doop-id="new001">New</p>' })
  expect((await point(onText)).status).toBe(400)
  expect((await point({ pageId, x: 1, y: 2 })).status).toBe(400)
  expect(await saved(id)).toEqual(before)
  expect(isSketch(before)).toBe(true)
})

it('keeps what a browser says of it short, and never loses a stroke for it', async () => {
  const { id } = await sketch()
  const lies = {
    parts: [{ kind: 'photo', count: 1e9 }, { kind: 'boat', count: 1 }, 'x'],
    above: { kind: 'title', text: 'b'.repeat(9_000), html: '<b>' },
    below: 12,
    more: 'a'.repeat(9_000),
  }
  expect((await drawOn(id, [BOX, line(150)], { sketch: lies, colour: 'red' })).status).toBe(200)
  const { ink } = await saved(id)
  expect(ink!.strokes).toHaveLength(2)
  expect(JSON.stringify(ink!.sketch).length).toBeLessThan(400)
  expect(ink).not.toHaveProperty('colour')
})

it('is one comment, one email and one webhook in five strokes, and is whole after a restart', async () => {
  expect((await ada.post('/api/webhooks', { url: post.hook, events: post.kinds })).status).toBe(200)
  const { id } = await sketch()
  const paths = [BOX, line(150), line(180), line(210), line(240)]
  for (const count of [2, 3]) expect((await drawOn(id, paths.slice(0, count))).status).toBe(200)
  /* words and strokes at once; the same request again, and an older one that comes late */
  const both = { note: '@Bob the wrens here', ink: inkOf(paths), done: false }
  expect((await patch(ada, id, both)).status).toBe(200)
  const once = await saved(id)
  expect((await patch(ada, id, both)).status).toBe(200)
  expect((await drawOn(id, paths.slice(0, 2))).status).toBe(200)
  expect(await saved(id)).toEqual(once)
  expect(post.events).toEqual([])
  /* its frame moves: the strokes are where it is now */
  await ada.patch(`/api/frames/${frameId}`, { x: 1_000 })
  /* a tab opened before the update finishes the words, and says nothing of the strokes */
  expect((await patch(ada, id, { note: '@Bob the wrens here' })).status).toBe(200)
  expect((await drawOn(id, [...paths, line(270)])).status).toBe(200)
  expect((await patch(ada, id, { done: true })).status).toBe(200)
  const told = () => [
    post.events.map(({ type }) => type),
    post.mails.filter((m) => m.text.includes('wrens')).map((m) => m.to),
  ]
  await expect.poll(told, { timeout: 8_000 }).toEqual([['comment.created'], ['bob@sketch.test']])
  await restart()
  const after = await saved(id)
  expect(after.ink!.local!.map((points) => points[0]!.y)).toEqual([100, 150, 180, 210, 240, 270])
  expect(after.ink!.strokes.map((s) => s.points[0]!.x)).toEqual([1_100, 1_150, 1_150, 1_150, 1_150, 1_150])
  expect(sketchOf(after)).toEqual({ parts: parts(5), below: 'edge' })
  expect(told()).toEqual([['comment.created'], ['bob@sketch.test']])
}, 70_000)

it('is told to nobody until its author has left it alone for the whole time, from the last stroke', async () => {
  const rest = 3_000
  await restart({ DOOP_COMMENT_REST_MS: String(rest) })
  await ada.post('/api/webhooks', { url: post.hook, events: post.kinds })
  await ada.patch(`/api/frames/${frameId}`, { x: FRAME.x })
  const { id } = await sketch()
  await new Promise((done) => setTimeout(done, rest / 2))
  const drawnAt = Date.now()
  expect((await drawOn(id, [BOX, line(150)])).status).toBe(200)
  const isTold = () => post.events.some((event) => event.comment?.id === id)
  await expect.poll(isTold, { timeout: 15_000 }).toBe(true)
  expect(Date.now() - drawnAt).toBeGreaterThanOrEqual(rest)
}, 70_000)
