import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, startServer, until, type Server } from './harness.ts'
import { RUN_ENV, RunBoard } from './runRig.ts'
import { StubModel, type StubTurn } from './stubModel.ts'
import { canvasImageHtml } from '../shared/canvasImage.ts'
import type { AskContext } from '../shared/askContext.ts'
import type { ChatMessage, Frame } from '../shared/types.ts'

/**
 * What an ask points at, on the REAL server (docs/runs.md, What an ask
 * carries): checked against the canvas as it comes in, kept with the line
 * through a restart, and in the request the model gets (./stubModel.ts).
 */

const env = { ...RUN_ENV, RESIDENT_TASK_LIMIT: '25' }

let server: Server
let owner: Client
let stub: StubModel
let board: RunBoard
let elsewhere: RunBoard
let hero: Frame
let photo: Frame

/** An image on the canvas, as the composer attaches one. */
async function attachImage(name: string): Promise<Frame> {
  const png = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#2e64f5' } })
    .png()
    .toBuffer()
  const uploaded = await owner.req(`/api/canvases/${board.canvasId}/assets`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/png' },
    body: new Uint8Array(png),
  })
  const { url } = (await uploaded.json()) as { url: string }
  const res = await owner.post(`/api/canvases/${board.canvasId}/frames`, {
    name,
    width: 64,
    height: 48,
    html: canvasImageHtml(url, name),
  })
  return (await res.json()) as Frame
}

beforeAll(async () => {
  stub = await StubModel.start()
  server = await startServer(env)
  owner = await new Client(server).signUp('ask-context@test.dev', 'Owner')
  await stub.connect(owner, { vision: true })
  board = await RunBoard.open(owner, 'What an ask points at')
  elsewhere = await RunBoard.open(owner, 'Another canvas')
  hero = await board.addFrame('Hero')
  photo = await attachImage('Mood photo')
}, 70_000)

afterAll(async () => {
  server?.stop()
  await stub?.stop()
})

const pageId = async () =>
  ((await (await owner.get(`/api/canvases/${board.canvasId}`)).json()) as { pages?: { id: string }[] }).pages?.[0]
    ?.id ?? ''

/** Ask with this context and give back the first request the model got. */
async function firstTurn(text: string, context: Parameters<RunBoard['ask']>[2]): Promise<StubTurn> {
  stub.says(() => ({ text: 'Seen.' }))
  stub.turns.length = 0
  await board.runOf(await board.ask(text, undefined, context), 'done')
  return stub.turns[0]!
}

describe('a context the server refuses', () => {
  it('names a frame of another canvas or a missing one, and nothing is kept or spent', async () => {
    const foreign = await elsewhere.addFrame('Foreign')
    const before = (await board.chat()).length
    const refused = async (context: unknown) => {
      const res = await owner.post(`/api/canvases/${board.canvasId}/chat`, { text: 'Look at this', context })
      return { status: res.status, body: (await res.json()) as { error: string; missing?: string[] } }
    }
    for (const context of [
      { frames: [hero.id, foreign.id] },
      { attachments: [foreign.id] },
      { element: { frameId: foreign.id, selector: 'h1' } },
    ])
      expect(await refused(context)).toEqual({
        status: 400,
        body: { error: `not on this canvas: frame ${foreign.id}`, missing: [foreign.id] },
      })
    expect(await refused({ frames: ['gone'] })).toMatchObject({ status: 400, body: { missing: ['gone'] } })
    expect(await refused({ pages: ['gone'] })).toMatchObject({ status: 400, body: { missing: ['gone'] } })
    expect(await refused({ attachments: Array.from({ length: 5 }, (_, i) => `f${i}`) })).toEqual({
      status: 400,
      body: { error: 'an ask carries at most 4 attachments' },
    })
    /* an element known by its id, and deleted since */
    const element = { frameId: hero.id, selector: '[data-doop-id="abc123"]' }
    expect(await refused({ element })).toMatchObject({ status: 400, body: { missing: [element.selector] } })
    expect(await refused('the hero')).toMatchObject({ status: 400 })
    expect(await board.chat()).toHaveLength(before)
    expect(await board.runs()).toEqual([])
  })

  it('spends no task of a person who is counted', async () => {
    const guest = await new Client(server).signUp('ask-context-metered@test.dev', 'Metered')
    await owner.patch(`/api/canvases/${board.canvasId}`, { linkAccess: 'edit' })
    const used = async () => ((await (await guest.get('/api/agent-allowance')).json()) as { used: number }).used
    const ask = (frame: string) => board.as(guest).say('Look at this', undefined, { frames: [frame] })
    expect((await ask('gone')).status).toBe(400)
    expect(await used()).toBe(0)
    expect((await ask(hero.id)).status).toBe(200)
    expect(await used()).toBe(1)
  })
})

describe('a context the server takes', () => {
  it('comes back with the line, over REST and in the room, and survives a restart', async () => {
    stub.says(() => ({ text: 'Seen.' }))
    const room = await owner.room(board.canvasId)
    const page = await pageId()
    const ask = await board.ask('Make the title shorter', undefined, {
      frames: [hero.id],
      element: { frameId: hero.id, selector: 'body > main > h1' },
      pages: page ? [page] : [],
      attachments: [photo.id],
    })
    const context: AskContext = {
      frames: [{ id: hero.id, name: 'Hero' }],
      element: { frameId: hero.id, selector: 'body > main > h1', label: 'Hero' },
      ...(page ? { pages: [{ id: page, name: expect.any(String) as string }] } : {}),
      attachments: [{ id: photo.id, name: 'Mood photo' }],
    }
    expect(ask.context).toEqual(context)
    const heard = await until(
      () => room.messages.find((m) => m.type === 'chat' && (m.message as ChatMessage).id === ask.id),
      'the room to hear the ask',
    )
    expect((heard.message as ChatMessage).context).toEqual(context)
    room.close()
    /* the run is about the frames the person pointed at from the start */
    expect((await board.runOf(ask, 'done')).frameIds).toEqual([hero.id, photo.id])

    await new Promise((resolve) => setTimeout(resolve, 600))
    await server.crash()
    server = await startServer(env, server.dataDir)
    expect((await board.chat()).find((m) => m.id === ask.id)?.context).toEqual(context)
  }, 40_000)

  it('is told to the model: names, sizes, page, the element and its HTML, and the image itself', async () => {
    const turn = await firstTurn('Make the title shorter', {
      frames: [hero.id],
      element: { frameId: hero.id, selector: 'body > main > h1' },
      attachments: [photo.id],
    })
    expect(turn.kickoff).toMatch(new RegExp(`frame ${hero.id} \\("Hero", 800×600, page "[^"]+"\\)`))
    expect(turn.kickoff).toContain('the element "Hero", `body > main > h1`')
    expect(turn.kickoff).toContain('its HTML: <h1>Hero</h1>')
    expect(turn.kickoff).toContain(`Attached reference image "Mood photo" (frame ${photo.id}):`)
    expect(turn.images).toHaveLength(1)
    const [header, data = ''] = turn.images[0]!.split(',')
    expect(header).toBe('data:image/jpeg;base64')
    expect(await sharp(Buffer.from(data, 'base64')).metadata()).toMatchObject({ width: 64, height: 48 })
  })

  it('reaches a model that reads text only in words', async () => {
    const reader = await new Client(server).signUp('ask-context-reader@test.dev', 'Reader')
    await stub.connect(reader)
    await owner.patch(`/api/canvases/${board.canvasId}`, { linkAccess: 'edit' })
    stub.says(() => ({ text: 'Seen.' }))
    stub.turns.length = 0
    await board.runOf(await board.as(reader).ask('Like this', undefined, { attachments: [photo.id] }), 'done')
    expect(stub.turns[0]?.images).toEqual([])
    expect(stub.turns[0]?.kickoff).toContain('You cannot view the attached images')
  })

  it('comes with an answer too, through the route and as a reply in the thread', async () => {
    const answers = [
      (runId: string, _: string, context: unknown) =>
        owner.post(`/api/runs/${runId}/answer`, { text: 'This one', context }),
      (_: string, thread: string, context: { frames: string[] }) => board.say('This one', thread, context),
    ]
    for (const answer of answers) {
      stub.says((turn) =>
        turn.kickoff.includes('answered: "This one"')
          ? { text: 'Seen.' }
          : { calls: [{ name: 'ask_in_chat', args: { question: 'Which frame?' } }] },
      )
      stub.turns.length = 0
      const ask = await board.ask('Which is best?')
      const waiting = await board.runOf(ask, 'needs_input')
      expect((await answer(waiting.id, ask.id, { frames: ['gone'] })).status).toBe(400)
      expect((await answer(waiting.id, ask.id, { frames: [hero.id] })).status).toBe(200)
      await board.runOf(ask, 'done')
      expect(stub.turns.at(-1)?.kickoff).toContain(
        `Owner answered: "This one", pointing at frame ${hero.id} ("Hero", 800×600`,
      )
      const { events } = await board.run(waiting.id)
      expect(events.find((e) => e.type === 'answer')?.payload).toMatchObject({
        context: { frames: [{ id: hero.id, name: 'Hero' }] },
      })
    }
  })
})
