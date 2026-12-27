import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import WebSocket from 'ws'
import type { Canvas, Frame, ServerMessage } from '../shared/types.ts'
import { Client, startServer, type Server } from './harness.ts'

/** The hand of somebody on a slider, as the room passes it on: over the real server, with a client that lies. */

type Hand = Extract<ServerMessage, { type: 'slider:pull' }>

let server: Server
let maya: Client
let rui: Client
let canvas: Canvas
let other: Canvas
let frames: Frame[]
let elsewhere: Frame
const open: WebSocket[] = []

const HTML =
  '<style data-doop-slider="Time" data-min="5" data-max="21" data-step="0.25">:root{--time:16}</style><p>Boats</p>'

beforeAll(async () => {
  server = await startServer()
  maya = await new Client(server).signUp('maya-room@test.dev', 'Maya Olsen')
  rui = await new Client(server).signUp('rui-room@test.dev', 'Rui Costa')
  const make = async (name: string) => (await (await maya.post('/api/canvases', { name })).json()) as Canvas
  const add = async ({ id }: Canvas, name: string) =>
    (await (await maya.post(`/api/canvases/${id}/frames`, { name, html: HTML })).json()) as Frame
  canvas = await make('Lake')
  other = await make('Elsewhere')
  frames = []
  for (let at = 0; at < 21; at++) frames.push(await add(canvas, `f${at}`))
  elsewhere = await add(other, 'far')
  for (const { id } of [canvas, other]) await maya.post(`/api/canvases/${id}/members`, { email: 'rui-room@test.dev' })
}, 90_000)
beforeEach(() => {
  for (const ws of open.splice(0)) ws.close()
})
afterAll(() => {
  for (const ws of open) ws.close()
  server?.stop()
})

async function join(client: Client, clientId: string, canvasId = canvas.id) {
  const ws = new WebSocket(`ws://localhost:${server.port}/ws`, { headers: { Cookie: client.header() } })
  open.push(ws)
  const messages: ServerMessage[] = []
  ws.on('message', (data) => messages.push(JSON.parse(String(data)) as ServerMessage))
  await new Promise((resolve) => ws.once('open', resolve))
  const send = (message: unknown) => ws.send(JSON.stringify(message))
  const enter = async (id: string) => {
    send({ type: 'join', canvasId: id, clientId, name: 'a name it made up', kind: 'user' })
    await expect.poll(() => messages.some((m) => m.type === 'init' && m.canvas.id === id)).toBe(true)
  }
  await enter(canvasId)
  return {
    ws,
    send,
    enter,
    pull: (pulls: unknown) => send({ type: 'slider:pull', pulls }),
    /* a tab of the test before may close late: the end of a pull never seen here is not of this test */
    hands: () => {
      const all = messages.filter((m): m is Hand => m.type === 'slider:pull')
      return all.filter(({ pull, pulls }, at) => pulls.length > 0 || all.slice(0, at).some((one) => one.pull === pull))
    },
    cursors: () => messages.filter((m) => m.type === 'cursor').length,
  }
}
const time = (text: string, ...at: number[]) => ({
  variable: '--time',
  text,
  frameIds: (at.length ? at : [0]).map((one) => frames[one]!.id),
})

it('says who it is by the account, and drops everything that is no slider of this canvas', async () => {
  const [liar, watcher] = [await join(maya, 'maya-tab'), await join(rui, 'rui-tab')]
  const long = 'x'.repeat(201)
  for (const pulls of [
    undefined,
    null,
    'all of them',
    { length: 1 },
    [null, 4, 'time', []],
    [{ frameIds: [elsewhere.id], variable: '--time', text: '17' }],
    [{ frameIds: ['nowhere'], variable: '--time', text: '17' }],
    [{ ...time('17'), variable: 'color' }],
    [{ ...time('17'), variable: '--time;--water' }],
    [{ ...time('17'), variable: `--${long}` }],
    [{ ...time('17'), text: 17 }],
    [{ ...time('17'), frameIds: frames[0]!.id }],
    [{ ...time('17'), frameIds: [{ id: frames[0]!.id }, 4, null] }],
    [time(long)],
    [{ ...time('17'), frameIds: Array(501).fill(frames[0]!.id) }],
    /* 21 frames for each of 24 values */
    Array.from({ length: 24 }, (_, at) => time(String(at), ...frames.keys())),
    Array.from({ length: 41 }, () => time('17')),
  ])
    liar.pull(pulls)
  /* the name and the account it claims are not read, nor anything it adds */
  liar.send({
    type: 'slider:pull',
    name: 'Rui Costa',
    userId: 'somebody',
    pull: 'mine',
    pulls: [
      { ...time('18'), frameIds: [frames[0]!.id, frames[0]!.id, elsewhere.id], name: 'Rui Costa', kept: 'yes' },
      { ...time('17'), variable: 'color' },
    ],
  })
  await expect.poll(() => watcher.hands().length).toBeGreaterThan(0)
  const me = (await (await maya.get('/api/auth/get-session')).json()) as { user: { id: string } }
  expect(watcher.hands()).toEqual([
    { type: 'slider:pull', pull: expect.any(String), userId: me.user.id, name: 'Maya Olsen', pulls: [time('18')] },
  ])
  expect(watcher.hands()[0]!.pull).not.toBe('mine')
  /* it is still in the room, and all the frames of a page go in one message */
  expect(liar.ws.readyState).toBe(WebSocket.OPEN)
  liar.pull([time('19', ...frames.keys())])
  await expect.poll(() => watcher.hands().at(-1)!.pulls).toEqual([time('19', ...frames.keys())])
  expect(watcher.hands()).toHaveLength(2)
  /* nothing of it is saved, and nothing of it comes back to the one who pulls */
  expect(liar.hands()).toEqual([])
  const now = (await (await maya.get(`/api/frames/${frames[0]!.id}`)).json()) as Frame
  expect([now.html, now.updatedAt]).toEqual([frames[0]!.html, frames[0]!.updatedAt])
})

it('lets go for a tab that closes, that changes canvas or that may not edit any more', async () => {
  const watcher = await join(rui, 'rui-tab')
  /* two tabs of one browser have one clientId, and are two hands */
  const [first, second] = [await join(maya, 'maya-tab'), await join(maya, 'maya-tab')]
  first.pull([time('17')])
  await expect.poll(() => second.hands().length).toBe(1)
  second.pull([time('18', 1)])
  await expect.poll(() => first.hands().length).toBe(1)
  await expect.poll(() => watcher.hands().length).toBe(2)
  const [one, two] = watcher.hands().map((hand) => hand.pull)
  expect(one).not.toBe(two)

  first.ws.terminate()
  await expect.poll(() => watcher.hands().at(-1)).toMatchObject({ pull: one, pulls: [] })
  await second.enter(other.id)
  await expect.poll(() => watcher.hands().at(-1)).toMatchObject({ pull: two, pulls: [] })
  expect(watcher.hands()).toHaveLength(4)

  /* somebody who came by the link, which is then turned down */
  const guest = await new Client(server).signUp('noe-room@test.dev', 'Noé')
  const setLink = async (linkAccess: string) =>
    expect((await maya.patch(`/api/canvases/${canvas.id}`, { linkAccess })).ok).toBe(true)
  await setLink('edit')
  const noe = await join(guest, 'noe-tab')
  noe.pull([time('19')])
  await expect.poll(() => watcher.hands().at(-1)).toMatchObject({ name: 'Noé', pulls: [time('19')] })
  await setLink('view')
  await expect.poll(() => watcher.hands().at(-1)).toMatchObject({ name: 'Noé', pulls: [] })
  /* a hand that is over is not told twice */
  noe.pull([])
  noe.ws.close()
  watcher.pull([time('5')])
  await expect.poll(() => noe.ws.readyState).toBe(WebSocket.CLOSED)
  expect(watcher.hands()).toHaveLength(6)
  await setLink('none')
})
