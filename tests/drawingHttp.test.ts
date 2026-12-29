import { once } from 'node:events'
import { connect } from 'node:net'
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
/** Requests on one connection, each right behind the other: the server gets them in this
 *  order, and works on them at the same time. With `fetch` each one has a connection of its
 *  own, and any of them can arrive first. */
async function closeBehind(by: Client, requests: Array<[method: string, path: string, body: object]>) {
  const { hostname, port } = new URL(by.base)
  const socket = connect(Number(port), hostname).setEncoding('utf8')
  let heard = ''
  socket.on('data', (text) => (heard += String(text)))
  const written = requests.map(([method, path, body], i) => {
    const sent = JSON.stringify(body)
    const headers = [
      `${method} ${path} HTTP/1.1`,
      `Host: ${hostname}`,
      `Cookie: ${by.header()}`,
      'Content-Type: application/json',
      `Content-Length: ${Buffer.byteLength(sent)}`,
      `Connection: ${i === requests.length - 1 ? 'close' : 'keep-alive'}`,
    ]
    return `${headers.join('\r\n')}\r\n\r\n${sent}`
  })
  /* the server reads who asks before it takes a request, and that is not always done in the
     order they came: each has a head start on the next, and no answer is waited for */
  for (const [i, request] of written.entries()) {
    if (i) await new Promise((done) => setTimeout(done, 50))
    socket.write(request)
  }
  await once(socket, 'close')
  return heard.split(/(?=HTTP\/1\.1 \d)/).map((answer) => ({
    status: Number(answer.split(' ')[1]),
    body: JSON.parse(answer.slice(answer.indexOf('\r\n\r\n'))) as Record<string, unknown>,
  }))
}
const restore = (by: Client, id: string) => json(by.post(`/api/comments/${id}/restore`, {}))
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
    const late = (more: Record<string, unknown>) =>
      json(owner.post(`/api/canvases/${canvasId}/marks`, stroke({ pageId: 'gone', ...more })))
    expect(await late({ frameId: undefined })).toEqual({
      status: 409,
      body: { error: 'This page is gone, so the drawing could not be saved.', gone: 'page', why: 'page' },
    })
    /* its frame left that page before, and has it with it */
    expect(await late({})).toMatchObject({ status: 200, body: { pageId, ink: { frameId } } })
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
      body: { error: 'Somebody has answered, so this drawing stays as it is.', lock: 'answered', why: 'answered' },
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
    /* it is not there, as asked */
    expect(await remove(owner, drawn.id)).toEqual({ status: 200, body: { ok: true } })
    expect(room.messages.filter((m) => m.type === 'comment:deleted' && m.id === drawn.id)).toHaveLength(1)
  })
})

describe('undoing the bin', () => {
  it('brings the same drawing back for everybody, in its place, until it is asked twice', async () => {
    const [older, drawn, newer] = [await draw(), await draw(), await draw()]
    await write(owner, drawn.id, 'Too small')
    const order = async () => {
      const ids = (await comments()).map(({ id }) => id)
      return [newer, drawn, older].map(({ id }) => ids.indexOf(id))
    }
    const before = await order()
    const whole = (await comments()).find(({ id }) => id === drawn.id)
    await remove(owner, drawn.id)
    expect(await write(owner, drawn.id, 'Late')).toMatchObject({ status: 404 })
    expect(await restore(commenter, drawn.id)).toMatchObject({ status: 403, body: { lock: 'author' } })
    expect((await comments()).some(({ id }) => id === drawn.id)).toBe(false)

    const twice = await Promise.all([restore(owner, drawn.id), restore(owner, drawn.id)])
    for (const { status, body } of twice) expect({ status, body }).toEqual({ status: 200, body: whole })
    expect((await comments()).find(({ id }) => id === drawn.id)).toEqual(whole)
    expect(await order()).toEqual(before)
    const last = () =>
      room.messages.filter((m) => (m.comment as ElementComment)?.id === drawn.id || m.id === drawn.id).at(-1)
    await expect.poll(() => last()?.type).toBe('comment')
    /* and it is theirs to change again */
    expect((await write(owner, drawn.id, 'Too big')).status).toBe(200)
    expect((await remove(owner, drawn.id)).status).toBe(200)
  })

  it('spends the task of its request again, once', async () => {
    const before = await spent()
    const drawn = await draw()
    await write(owner, drawn.id, '@ux tighten')
    await remove(owner, drawn.id)
    expect(await spent()).toBe(before)
    const both = await Promise.all([restore(owner, drawn.id), restore(owner, drawn.id)])
    for (const { body } of both) expect(body).toMatchObject({ text: '@ux tighten', targetAgent: 'UX Lead' })
    expect(await spent()).toBe(before + 1)
  })

  it('says no for what never was, and for a comment whose frame is gone', async () => {
    expect((await restore(owner, 'never-was-1')).status).toBe(410)
    const frame = { name: 'Short-lived', html: HTML, x: 900, y: 100, width: 400, height: 300 }
    const { id } = (await json(owner.post(`/api/canvases/${canvasId}/frames`, frame))).body
    const click = { selector: 'h1', snippet: 'Landing', text: 'Here', done: false }
    const made = (await json(owner.post(`/api/frames/${String(id)}/comments`, click))).body
    await remove(owner, String(made.id))
    await owner.delete(`/api/frames/${String(id)}`)
    expect(await restore(owner, String(made.id))).toMatchObject({ status: 409, body: { gone: 'frame' } })
    expect((await comments()).some((c) => c.id === made.id)).toBe(false)
  })
})

describe('words that cannot be saved', () => {
  it('are refused whole when they are too long, never cut', async () => {
    const drawn = await draw()
    const long = 'é'.repeat(10_000)
    expect((await write(owner, drawn.id, long)).body.text).toBe(long)
    expect(await write(owner, drawn.id, `${long}é`)).toMatchObject({ status: 400, body: { limit: 10_000 } })
    expect((await comments()).find(({ id }) => id === drawn.id)?.text).toBe(long)
  })

  it('are refused with the reason once the drawing is solved', async () => {
    const drawn = await draw()
    expect((await owner.post(`/api/comments/${drawn.id}/resolve`, {})).status).toBe(200)
    expect(await write(owner, drawn.id, 'Late')).toEqual({
      status: 409,
      body: { error: 'This drawing is solved, so it stays as it is.', lock: 'solved', why: 'solved' },
    })
  })

  it('are refused when their frame is gone, new or not, and nothing is kept', async () => {
    const frame = { name: 'Short-lived', html: HTML, x: 900, y: 100, width: 400, height: 300 }
    const id = String((await json(owner.post(`/api/canvases/${canvasId}/frames`, frame))).body.id)
    const click = { selector: 'h1', snippet: 'Landing', text: 'Half a sent', done: false }
    const made = (await json(owner.post(`/api/frames/${id}/comments`, click))).body
    await owner.delete(`/api/frames/${id}`)
    expect((await write(owner, String(made.id), 'Half a sentence')).body).toHaveProperty('gone')
    expect(await json(owner.post(`/api/frames/${id}/comments`, click))).toEqual({
      status: 404,
      body: { error: 'This frame is gone, so the comment could not be saved.', gone: 'frame', why: 'frame' },
    })
    /* hidden with its frame, and the last words saved come back with it */
    const kept = async () => (await comments()).filter((c) => c.frameId === id)
    expect(await kept()).toEqual([])
    const back = await json(owner.post(`/api/canvases/${canvasId}/frames`, { ...frame, id }))
    expect(back.body.id).toBe(id)
    expect((await kept()).map(({ text }) => text)).toEqual(['Half a sent'])
  })
})

describe('a page that closes', () => {
  it('sends the ink and its words at once, and words may overtake the comment', async () => {
    const id = 'closing-01'
    const [drawn, late] = await closeBehind(owner, [
      ['POST', `/api/canvases/${canvasId}/marks`, stroke({ id, note: 'Too smal', done: false })],
      ['PATCH', `/api/comments/${id}/mark`, { note: 'Too small', done: true }],
    ])
    expect(drawn).toMatchObject({ status: 200, body: { id } })
    expect(late).toMatchObject({ status: 200, body: { text: 'Too small' } })
    expect((await comments()).find((c) => c.id === id)).toMatchObject({ text: 'Too small', ink: { frameId } })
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
    expect((await remove(owner, drawn.id)).status).toBe(200)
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

  it('posts a comment longer than the window allows, whole', async () => {
    const text = 'a'.repeat(12_000)
    const click = await json(owner.post(`/api/frames/${frameId}/comments`, { selector: 'h1', snippet: '', text }))
    expect({ status: click.status, text: click.body.text }).toEqual({ status: 200, text })
    expect(click.body).not.toHaveProperty('changes')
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

describe('one comment on several things', () => {
  const TWO = '<body><h1>Landing</h1><p>One</p><button>Buy</button><button>Sell</button></body>'
  const thing = (on: string, path: string, tag: string, text: string, x: number) => ({
    ...{ frameId: on, kind: 'element', relation: 'points', selector: `body > ${path}`, tag, text },
    bbox: { x, y: 0, width: 80, height: 30 },
    alone: { does: 'point', thing: { kind: tag === 'button' ? 'button' : 'title', text } },
    click: { x: x + 5, y: 9, origin: { x, y: 0 }, snippet: `<${tag}>${text}</${tag}>` },
  })
  const put = (by: Client, id: string, targets: unknown, more: object = {}) =>
    json(by.patch(`/api/comments/${id}/mark`, { targets, done: false, ...more }))
  const now = async (id: string) => (await comments()).find((c) => c.id === id)!
  const named = ({ targets }: ElementComment) => targets!.map(({ text }) => text)
  async function page() {
    const made = await json(owner.post(`/api/canvases/${canvasId}/frames`, { name: 'Two', html: TWO, x: 900, y: 0 }))
    const on = String(made.body.id)
    const [buy, sell] = [
      thing(on, 'button:nth-of-type(1)', 'button', 'Buy', 0),
      thing(on, 'button:nth-of-type(2)', 'button', 'Sell', 100),
    ]
    return { on, buy, sell, title: thing(on, 'h1', 'h1', 'Landing', 200) }
  }
  const click = async (on: string, body: object) => {
    const at = {
      selector: 'body > button:nth-of-type(1)',
      snippet: '<button>Buy</button>',
      x: 5,
      y: 9,
      text: 'Same size',
    }
    return (await json(owner.post(`/api/frames/${on}/comments`, { ...at, done: false, ...body })))
      .body as unknown as ElementComment
  }

  it('after a click: added, taken out, seen by a second person who may not, and told once', async () => {
    const { on, buy, sell, title } = await page()
    const before = await spent()
    const { id } = await click(on, { targets: [{ ...buy, facts: buy.alone }] })
    const three = (await put(owner, id, [buy, sell, title])).body as unknown as ElementComment
    expect(named(three)).toEqual(['Buy', 'Sell', 'Landing'])
    expect(three.targets!.every(({ elementId }) => !!elementId)).toBe(true)
    expect([three.elementId, three.x]).toEqual([three.targets![2]!.elementId, 205])
    /* the pin goes back, and the other page hears it */
    const [first, second] = three.targets!
    const two = (await put(owner, id, [first, second])).body as unknown as ElementComment
    expect([named(two), two.elementId, two.x]).toEqual([['Buy', 'Sell'], second!.elementId, 105])
    const heard = () =>
      room.messages.filter((m) => (m.comment as ElementComment | undefined)?.id === id).at(-1)?.comment
    await expect.poll(heard).toEqual(two)
    const refused = await put(commenter, id, [first])
    expect(refused).toMatchObject({ status: 403, body: { lock: 'author' } })
    expect(await now(id)).toEqual(two)
    /* a word and a thing of the same second are one after the other: neither wipes the other */
    await Promise.all([put(owner, id, [first, second, title]), write(owner, id, 'Bigger')])
    expect([(await now(id)).text, named(await now(id))]).toEqual(['Bigger', ['Buy', 'Sell', 'Landing']])
    /* what it is on asks nobody */
    expect(await spent()).toBe(before)
    await commenter.post(`/api/comments/${id}/replies`, { text: 'Agreed' })
    expect(await put(owner, id, [first])).toMatchObject({ status: 409, body: { lock: 'answered' } })
    expect(named(await now(id))).toHaveLength(3)
  })

  it('asks its agent once, however often its things change', async () => {
    const { on, buy, sell, title } = await page()
    const before = await spent()
    const { id } = await click(on, { targets: [{ ...buy, facts: buy.alone }], text: '@doop same size' })
    await put(owner, id, [buy, sell])
    expect(await spent()).toBe(before)
    expect((await json(owner.patch(`/api/comments/${id}/mark`, { done: true }))).status).toBe(200)
    expect(await spent()).toBe(before + 1)
    await put(owner, id, [buy, sell, title], { done: true })
    await put(owner, id, [sell, title], { done: true })
    expect(await spent()).toBe(before + 1)
  })

  it('after a stroke: the pin stays at the ink, and what the stroke said of its thing is kept', async () => {
    const { on, buy, sell } = await page()
    const strike = { does: 'strike', thing: { kind: 'button', text: 'Buy' } }
    const drawn = await draw(owner, { frameId: on, targets: [{ ...buy, facts: strike }] })
    const { alone: _alone, click: _click, ...bare } = buy
    const { status, body } = await put(owner, drawn.id, [{ ...bare, alone: strike }, sell])
    const both = body as unknown as ElementComment
    expect([status, named(both)]).toEqual([200, ['Buy', 'Sell']])
    /* it is on the version that has the new ids */
    expect(both.ink).toEqual({ ...drawn.ink, frameVersion: expect.any(Number) })
    expect([both.x, both.elementId]).toEqual([drawn.x, drawn.elementId])
    expect(both.targets![0]).toMatchObject({ facts: { does: 'many', count: 2 }, alone: { does: 'strike' } })
    /* the only one left says what it said */
    const one = (await put(owner, drawn.id, [both.targets![0]])).body as unknown as ElementComment
    expect(one.targets).toHaveLength(1)
    expect(one.targets![0]!.facts).toMatchObject(strike)
  })

  it('refuses what is of another frame, none, more than twelve, and one whose frame is gone', async () => {
    const { on, buy, sell } = await page()
    const { id } = await click(on, { targets: [{ ...buy, facts: buy.alone }] })
    const away = thing(frameId, 'h1', 'h1', 'Landing', 0)
    for (const sent of [[buy, away], [], Array.from({ length: 13 }, (_, i) => ({ ...sell, selector: `p${i}` })), 'x'])
      expect((await put(owner, id, sent)).status).toBe(400)
    expect(named(await now(id))).toEqual(['Buy'])
    /* the same one twice is one */
    expect(named((await put(owner, id, [buy, sell, sell])).body as unknown as ElementComment)).toEqual(['Buy', 'Sell'])
    await owner.delete(`/api/frames/${on}`)
    expect(await put(owner, id, [buy])).toMatchObject({ status: 409, body: { gone: 'frame' } })
  })

  it('comes whole with its first word, and a page from before the update still changes its words', async () => {
    const { on, buy, sell } = await page()
    const facts = { does: 'many', count: 2, kind: 'button', together: true }
    const made = await click(on, { id: 'click-two-01', targets: [{ ...buy, facts }, sell] })
    expect(named(made)).toEqual(['Buy', 'Sell'])
    expect([made.elementId, made.x]).toEqual([made.targets![1]!.elementId, 105])
    expect(await click(on, { id: 'click-two-01', targets: [{ ...buy, facts }, sell] })).toMatchObject({ id: made.id })
    const old = (await write(owner, made.id, 'Bigger')).body as unknown as ElementComment
    expect([old.text, old.targets]).toEqual(['Bigger', made.targets])
  })
})

/* A frame that a phone shows as a picture answers after the drawing is saved (DIA-153) */
describe('what a drawing is on, said after it is saved', () => {
  const TWO = '<body><button>Buy</button><button>Sell</button></body>'
  const button = (on: string, at: number, text: string) => ({
    ...{
      frameId: on,
      kind: 'element',
      relation: 'points',
      selector: `body > button:nth-of-type(${at})`,
      tag: 'button',
    },
    ...{ text, bbox: { x: 0, y: 0, width: 80, height: 30 } },
    facts: { does: 'point', thing: { kind: 'button', text } },
  })
  const name = (by: Client, id: string, targets: unknown[]) =>
    json(by.patch(`/api/comments/${id}/mark`, { targets, snippet: '', refs: [], read: true, done: false }))
  const now = async (id: string) => (await comments()).find((c) => c.id === id)!
  const texts = async (id: string) => (await now(id)).targets?.map(({ text }) => text) ?? []
  async function drawnOnTwo() {
    const made = await json(owner.post(`/api/canvases/${canvasId}/frames`, { name: 'Two', html: TWO, x: 900, y: 600 }))
    const on = String(made.body.id)
    const strokes = [
      {
        kind: 'pen',
        points: [
          { x: 910, y: 610 },
          { x: 960, y: 640 },
        ],
      },
    ]
    return { on, drawn: await draw(owner, { frameId: on, strokes }) }
  }

  it('is taken from its author, once, and keeps the ink', async () => {
    const { on, drawn } = await drawnOnTwo()
    expect((await name(commenter, drawn.id, [button(on, 1, 'Buy')])).status).toBe(403)
    expect(await texts(drawn.id)).toEqual([])
    expect((await name(owner, drawn.id, [button(on, 1, 'Buy')])).status).toBe(200)
    expect((await name(owner, drawn.id, [button(on, 2, 'Sell')])).status).toBe(200)
    expect(await texts(drawn.id)).toEqual(['Buy'])
    const after = await now(drawn.id)
    expect(after.ink?.strokes).toEqual(drawn.ink?.strokes)
    expect(after.targets![0]!.elementId).toBeTruthy()
  })

  it('writes nothing in the frame when the drawing has its thing, or is a sketch', async () => {
    const { on, drawn } = await drawnOnTwo()
    const page = async () => {
      const { html, updatedAt } = (await json(owner.get(`/api/frames/${on}`))).body
      return { html, updatedAt }
    }
    expect((await name(owner, drawn.id, [button(on, 1, 'Buy')])).status).toBe(200)
    const strokes = [
      {
        kind: 'pen',
        points: [
          { x: 1000, y: 700 },
          { x: 1100, y: 700 },
          { x: 1100, y: 760 },
          { x: 1000, y: 760 },
          { x: 1000, y: 702 },
        ],
      },
    ]
    const box = await draw(owner, { frameId: on, strokes, sketch: { parts: [], above: 'edge', below: 'edge' } })
    expect(box.ink?.sketch).toBeTruthy()
    const before = await page()
    expect(String(before.html).match(/data-doop-id/g)).toHaveLength(1)
    for (const id of [drawn.id, box.id]) expect((await name(owner, id, [button(on, 2, 'Sell')])).status).toBe(200)
    expect(await page()).toEqual(before)
    expect(await texts(drawn.id)).toEqual(['Buy'])
    expect(await texts(box.id)).toEqual([])
  })

  it('is refused once somebody has answered', async () => {
    const { on, drawn } = await drawnOnTwo()
    await commenter.post(`/api/comments/${drawn.id}/replies`, { text: 'Seen' })
    expect((await name(owner, drawn.id, [button(on, 1, 'Buy')])).status).toBe(409)
    expect(await texts(drawn.id)).toEqual([])
  })
})
