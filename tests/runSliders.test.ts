import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Client, startServer, until, type Server } from './harness.ts'
import { editFrame, isChatTurn, RUN_ENV, RunBoard, startDesign } from './runRig.ts'
import { StubModel, type StubReply, type StubTurn } from './stubModel.ts'
import { MAX_SLIDERS, readSliders } from '../shared/sliders.ts'
import type { RunSlidersPayload } from '../shared/runs.ts'
import type { Frame } from '../shared/types.ts'

/**
 * Which sliders a run put in a frame, on the REAL server with a stub model (docs/runs.md,
 * Events): the run says them itself, at the write and before the room has the frame, so that
 * whoever asked for one knows whose it is, also when their page was closed all along.
 */

let server: Server
let owner: Client
let stub: StubModel
let board: RunBoard
let frame: Frame

const slider = (name: string, value: number | string = 4) =>
  `<style data-doop-slider="${name}" data-min="0" data-max="9" data-step="1">:root{--${name.toLowerCase()}:${value}}</style>`
const lake = (...names: string[]) =>
  `<!doctype html><html><head><title>Lake</title>${names.map((name) => slider(name)).join('')}</head><body><h1>Lake</h1></body></html>`

beforeAll(async () => {
  stub = await StubModel.start()
  server = await startServer(RUN_ENV)
  owner = await new Client(server).signUp('sliders-owner@test.dev', 'Owner')
  await stub.connect(owner)
}, 70_000)
afterAll(async () => {
  server?.stop()
  await stub?.stop()
})
const add = async (name: string, html: string) =>
  (await (
    await owner.post(`/api/canvases/${board.canvasId}/frames`, { name, width: 800, height: 600, html })
  ).json()) as Frame
beforeEach(async () => {
  board = await RunBoard.open(owner, 'Sliders')
  frame = await add('Lake', lake('Water'))
})

/** The agent makes these calls one after the other, then says it is done. */
function draws(...calls: NonNullable<StubReply['calls']>) {
  stub.says((turn: StubTurn) => {
    if (isChatTurn(turn)) return { calls: [startDesign('Add a slider', [frame.id])] }
    const made = turn.since.filter((said) => /^\w+\(/.test(said)).length
    return calls[made] ? { calls: [calls[made]] } : { text: 'Done.' }
  })
}
const adds = (...names: string[]) =>
  editFrame(frame.id, '</head>', `${names.map((name) => slider(name)).join('')}</head>`)

async function ended() {
  const line = await board.ask('A slider for birds.', undefined, { frames: [frame.id] })
  const run = await board.runOf(line, 'done', 'needs_review', 'failed')
  const { events } = await board.run(run.id)
  return events.flatMap((event): RunSlidersPayload[] => (event.type === 'sliders' ? [event.payload] : []))
}

describe('the sliders that a run put in a frame', { timeout: 30_000 }, () => {
  it('are those that were not there, told before the room has the frame', async () => {
    const room = await owner.room(board.canvasId)
    draws(adds('Birds'))
    expect(await ended()).toEqual([{ frameId: frame.id, added: ['--birds'], skipped: [] }])
    const at = (match: (text: string) => boolean) => room.messages.findIndex((one) => match(JSON.stringify(one)))
    await until(() => at((text) => text.includes('"frame:updated"') && text.includes('--birds')) >= 0, 'the frame')
    const told = at((text) => text.includes('"type":"sliders"'))
    expect(told).toBeGreaterThanOrEqual(0)
    expect(told).toBeLessThan(at((text) => text.includes('"frame:updated"') && text.includes('--birds')))
    room.close()
  })

  it('are told once for a frame that is written again in pieces', async () => {
    const [head, body] = lake('Water', 'Birds').split('<body>')
    const piece = (chunk: string) => ({ name: 'append_frame_rewrite', args: { frame_id: frame.id, chunk } })
    draws({ name: 'begin_frame_rewrite', args: { frame_id: frame.id } }, piece(`${head}<body>`), piece(body!), {
      name: 'commit_frame_rewrite',
      args: { frame_id: frame.id },
    })
    expect(await ended()).toEqual([{ frameId: frame.id, added: ['--birds'], skipped: [] }])
  })

  it('are of the run that made them, when two were asked for at once', async () => {
    stub.says((turn) => {
      if (isChatTurn(turn)) {
        /* both may be read in one turn: each is handed over by its own id */
        const open = [...turn.kickoff.matchAll(/A slider for (\w+)\./g)].map(([, name]) => name!)
        const ids = [...new Set(open)].map((name) => asked[name])
        const calls = ids.filter(Boolean).map((id) => ({
          name: 'start_design',
          args: { brief: 'Add a slider', frame_ids: [frame.id], message_id: id },
        }))
        return { calls }
      }
      const name = /yours to draw now:\n.*A slider for (\w+)\./.exec(turn.kickoff)![1]!
      return turn.since.length ? { text: 'Done.' } : { calls: [adds(name)] }
    })
    const asked: Record<string, string> = {}
    const lines = await Promise.all(
      ['Birds', 'Clouds'].map(async (name) => {
        const id = `ask${name}${Date.now()}`
        asked[name] = id
        await owner.post(`/api/canvases/${board.canvasId}/chat`, {
          ...{ id, text: `A slider for ${name}.`, context: { frames: [frame.id] } },
        })
        return { id }
      }),
    )
    const added = await Promise.all(
      lines.map(async (line) => {
        const { id } = await board.runOf(line, 'done', 'needs_review', 'failed')
        const { events } = await board.run(id)
        return events.flatMap((event) => (event.type === 'sliders' ? event.payload.added : []))
      }),
    )
    expect(added).toEqual([['--birds'], ['--clouds']])
  })

  it('are none for a value that moves, for a text that changes, and for what a person adds meanwhile', async () => {
    let added = false
    stub.says(async (turn) => {
      if (isChatTurn(turn)) return { calls: [startDesign('Add a slider', [frame.id])] }
      if (turn.since.length) return { text: 'Done.' }
      const now = (await board.frame(frame.id))!
      const html = now.html.replace('</head>', `${slider('Mist')}</head>`)
      added = (await owner.req(`/api/frames/${frame.id}`, { method: 'PATCH', body: JSON.stringify({ html }) })).ok
      return { calls: [editFrame(frame.id, '<h1>Lake</h1>', '<h1>The lake</h1>')] }
    })
    expect(await ended()).toEqual([])
    expect(added).toBe(true)
    expect(readSliders((await board.frame(frame.id))!.html).sliders.map(({ name }) => name)).toEqual(['Water', 'Mist'])
  })

  it('are the new one, also when the same write wanted a value that a person had set', async () => {
    const { user } = (await (await owner.get('/api/auth/get-session')).json()) as { user: { id: string } }
    const set = (value: number) => slider('Water', value).replace(' data-min', ` data-set-by="${user.id}" data-min`)
    frame = await add('Set', lake().replace('</head>', `${set(7)}</head>`))
    const html = lake('Birds').replace(
      '</head>',
      `${slider('Water', 2).replace(' data-min', ' data-why="Low tide" data-min')}</head>`,
    )
    draws({ name: 'set_frame_html', args: { frame_id: frame.id, html } })
    expect(await ended()).toEqual([{ frameId: frame.id, added: ['--birds'], skipped: [] }])
    expect(readSliders((await board.frame(frame.id))!.html).sliders).toMatchObject([
      { name: 'Birds', setBy: null },
      { name: 'Water', text: '7', setBy: user.id, ask: { text: '2', why: 'Low tide' } },
    ])
  })

  it('name the ones that nobody can pull, and say when the frame is full', async () => {
    draws(editFrame(frame.id, '</head>', `${slider('Birds', 'many')}</head>`))
    expect(await ended()).toEqual([{ frameId: frame.id, added: [], skipped: ['Birds'] }])
    frame = await add('Full', lake(...Array.from({ length: MAX_SLIDERS }, (_, at) => `S${at}`)))
    draws(adds('Birds'))
    expect(await ended()).toEqual([{ frameId: frame.id, added: [], skipped: ['Birds'], isFull: true }])
  })
})
