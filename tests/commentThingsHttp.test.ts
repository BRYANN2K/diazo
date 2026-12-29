import { afterAll, beforeAll, expect, it } from 'vitest'
import type { ElementComment } from '../shared/types.ts'
import { Client, startServer, type Server } from './harness.ts'
import { openPost, type Post } from './post.ts'

/* A comment whose author adds a thing or takes one out, over the real server: whoever its
   words name hears of it once, and a restart keeps what it is on. */

let server: Server
let post: Post
let ada: Client

const json = async (res: Promise<Response>) => (await (await res).json()) as Record<string, unknown>

beforeAll(async () => {
  post = await openPost()
  server = await startServer({ ...post.env, REQUIRE_EMAIL_VERIFICATION: 'false', ANTHROPIC_API_KEY: '' })
  ada = await new Client(server).signUp('ada@things.test', 'Ada')
  await new Client(server).signUp('bob@things.test', 'Bob')
}, 70_000)

afterAll(async () => {
  server?.stop()
  await post?.close()
})

it('is told once however often its things change, and is on both when the server starts again', async () => {
  const canvasId = String((await json(ada.post('/api/canvases', { name: 'Doors' }))).id)
  await ada.post(`/api/canvases/${canvasId}/members`, { email: 'bob@things.test' })
  expect((await ada.post('/api/webhooks', { url: post.hook, events: post.kinds })).status).toBe(200)
  const frame = { name: 'Doors', html: '<p>In</p><p>Out</p>', x: 0, y: 0, width: 400, height: 300 }
  const on = String((await json(ada.post(`/api/canvases/${canvasId}/frames`, frame))).id)
  const thing = (n: number, text: string) => ({
    ...{ frameId: on, kind: 'element', relation: 'points', selector: `body > p:nth-of-type(${n})`, tag: 'p', text },
    bbox: { x: 0, y: 20 * n, width: 80, height: 18 },
    alone: { does: 'point', thing: { kind: 'smallLine', text } },
    click: { x: 5, y: 20 * n + 5, snippet: `<p>${text}</p>` },
  })
  const [inside, outside] = [thing(1, 'In'), thing(2, 'Out')]
  const text = '@Bob see the wrens'
  const at = { selector: inside.selector, snippet: '<p>In</p>', x: 5, y: 25, text, done: false }
  const { id } = await json(ada.post(`/api/frames/${on}/comments`, at))
  const change = async (body: object) => (await ada.patch(`/api/comments/${String(id)}/mark`, body)).status
  expect(await change({ targets: [inside, outside], done: false })).toBe(200)
  expect(post.events).toEqual([])
  expect(await change({ done: true })).toBe(200)
  expect(await change({ targets: [outside], done: true })).toBe(200)
  expect(await change({ targets: [outside, inside], done: true })).toBe(200)
  const told = () => [
    post.events.map(({ type }) => type),
    post.mails.filter((m) => m.text.includes('wrens')).map((m) => m.to),
  ]
  await expect.poll(told, { timeout: 8_000 }).toEqual([['comment.created'], ['bob@things.test']])

  const { dataDir } = server
  server.stop({ keepData: true })
  await server.stopped
  server = await startServer({ ...post.env, PORT: String(server.port), REQUIRE_EMAIL_VERIFICATION: 'false' }, dataDir)
  const room = await ada.room(canvasId)
  room.close()
  const [saved] = room.messages.find((m) => m.type === 'init')!.comments as ElementComment[]
  expect(saved!.targets!.map((target) => target.text)).toEqual(['Out', 'In'])
  expect(saved).toMatchObject({ text, x: 5, y: 25, elementId: saved!.targets![1]!.elementId })
  /* what had to leave has left long before the server is back */
  expect(told()).toEqual([['comment.created'], ['bob@things.test']])
}, 70_000)
