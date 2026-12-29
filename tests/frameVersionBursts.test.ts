import { Client as McpClient } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as actions from '../server/actions.ts'
import { createComponentFromHtml } from '../server/componentActions.ts'
import * as persist from '../server/db/persist.ts'
import * as agentSteps from '../server/agentSteps.ts'
import * as runFrames from '../server/runFrames.ts'
import { store } from '../server/store.ts'
import type { Canvas, ElementComment, Frame } from '../shared/types.ts'
import { Client } from './harness.ts'
import { editFrame, page, RunBoard } from './runRig.ts'
import { StubModel } from './stubModel.ts'
import { SeparateRig } from './workerRig.ts'

/* The burst rules live in the action layer; persistence is mocked so the
 * test can read which states were filed, in order. The last part is over the
 * real server. */
vi.mock('../server/db/persist.ts', () => ({
  saveFrame: () => {},
  saveCanvas: () => {},
  saveActivity: vi.fn(),
  saveTask: () => {},
  saveFrameVersion: vi.fn(),
  saveComment: () => {},
  saveCommentNow: async () => {},
  commentStored: async () => {},
  saveDecision: () => {},
  saveComponent: () => {},
  saveToken: () => {},
  deleteFrame: () => {},
}))
/* none here, as in every test of the action layer; the last part reads the server's own */
const database = vi.hoisted(() => ({ db: undefined as unknown }))
vi.mock('../server/db/index.ts', () => ({
  get db() {
    return database.db
  },
}))
vi.mock('../server/resident.ts', () => ({ onFeedback: () => {} }))
vi.mock('../server/distill.ts', () => ({ onDecision: () => {} }))

const CANVAS: Canvas = { id: 'c1', name: 'Bursts', ownerId: 'owner-1', createdAt: 0, updatedAt: 0, frames: [] }

/* a big shared wrapper: two different designs that keep it still share well
   over half their text at the start and the end */
const STYLE = `<style>${'body{margin:0;font-family:sans-serif}\n'.repeat(40)}</style>`
const doc = (body: string) => `<!doctype html><html><head>${STYLE}</head><body>${body}</body></html>`

const agent = actions.resolveActor({ name: 'Claude', kind: 'agent' })

function filed(): string[] {
  return vi.mocked(persist.saveFrameVersion).mock.calls.map(([version]) => version.html)
}

describe('frame history bursts', () => {
  beforeEach(() => {
    vi.mocked(persist.saveFrameVersion).mockClear()
    store.init([structuredClone(CANVAS)])
  })

  it('files every explicit replace, however much of the document it keeps', () => {
    const frame = actions.createFrame(CANVAS.id, { name: 'hero', html: doc('<h1>One</h1>') }, agent)!
    actions.updateFrame(frame.id, { html: doc('<h1>Two</h1>') }, agent, { replace: true })
    actions.updateFrame(frame.id, { html: doc('<h1>Three</h1>') }, agent, { replace: true })
    expect(filed()).toEqual([doc('<h1>One</h1>'), doc('<h1>Two</h1>')])
  })

  it('folds a tweak into the burst of the replace it follows', () => {
    const frame = actions.createFrame(CANVAS.id, { name: 'hero', html: doc('<h1>One</h1>') }, agent)!
    actions.updateFrame(frame.id, { html: doc('<h1>Two</h1>') }, agent, { replace: true })
    actions.updateFrame(frame.id, { html: doc('<h1>Two!</h1>') }, agent)
    actions.updateFrame(frame.id, { html: doc('<h1>Two!!</h1>') }, agent)
    expect(filed()).toEqual([doc('<h1>One</h1>')])
  })

  it('opens a burst when another actor takes over, tweak or not', () => {
    const frame = actions.createFrame(CANVAS.id, { name: 'hero', html: doc('<h1>One</h1>') }, agent)!
    const human = actions.resolveActor({ name: 'Vera', kind: 'user' })
    actions.updateFrame(frame.id, { html: doc('<h1>One!</h1>') }, human)
    expect(filed()).toEqual([doc('<h1>One</h1>')])
  })

  it('tags what a resident run replaced with its run id, and never folds two runs into one burst', () => {
    const frame = actions.createFrame(CANVAS.id, { name: 'hero', html: doc('<h1>One</h1>') }, agent)!
    const runA = { ...agent, runId: 'run-a' }
    const runB = { ...agent, runId: 'run-b' }
    actions.updateFrame(frame.id, { html: doc('<h1>One!</h1>') }, runA)
    actions.updateFrame(frame.id, { html: doc('<h1>One!!</h1>') }, runA)
    actions.updateFrame(frame.id, { html: doc('<h1>One!!!</h1>') }, runB)
    const versions = vi.mocked(persist.saveFrameVersion).mock.calls.map(([v]) => [v.html, v.runId])
    expect(versions).toEqual([
      [doc('<h1>One</h1>'), 'run-a'],
      [doc('<h1>One!!</h1>'), 'run-b'],
    ])
  })

  it('tags the run’s activity lines', () => {
    actions.createFrame(CANVAS.id, { name: 'by run', html: doc('<p>x</p>') }, { ...agent, runId: 'run-c' })
    expect(vi.mocked(persist.saveActivity).mock.calls.at(-1)?.[1]).toMatchObject({
      runId: 'run-c',
      frameId: expect.any(String),
    })
  })
})

/* The page before each comment an agent does. What is asked of the database is read here;
 * what it keeps, and what is left after a restart, is in the last part. */
describe('the page before each comment', () => {
  const person = actions.resolveActor({ name: 'Vera', kind: 'user' })
  const other = actions.resolveActor({ name: 'Codex', kind: 'agent' })
  const rows = vi.spyOn(runFrames.runFrameDeps, 'saveBefore')
  const shares = vi.spyOn(runFrames.runFrameDeps, 'shareBefore')

  beforeEach(() => {
    vi.mocked(persist.saveFrameVersion).mockClear()
    rows.mockClear()
    shares.mockClear()
    runFrames._resetRunFrames()
    agentSteps._resetAgentSteps()
    store.init([structuredClone(CANVAS)])
  })
  afterEach(() => {
    vi.useRealTimers()
    /* an open one stays in the hands of its agent, in the next test too */
    for (const { id, resolvedAt } of actions.getComments(CANVAS.id)) if (!resolvedAt) actions.resolveComment(id, 'Vera')
  })

  const h1 = (text: string) => doc(`<h1>${text}</h1>`)
  const draw = (html: string, by = person) => actions.createFrame(CANVAS.id, { name: 'hero', html }, by)!
  const now = (frame: Frame) => store.getFrame(frame.id)!.html

  /** Comments of a person, taken by an agent in this order. */
  async function taken(by: typeof agent, ...texts: string[]): Promise<ElementComment[]> {
    const pageId = store.getCanvas(CANVAS.id)!.pages?.[0]?.id ?? 'page-1'
    const made: ElementComment[] = []
    for (const text of texts)
      made.push((await actions.addCanvasComment(CANVAS.id, { pageId, x: 1, y: 1, text }, 'Vera'))!)
    actions.takeComments(made, { name: by.name })
    return made
  }
  function solve(comment: ElementComment, by = agent) {
    const solved = actions.resolveComment(comment.id, by.name, { user: { id: '', name: 'Vera' }, agent: by })!
    actions.noteSolvedByAgent(solved, { name: by.name })
  }

  /** The "before" that a comment was given in a frame: its HTML, 'made', or undefined. */
  function before(comment: ElementComment, frame: Frame): string | undefined {
    const versions = vi.mocked(persist.saveFrameVersion).mock.calls
    const all = [...versions.flatMap(([, options]) => options?.before ?? []), ...rows.mock.calls.map(([row]) => row)]
    const mine = all.filter((row) => row.runId === comment.id && row.frameId === frame.id)
    expect(mine.length).toBeLessThanOrEqual(1)
    const [row] = mine
    if (!row) return undefined
    expect(row.decision).toBe('kept')
    return row.created ? 'made' : versions.find(([version]) => version.id === row.beforeVersionId)?.[0].html
  }

  it('starts a version for each of three comments done in one minute, and only one', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const frame = draw(h1('One'))
    const [a, b, c] = (await taken(agent, 'Bigger', 'Darker', 'Rounder')) as [
      ElementComment,
      ElementComment,
      ElementComment,
    ]
    for (const [comment, text] of [
      [a, 'Two'],
      [b, 'Three'],
      [c, 'Four'],
    ] as const) {
      vi.setSystemTime(Date.now() + 20_000)
      actions.updateFrame(frame.id, { html: h1(text) }, agent)
      actions.updateFrame(frame.id, { html: h1(`${text}!`) }, agent)
      solve(comment)
    }
    expect([a, b, c].map((comment) => before(comment, frame))).toEqual([h1('One'), h1('Two!'), h1('Three!')])
    expect(filed()).toEqual([h1('One'), h1('Two!'), h1('Three!')])
    expect(shares).not.toHaveBeenCalled()
  })

  it('has in it what somebody wrote after the agent took the comment', async () => {
    const frame = draw(h1('One'))
    const [a] = (await taken(agent, 'Bigger')) as [ElementComment]
    actions.updateFrame(frame.id, { html: h1('One, by hand') }, person)
    actions.updateFrame(frame.id, { html: h1('Two') }, agent)
    actions.updateFrame(frame.id, { html: h1('Two, by hand') }, person)
    actions.updateFrame(frame.id, { html: h1('Three') }, agent)
    expect(before(a, frame)).toBe(h1('One, by hand'))
  })

  it('gives each of two agents its own, their writes one between the other in one frame', async () => {
    const frame = draw(h1('One'))
    const [a] = (await taken(agent, 'Bigger')) as [ElementComment]
    const [b] = (await taken(other, 'Darker')) as [ElementComment]
    actions.updateFrame(frame.id, { html: h1('Claude 1') }, agent)
    actions.updateFrame(frame.id, { html: h1('Codex 1') }, other)
    actions.updateFrame(frame.id, { html: h1('Claude 2') }, agent)
    actions.updateFrame(frame.id, { html: h1('Codex 2') }, other)
    expect([before(a, frame), before(b, frame)]).toEqual([h1('One'), h1('Claude 1')])
  })

  it('takes the page from before a drawing in pieces, also when the next comment begins inside it', async () => {
    const frame = draw(h1('One'))
    const [a, b] = (await taken(agent, 'Bigger', 'Darker')) as [ElementComment, ElementComment]
    actions.appendFrameHtml(frame.id, doc('<p>first'), agent, { start: true })
    actions.appendFrameHtml(frame.id, ' second', agent)
    solve(a)
    actions.appendFrameHtml(frame.id, ' third</p>', agent, { done: true })
    solve(b)
    expect([before(a, frame), before(b, frame)]).toEqual([h1('One'), h1('One')])
    expect(filed()).toEqual([h1('One')])
  })

  it('never takes a page that a drawing left half done', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const frame = draw(h1('One'))
    const [a, b, c] = (await taken(agent, 'Bigger', 'Darker', 'Rounder')) as [
      ElementComment,
      ElementComment,
      ElementComment,
    ]
    actions.appendFrameHtml(frame.id, '<p>half', agent, { start: true })
    actions.failComment(a.id, 'The model stopped.')
    vi.setSystemTime(Date.now() + 60_000)
    /* the end of the drawing is no write for the comment the agent is on by then */
    actions.expireIdleStreams()
    expect(before(b, frame)).toBeUndefined()
    actions.updateFrame(frame.id, { html: h1('Two') }, agent, { replace: true })
    solve(b)
    actions.updateFrame(frame.id, { html: h1('Three') }, agent, { replace: true })
    expect([a, b, c].map((comment) => before(comment, frame))).toEqual([h1('One'), h1('One'), h1('Two')])
  })

  it('keeps the size, and nothing for a move', async () => {
    const frame = draw(h1('One'))
    const [a, b] = (await taken(agent, 'Wider', 'Lower')) as [ElementComment, ElementComment]
    const { width } = frame
    actions.updateFrame(frame.id, { width: width + 100 }, agent)
    expect(vi.mocked(persist.saveFrameVersion).mock.calls[0]?.[0]).toMatchObject({ width, html: h1('One') })
    expect(before(a, frame)).toBe(h1('One'))
    solve(a)
    actions.updateFrame(frame.id, { x: 900 }, agent)
    expect(before(b, frame)).toBeUndefined()
  })

  it('keeps the frame that the agent wrote, and none that a component changed by itself', async () => {
    const def = createComponentFromHtml(CANVAS.id, { name: 'Card', html: '<div class="card">x</div>' }, person)
    const main = store.getFrame(def.mainFrameId!)!
    const used = draw(doc('<doop-use component="Card"></doop-use>'))
    expect(now(used)).toContain('class="card"')
    const [mainBefore, usedBefore] = [now(main), now(used)]
    const [a] = (await taken(agent, 'Rounder')) as [ElementComment]
    actions.updateFrame(main.id, { html: mainBefore.replace('>x<', '>y<') }, agent)
    expect(now(used)).not.toBe(usedBefore)
    expect([before(a, main), before(a, used)]).toEqual([mainBefore, undefined])
    /* what puts the main back brings the others back with it */
    const version = vi.mocked(persist.saveFrameVersion).mock.calls.find(([v]) => v.frameId === main.id)![0]
    actions.applyFrameVersion(version, person)
    expect(now(used)).toContain('>x<')
  })

  it('takes the finished page when a drawing that went quiet goes on for the next comment', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const frame = draw(h1('One'))
    const [a, b] = (await taken(agent, 'Bigger', 'Darker')) as [ElementComment, ElementComment]
    actions.appendFrameHtml(frame.id, doc('<p>half'), agent, { start: true })
    solve(a)
    vi.setSystemTime(Date.now() + 60_000)
    actions.expireIdleStreams()
    /* no `start`: the agent goes on with the drawing it left */
    actions.appendFrameHtml(frame.id, ' more</p>', agent)
    expect([before(a, frame), before(b, frame)]).toEqual([h1('One'), h1('One')])
  })

  describe('with nothing written for a comment', () => {
    const doer = { name: agent.name }
    const does = (run: () => unknown, by = doer, canvas: string | undefined = CANVAS.id) =>
      agentSteps.acting(canvas, by, async () => run())

    /** One comment done in a frame, then a second one with only `between` before it. */
    async function solvedAfter(between: (frame: Frame) => unknown) {
      const frame = draw(h1('One'))
      const [a, b] = (await taken(agent, 'Bigger', 'Darker')) as [ElementComment, ElementComment]
      await does(() => actions.updateFrame(frame.id, { html: h1('Two') }, agent))
      solve(a)
      await between(frame)
      solve(b)
      await runFrames.beforesKept()
      return { a, b, frame }
    }

    it('gives it the one of the comment before, with what kept its design since', async () => {
      const changed = draw(h1('Changed'))
      const { a, b, frame } = await solvedAfter((one) => {
        /* a move by a person is no change of a design, a new size is */
        actions.updateFrame(one.id, { x: 900 }, person)
        actions.updateFrame(changed.id, { width: 500 }, person)
      })
      expect(shares).toHaveBeenCalledExactlyOnceWith(a.id, b.id, new Set([frame.id]), expect.any(Number))
    })

    it('says that no frame kept its design once somebody changed the tokens', async () => {
      const { a, b } = await solvedAfter(() =>
        actions.createTokens(CANVAS.id, [{ name: 'accent', type: 'color', value: '#123456' }], person),
      )
      expect(shares).toHaveBeenCalledExactlyOnceWith(a.id, b.id, new Set(), expect.any(Number))
    })

    it.each<[string, (frame: Frame) => unknown]>([
      ['the agent moved a frame', (frame) => does(() => actions.updateFrame(frame.id, { x: 900 }, agent))],
      ['it did something that no canvas was named for', () => does(() => {}, doer, undefined)],
      ['an agent of that account that gave no name did something', () => does(() => {}, { name: undefined as never })],
      ['a call of it has not answered yet', () => void does(() => new Promise(() => {}))],
      ['the server started again', () => agentSteps._resetAgentSteps()],
      [
        'the comment before was opened again',
        () => {
          const [last] = actions.getComments(CANVAS.id).filter((c) => c.resolvedAt)
          delete last!.resolvedAt
        },
      ],
    ])('gives it none when %s', async (_, between) => {
      await solvedAfter(between)
      expect(shares).not.toHaveBeenCalled()
    })

    it('does not count what another agent did, nor its comment', async () => {
      const { a, b } = await solvedAfter(async () => {
        const [c] = (await taken(other, 'Rounder')) as [ElementComment]
        await does(() => {}, { name: other.name })
        solve(c, other)
      })
      expect(shares.mock.calls.map(([from, to]) => [from, to])).toEqual([[a.id, b.id]])
    })
  })

  it('counts every tool but those that read, check or speak', () => {
    expect(
      ['update_frame', 'update_instances', 'delete_frame', 'set_guidelines', 'commit_frame_rewrite'].map((tool) =>
        agentSteps.mayChangeCanvas(tool, false),
      ),
    ).toEqual([true, true, true, true, true])
    expect(agentSteps.mayChangeCanvas('a_new_tool', undefined)).toBe(true)
    expect(agentSteps.mayChangeCanvas('get_canvas', true)).toBe(false)
    expect(
      ['set_status', 'reply_to_comment', 'get_review', 'screenshot_frame'].map((tool) =>
        agentSteps.mayChangeCanvas(tool, false),
      ),
    ).toEqual([false, false, false, false])
  })
})

const AGENT = 'Claude Code'

/* An outside agent over MCP and a person over HTTP, on one real server. The database is
 * read by the function that the next issue reads it with, in this process. */
describe.each(['inline', 'separate'])('the page before each comment, on a real server, %s', (mode) => {
  const vera = 'Vera'
  let rig: SeparateRig
  let stub: StubModel
  let client: Client
  let board: RunBoard
  let secret: string
  let mcp: McpClient
  let real: typeof persist

  const connect = async () => {
    mcp = new McpClient({ name: 'before-comment', version: '1.0.0' })
    const headers = { Authorization: `Bearer ${secret}` }
    await mcp.connect(new StreamableHTTPClientTransport(new URL('/mcp', rig.web.base), { requestInit: { headers } }))
  }

  beforeAll(async () => {
    ;[rig, stub] = await Promise.all([SeparateRig.start({ DOOP_AGENT_RUNNER: mode }), StubModel.start()])
    client = await new Client(rig.web).signUp('vera@test.dev', vera)
    await stub.connect(client)
    secret = (await (await client.post('/api/agent-keys', { name: 'Outside' })).json()).secret
    await connect()
    const [{ drizzle }, schema] = await Promise.all([
      import('drizzle-orm/node-postgres'),
      import('../server/db/schema.ts'),
    ])
    database.db = drizzle(rig.pg.url, { schema })
    real = await vi.importActual<typeof persist>('../server/db/persist.ts')
  }, 120_000)

  afterAll(async () => {
    const pool = (database.db as { $client: { end(): Promise<void> } } | undefined)?.$client
    database.db = undefined
    await pool?.end()
    await stub?.stop()
    await rig?.stop()
  })

  beforeEach(async () => {
    board = await RunBoard.open(client)
  })

  async function call(name: string, args: Record<string, unknown>): Promise<string> {
    const result = (await mcp.callTool({ name, arguments: { agent_name: AGENT, ...args } })) as {
      isError?: boolean
      content: { text?: string }[]
    }
    const text = result.content.map((block) => block.text ?? '').join('\n')
    if (result.isError) throw new Error(`${name}: ${text}`)
    return text
  }
  const edit = (frame: Frame, find: string, replace: string) =>
    call('edit_frame_html', { frame_id: frame.id, old_str: find, new_str: replace })
  const solve = (comment: ElementComment) =>
    call('resolve_comment', { canvas_id: board.canvasId, comment_id: comment.id })
  const byHand = async (frame: Frame, title: string) =>
    expect((await client.patch(`/api/frames/${frame.id}`, { html: page(title) })).status).toBe(200)

  async function comments(...texts: string[]): Promise<ElementComment[]> {
    const made: ElementComment[] = []
    for (const text of texts) made.push(await board.comment(text))
    return made
  }
  const take = (made: ElementComment[]) =>
    call('get_review', {
      canvas_id: board.canvasId,
      comment_ids: made.map((c) => c.id),
      claim: true,
      include_images: false,
    })

  /** By the name of each frame: its HTML before the comment, 'made', or 'lost'. */
  async function before(comment: ElementComment): Promise<Record<string, string>> {
    const found = await real.pageBefore(comment.id)
    const read = found.map(async ({ frameId, name, created, versionId }) => {
      if (created) return [name, 'made']
      const version = versionId ? await real.getFrameVersion(frameId, versionId) : undefined
      return [name, version?.html ?? 'lost']
    })
    return Object.fromEntries(await Promise.all(read)) as Record<string, string>
  }

  it('keeps three, one shared, two frames and one made, through a crash right after the answer', async () => {
    const hero = await board.addFrame('Hero')
    const about = await board.addFrame('About')
    const all = await comments('Bigger', 'Darker', 'Rounder', 'The same', 'A price page', 'Its title')
    const [bigger, darker, rounder, same, price, title] = all as [
      ElementComment,
      ElementComment,
      ElementComment,
      ElementComment,
      ElementComment,
      ElementComment,
    ]
    await take(all)
    await byHand(hero, 'Hero, by hand')
    await edit(hero, '<h1>Hero, by hand', '<h1>Bigger')
    await edit(about, '<h1>About', '<h1>Bigger about')
    await solve(bigger)
    await edit(hero, '<h1>Bigger', '<h1>Darker')
    await solve(darker)
    await byHand(hero, 'Darker, by hand')
    await edit(hero, '<h1>Darker, by hand', '<h1>Rounder')
    await solve(rounder)
    await solve(same)
    const made = await call('create_frame', { canvas_id: board.canvasId, name: 'Price', html: page('Price') })
    await solve(price)
    const priceFrame = (await board.frames()).find((frame) => frame.name === 'Price')!
    expect(made).toContain(priceFrame.id)
    await edit(priceFrame, '<h1>Price', '<h1>Prices')
    /* not solved yet, and the process gets no time to write anything more */
    await rig.web.crash()

    const expected = [
      { Hero: page('Hero, by hand'), About: page('About') },
      { Hero: expect.stringContaining('<h1>Bigger') as string },
      { Hero: page('Darker, by hand') },
      { Hero: page('Darker, by hand') },
      { Price: 'made' },
      { Price: page('Price') },
    ]
    expect(await Promise.all(all.map(before))).toEqual(expected)
    await rig.startWeb()
    await connect()
    expect(await Promise.all(all.map(before))).toEqual(expected)

    /* one version in the history for each comment, beside those of the person */
    const versions = await board.versions(hero.id)
    expect(versions).toHaveLength(5)
    /* nothing to review, for the room or for any run */
    const room = await client.room(board.canvasId)
    room.close()
    expect(room.messages.find((m) => m.type === 'init')?.pendingFrames).toEqual({})
    expect((await board.runs()).map((run) => run.state)).not.toContain('needs_review')
    expect((await client.get(`/api/runs/${title.id}/frames`)).status).toBe(404)

    /* asked again after the restart, it has the first one still */
    await take([title])
    await call('set_frame_html', { frame_id: priceFrame.id, html: page('All prices') })
    await solve(title)
    expect(await before(title)).toEqual({ Price: page('Price') })
  }, 90_000)

  it('has none when nothing was written, when somebody changed the frame between two, or for a person', async () => {
    const hero = await board.addFrame('Hero')
    const all = await comments('Nothing', 'Bigger', 'After a hand', 'By a person')
    const [nothing, bigger, after, person] = all as [ElementComment, ElementComment, ElementComment, ElementComment]
    await take(all)
    await solve(nothing)
    await edit(hero, '<h1>Hero', '<h1>Bigger')
    await solve(bigger)
    await byHand(hero, 'By hand')
    await solve(after)
    await edit(hero, '<h1>By hand', '<h1>More')
    expect(await before(person)).toEqual({ Hero: page('By hand') })
    expect((await client.post(`/api/comments/${person.id}/resolve`)).status).toBe(200)
    await vi.waitFor(async () => expect(await before(person)).toEqual({}))
    expect(await Promise.all([nothing, bigger, after].map(before))).toEqual([{}, { Hero: page('Hero') }, {}])
  }, 30_000)

  it('has none when the agent only moved a frame or changed a component for it, and shares after words alone', async () => {
    const hero = await board.addFrame('Hero')
    const all = await comments('Bigger', 'Lower', 'Its sizes', 'Darker', 'The same')
    const [bigger, lower, sizes, darker, same] = all as [
      ElementComment,
      ElementComment,
      ElementComment,
      ElementComment,
      ElementComment,
    ]
    await call('create_component', { canvas_id: board.canvasId, name: 'Card', html: '<div class="card">x</div>' })
    await take(all)
    await edit(hero, '<h1>Hero', '<h1>Bigger')
    await solve(bigger)
    await call('update_frame', { frame_id: hero.id, x: 2400 })
    await solve(lower)
    await call('update_component', { component: 'Card', canvas_id: board.canvasId, description: 'A card.' })
    await solve(sizes)
    await edit(hero, '<h1>Bigger', '<h1>Darker')
    await solve(darker)
    await call('set_status', { canvas_id: board.canvasId, status: 'Looking once more' })
    await call('get_canvas', { canvas_id: board.canvasId })
    await call('reply_to_comment', { canvas_id: board.canvasId, comment_id: same.id, text: 'Done with the other.' })
    await solve(same)
    const [first, , , fourth, fifth] = await Promise.all(all.map(before))
    expect(first).toEqual({ Hero: page('Hero') })
    expect(await Promise.all([lower, sizes].map(before))).toEqual([{}, {}])
    expect(Object.keys(fourth!)).toEqual(['Hero'])
    expect(fourth!.Hero).toContain('<h1>Bigger')
    expect(fifth).toEqual(fourth)
  }, 30_000)

  it('starts a new one after the comment was put back, and says which one is lost', async () => {
    const [hero, about] = [await board.addFrame('Hero'), await board.addFrame('About')]
    const [bigger] = (await comments('Bigger')) as [ElementComment]
    await take([bigger])
    await edit(hero, '<h1>Hero', '<h1>Bigger')
    await edit(about, '<h1>About', '<h1>Bigger')
    await solve(bigger)
    const reopen = (decision: string) =>
      rig.pg.query(`update run_frames set decision = $1 where run_id = $2 and frame_id = $3`, [
        decision,
        bigger.id,
        hero.id,
      ])
    await reopen('reverted')
    expect((await real.pageBefore(bigger.id)).map((one) => [one.name, one.isPutBack])).toEqual([
      ['Hero', true],
      ['About', false],
    ])
    await byHand(hero, 'By hand')
    const row = {
      runId: bigger.id,
      canvasId: board.canvasId,
      name: 'Hero',
      frameId: hero.id,
      beforeVersionId: (await board.versions(hero.id))[0]!.id,
      decision: 'kept',
      touchedAt: Date.now() + 1000,
    }
    await real.saveBefore(row)
    /* a second one changes nothing: the first stays */
    await real.saveBefore({ ...row, beforeVersionId: 'another', touchedAt: Date.now() + 2000 })
    expect((await before(bigger)).Hero).toContain('<h1>Bigger')
    /* the versions of a deleted frame go with it */
    await client.delete(`/api/frames/${about.id}`)
    await vi.waitFor(async () => expect((await before(bigger)).About).toBe('lost'))
    await client.delete(`/api/canvases/${board.canvasId}`)
    await vi.waitFor(async () =>
      expect(await rig.pg.query('select 1 from run_frames where canvas_id = $1', [board.canvasId])).toEqual([]),
    )
  }, 30_000)

  it('keeps those of Diazo, in the database as its run ends, and shows no frame to review', async () => {
    const hero = await board.addFrame('Hero')
    const all = await comments('Bigger', 'Darker', 'The same')
    const told = (kickoff: string) => all.map(({ id }) => id).filter((id) => kickoff.includes(id))
    stub.says(({ since, kickoff }) => {
      if (since.length) return { text: 'All three are done.' }
      const closes = (id = '') => [
        { name: 'reply_to_comment', args: { comment_id: id, text: 'Done.' } },
        { name: 'resolve_comment', args: { comment_id: id } },
      ]
      const [bigger, darker, same] = told(kickoff)
      return {
        calls: [
          editFrame(hero.id, '<h1>Hero', '<h1>Bigger'),
          ...closes(bigger),
          editFrame(hero.id, '<h1>Bigger', '<h1>Darker'),
          ...closes(darker),
          { name: 'inspect_frame', args: { frame_id: hero.id } },
          ...closes(same),
        ],
      }
    })
    if (mode === 'separate') await rig.startWorker()
    const ask = { agent: 'Diazo', commentIds: all.map((c) => c.id) }
    expect((await client.post(`/api/canvases/${board.canvasId}/asks`, ask)).status).toBe(200)
    const run = await board.runWhere((r) => r.kind === 'review' && r.state === 'done', 'the three to be done')
    expect((await board.review(run.id)).frames).toEqual([])
    await rig.web.crash()
    const found = await Promise.all(all.map(before))
    expect(found).toEqual([
      { Hero: page('Hero') },
      { Hero: expect.stringContaining('<h1>Bigger') as string },
      { Hero: expect.stringContaining('<h1>Bigger') as string },
    ])
    await rig.startWeb()
    expect(await Promise.all(all.map(before))).toEqual(found)
  }, 60_000)
})
