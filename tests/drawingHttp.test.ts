import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElementComment } from '../shared/types.ts'
import { Client, startServer, type Room, type Server } from './harness.ts'

/**
 * Drawing over the REAL server (./harness.ts): what one draws is a comment as
 * soon as it is posted, whoever may comment may draw, its author changes their
 * mind until somebody answers, and only words that name a role ask an agent.
 */

let server: Server
let owner: Client
let commenter: Client
let viewer: Client
let canvasId: string
let pageId: string
let frameId: string
let room: Room

const RELOAD = 'Reload the page. What you draw is saved at once.'
const HTML = '<h1>Landing</h1><p>One</p>'

const json = async (res: Response | Promise<Response>) => {
  const answered = await res
  return { status: answered.status, body: (await answered.json()) as Record<string, unknown> }
}
/** As a tab posts it, over the frame. */
const stroke = (more: Record<string, unknown> = {}) => ({
  pageId,
  frameId,
  strokes: [
    {
      kind: 'pen',
      points: [
        { x: 120, y: 120 },
        { x: 200, y: 150 },
      ],
    },
  ],
  ...more,
})
async function draw(by: Client = owner, more?: Record<string, unknown>): Promise<ElementComment> {
  const { status, body } = await json(by.post(`/api/canvases/${canvasId}/marks`, stroke(more)))
  expect(status).toBe(200)
  return body as unknown as ElementComment
}
const write = (by: Client, id: string, note: string) => json(by.patch(`/api/comments/${id}/mark`, { note }))
const remove = (by: Client, id: string) => json(by.delete(`/api/comments/${id}/mark`))
/** The comments of the canvas, as somebody who opens it now gets them. */
async function comments(): Promise<ElementComment[]> {
  const joined = await owner.room(canvasId)
  joined.close()
  return joined.messages.find((m) => m.type === 'init')!.comments as ElementComment[]
}
const spent = async (by: Client = owner) =>
  ((await (await by.get('/api/agent-allowance')).json()) as { used: number }).used

beforeAll(async () => {
  server = await startServer({ RESIDENT_TASK_LIMIT: '25', ANTHROPIC_API_KEY: '' })
  ;[owner, commenter, viewer] = await Promise.all([
    new Client(server).signUp('ink-owner@test.dev', 'Olive'),
    new Client(server).signUp('ink-commenter@test.dev', 'Carl'),
    new Client(server).signUp('ink-viewer@test.dev', 'Vera'),
  ])
  const canvas = (await json(owner.post('/api/canvases', { name: 'Ink' }))).body
  canvasId = String(canvas.id)
  pageId = (canvas.pages as Array<{ id: string }>)[0]!.id
  const frame = { name: 'Landing Hero', html: HTML, x: 100, y: 100, width: 400, height: 300 }
  frameId = String((await json(owner.post(`/api/canvases/${canvasId}/frames`, frame))).body.id)
  await owner.patch(`/api/canvases/${canvasId}`, { linkAccess: 'comment' })
  room = await commenter.room(canvasId)
}, 70_000)

afterAll(() => {
  room?.close()
  server?.stop()
})

describe('drawing', () => {
  it('is a comment for everybody at once, with no agent, no review and no task', async () => {
    const before = await spent()
    const drawn = await draw()
    expect(drawn).toMatchObject({ from: 'Olive', text: '', pageId, ink: { frameId } })
    for (const key of ['forAgent', 'reviewId', 'intent']) expect(drawn).not.toHaveProperty(key)
    const heard = () => room.messages.filter((m) => (m.comment as ElementComment | undefined)?.id === drawn.id)
    await expect.poll(heard).toHaveLength(1)
    expect(room.messages.some((m) => m.type === 'review')).toBe(false)
    expect(await spent()).toBe(before)
    expect((await comments()).find(({ id }) => id === drawn.id)).toEqual(drawn)
  })

  it('needs what a comment needs', async () => {
    expect((await draw(commenter)).from).toBe('Carl')
    await owner.patch(`/api/canvases/${canvasId}`, { linkAccess: 'view' })
    const post = (by: Client) => by.post(`/api/canvases/${canvasId}/marks`, stroke())
    expect((await post(viewer)).status).toBe(403)
    expect((await post(new Client(server))).status).toBe(401)
    await owner.patch(`/api/canvases/${canvasId}`, { linkAccess: 'comment' })
  })

  it('posted again under its id is the same comment', async () => {
    const twice = await Promise.all([draw(owner, { id: 'group-0001' }), draw(owner, { id: 'group-0001' })])
    const again = await draw(owner, { id: 'group-0001' })
    expect([...twice, again].map(({ id }) => id)).toEqual(['group-0001', 'group-0001', 'group-0001'])
    expect((await comments()).filter(({ id }) => id === 'group-0001')).toHaveLength(1)
  })

  it('keeps what each stroke lies on, and drops a value that nobody knows with the drawing saved', async () => {
    const grounds = ['light', 'dark', 'page', undefined, 'white', '', null, 1, { light: true }]
    const strokes = grounds.map((ground) => ({ ...stroke().strokes[0], ground }))
    const drawn = await draw(owner, { strokes })
    const kept = ['light', 'dark', 'page', ...Array(6).fill(undefined)]
    const saved = (await comments()).find(({ id }) => id === drawn.id)
    for (const one of [drawn, saved]) expect(one!.ink!.strokes.map((s) => s.ground)).toEqual(kept)
    expect(saved!.ink!.strokes[3]).not.toHaveProperty('ground')
  })

  it('says why when its page is gone', async () => {
    expect(await json(owner.post(`/api/canvases/${canvasId}/marks`, stroke({ pageId: 'gone' })))).toEqual({
      status: 409,
      body: { error: 'This page is gone, so the drawing could not be saved.' },
    })
  })
})

describe('changing one’s mind', () => {
  it('is for the author alone, and until somebody answers', async () => {
    const drawn = await draw()
    const other = {
      status: 403,
      body: { error: 'Only the person who drew this can change or delete it.', lock: 'author' },
    }
    expect(await write(commenter, drawn.id, 'Mine')).toEqual(other)
    expect(await remove(commenter, drawn.id)).toEqual(other)
    expect((await write(owner, drawn.id, ' Too small ')).body.text).toBe('Too small')
    await commenter.post(`/api/comments/${drawn.id}/replies`, { text: 'Agreed' })
    const answered = {
      status: 409,
      body: { error: 'Somebody has answered, so this drawing stays as it is.', lock: 'answered' },
    }
    expect(await write(owner, drawn.id, 'Too big')).toEqual(answered)
    expect(await remove(owner, drawn.id)).toEqual(answered)
    expect((await comments()).find(({ id }) => id === drawn.id)?.text).toBe('Too small')
  })

  it('takes the ink away for everybody', async () => {
    const drawn = await draw()
    expect((await remove(owner, drawn.id)).status).toBe(200)
    await expect
      .poll(() => room.messages.filter((m) => m.type === 'comment:deleted' && m.id === drawn.id))
      .toHaveLength(1)
    expect(await remove(owner, drawn.id)).toEqual({ status: 404, body: { error: 'This comment is gone.' } })
  })
})

describe('words that name a role', () => {
  it('ask it, and spend one task however often they change', async () => {
    const before = await spent()
    const drawn = await draw()
    const asked = (await write(owner, drawn.id, '@ux tighten')).body
    expect(asked).toMatchObject({ text: '@ux tighten', forAgent: true, targetAgent: 'UX Lead' })
    expect(await spent()).toBe(before + 1)
    const later = await write(owner, drawn.id, '@ux tighten the spacing')
    /* an agent may have taken it by now: then the words stay */
    expect([200, 409]).toContain(later.status)
    expect(await spent()).toBe(before + 1)
  })

  it('give back the task they spent, and none that they did not', async () => {
    /* one is spent already, so that one too many given back would show */
    await write(owner, (await draw()).id, '@ux look')
    const before = await spent()
    /* their own agent, which is not here to take it */
    const ownAgent = async (enabled: boolean) =>
      expect((await owner.put('/api/local-agent', { enabled, model: 'opus' })).status).toBe(200)
    await ownAgent(true)
    const free = await draw()
    expect((await write(owner, free.id, '@ux tighten')).body.forAgent).toBe(true)
    await ownAgent(false)
    expect((await write(owner, free.id, 'tighten')).body).not.toHaveProperty('forAgent')
    expect(await spent()).toBe(before)

    const paid = await draw()
    expect((await write(owner, paid.id, '@ux tighten')).status).toBe(200)
    expect(await spent()).toBe(before + 1)
    await ownAgent(true)
    expect((await write(owner, paid.id, 'tighten')).status).toBe(200)
    await ownAgent(false)
    expect(await spent()).toBe(before)
  })

  it('give it back once when the drawing is deleted before an agent starts', async () => {
    const before = await spent()
    const drawn = await draw()
    await write(owner, drawn.id, '@ux tighten')
    expect(await spent()).toBe(before + 1)
    expect((await remove(owner, drawn.id)).status).toBe(200)
    expect(await spent()).toBe(before)
    expect((await remove(owner, drawn.id)).status).toBe(404)
    expect(await spent()).toBe(before)
  })

  it('are only words from somebody who cannot ask an agent, and are saved', async () => {
    const drawn = await draw(commenter)
    const { status, body } = await write(commenter, drawn.id, '@ux tighten')
    expect({ status, text: body.text }).toEqual({ status: 200, text: '@ux tighten' })
    const saved = (await comments()).find(({ id }) => id === drawn.id)
    expect(saved?.text).toBe('@ux tighten')
    for (const key of ['forAgent', 'targetAgent']) expect(saved).not.toHaveProperty(key)
    expect(await spent(commenter)).toBe(0)
  })
})

describe('a tab opened before the update', () => {
  it('keeps what it draws, colour or not', async () => {
    const drawn = await draw(owner, { color: 'red', intent: 'fix', note: '' })
    expect(drawn.ink).not.toHaveProperty('color')
    expect(drawn).not.toHaveProperty('intent')
  })

  it('is told to reload by Send and by the choice of an intent, and nobody is asked', async () => {
    const before = await spent()
    const said = { status: 409, body: { error: RELOAD } }
    expect(await json(owner.post(`/api/canvases/${canvasId}/reviews/r1/send`, { agent: true }))).toEqual(said)
    const drawn = await draw()
    expect(await json(owner.patch(`/api/comments/${drawn.id}/mark`, { intent: 'keep' }))).toEqual(said)
    expect(await spent()).toBe(before)
  })
})
