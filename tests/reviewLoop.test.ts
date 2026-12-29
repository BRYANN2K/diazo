import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_FRAME_STATUSES, type FrameStatus } from '../shared/frameStatuses.ts'
import { INTENT_OF_COLOR, type MarkColor, type Review } from '../shared/reviewInk.ts'
import type { ElementComment, Frame } from '../shared/types.ts'
import type { AskAnswer } from '../shared/asks.ts'
import { agentWork } from '../shared/agentWork.ts'
import { Client as Person, startServer, type Server } from './harness.ts'
import { RUN_ENV, RunBoard } from './runRig.ts'
import { solvesComments, StubModel, type StubReply } from './stubModel.ts'

/* Comments and the status of a frame: drawing and writing never move it, and
   solving the last open comment of a frame in Changes requested puts it up for
   review again. Asking one agent for comments is what moves a frame to Changes
   requested, and a review from before is still worked. Nothing but a person
   signs a frame off. Persistence is stubbed; the store, the actions and the MCP
   server are the real ones, and the last part is over the real server. */
const saveFrameNow = vi.hoisted(() => vi.fn(async () => {}))
const moveDrawnVersion = vi.hoisted(() => vi.fn(async (_ids: string[], _version: number) => {}))
vi.mock('../server/db/persist.ts', () => ({
  saveFrame: () => {},
  saveFrameNow,
  moveDrawnVersion,
  saveCanvas: () => {},
  saveTask: () => {},
  saveFeedback: () => {},
  saveComment: () => {},
  saveCommentNow: async () => {},
  commentStored: async () => {},
  saveAsk,
  forgetAsk,
  deleteComment: () => {},
  saveReview: () => {},
  deleteReview: () => {},
  saveActivity: () => {},
  saveDecision: () => {},
  saveProposal: () => {},
  saveFrameVersion: () => {},
  deleteFrame: () => {},
  saveComponent: () => {},
}))
const saveAsk = vi.hoisted(() => vi.fn(async (): Promise<string[]> => []))
const forgetAsk = vi.hoisted(() => vi.fn())
const wake = vi.hoisted(() => vi.fn())
/* the meter: what it spends and gives back, and whether a task is left */
const meter = vi.hoisted(() => ({ spent: [] as string[], back: [] as string[], left: true, during: () => {} }))
vi.mock('../server/allowance.ts', () => ({
  consumeResidentTask: async (userId: string) => {
    meter.during()
    if (!meter.left) return { ok: false, used: 25, limit: 25 }
    meter.spent.push(userId)
    return { ok: true, used: 1, limit: 25 }
  },
  heldTask: (_gate: unknown, userId: string) => userId,
  giveBackResidentTask: async (userId: string) => void meter.back.push(userId),
}))
vi.mock('../server/resident.ts', () => ({ onFeedback: wake }))
vi.mock('../server/distill.ts', () => ({ onDecision: () => {} }))

const actions = await import('../server/actions.ts')
const { store } = await import('../server/store.ts')
const { buildMcpServer } = await import('../server/mcp.ts')
const { parseMarkInput } = await import('../server/reviewInput.ts')
const { askAgent, retryAsk } = await import('../server/commentAsks.ts')
const { onCanvasEvent } = await import('../server/events.ts')
const { rememberFrameStatuses } = await import('../server/frameStatusLists.ts')

const OWNER = { id: 'owner-1', name: 'Bryan' }
const person = actions.resolveActor({ name: OWNER.name, kind: 'user' })

/** A canvas with three frames side by side, 400×300 each. */
function board() {
  const canvas = store.createCanvas('Loop', OWNER.id)
  const pageId = canvas.pages![0]!.id
  const make = (name: string, x: number) =>
    actions.createFrame(canvas.id, { name, html: `<h1>${name}</h1>`, x, y: 0, width: 400, height: 300 }, person)!
  return { canvas, pageId, home: make('Home', 0), pricing: make('Pricing', 500), about: make('About', 1000) }
}

let drawings = 0

/** Read a drawing the way the browser posts it, over a frame as it stands. */
function drawing(pageId: string, frame: Frame, more: Record<string, unknown> = {}) {
  const { x, y, updatedAt } = store.getFrame(frame.id)!
  const points = [
    { x: x + 20, y: 20 },
    { x: x + 120, y: 60 },
  ]
  const input = parseMarkInput(
    { pageId, frameId: frame.id, frame: { x, y, updatedAt }, strokes: [{ kind: 'pen', points }], ...more },
    (id) => store.getFrame(id),
  )
  if ('error' in input) throw new Error(input.error)
  return input
}

/** Draw on a frame: a comment at once. */
const draw = async (pageId: string, frame: Frame, more?: Record<string, unknown>) =>
  (await actions.addDrawnComment(frame.canvasId, drawing(pageId, frame, more), OWNER.name, OWNER.id))!

/** The title of a frame, as the first thing under the ink. */
const over = (frame: Frame, selector = 'body > h1:nth-of-type(1)') => ({
  targets: [
    { frameId: frame.id, kind: 'element', relation: 'crosses', selector, bbox: { x: 0, y: 0, width: 200, height: 40 } },
  ],
})

/** Leave a comment by a click on a frame. */
const click = async (frame: Frame, text = 'Look here') =>
  (await actions.addElementComment(frame.id, { x: 20, y: 20, text }, OWNER.name, OWNER.id))!

/** A mark of a review that was a draft when drawings became comments. */
function mark(pageId: string, frame: Frame, color: MarkColor, note = ''): ElementComment {
  const { ink, targets, refs } = drawing(pageId, frame)
  return {
    id: `mark-${++drawings}`,
    canvasId: frame.canvasId,
    snippet: '',
    pageId,
    x: ink.bbox.x,
    y: ink.bbox.y,
    from: OWNER.name,
    fromUserId: OWNER.id,
    text: note,
    at: Date.now(),
    ink: { ...ink, color },
    intent: INTENT_OF_COLOR[color],
    targets,
    refs,
  }
}

/** A review that holds these marks and was sent before a drawing was a comment. */
function sent(canvasId: string, pageId: string, marks: ElementComment[]) {
  const review: Review = {
    id: `review-${++drawings}`,
    canvasId,
    pageId,
    status: 'sent',
    authorName: OWNER.name,
    authorUserId: OWNER.id,
    createdAt: Date.now(),
    sentAt: Date.now(),
  }
  actions.hydrateLogs({
    tasks: new Map(),
    feedback: new Map(),
    comments: new Map([[canvasId, marks.map((m) => Object.assign(m, { reviewId: review.id, forAgent: true }))]]),
    activity: new Map([[canvasId, []]]),
    decisions: new Map(),
    proposals: new Map(),
    reviews: new Map([[canvasId, [review]]]),
  })
  return review
}

const solve = (comment: ElementComment) => actions.resolveComment(comment.id, OWNER.name)
const ask = (frame: Frame) => actions.setFrameStatus(frame.id, statusNamed('Changes requested'), { user: OWNER })
const statusNamed = (name: string) => DEFAULT_FRAME_STATUSES.find((s) => s.name === name)!

const statusOf = (frame: Frame) => actions.frameStatusView(store.getFrame(frame.id)!).status

async function connect() {
  const server = buildMcpServer(OWNER.name, OWNER.id)
  const client = new Client({ name: 'review-loop-test', version: '1.0.0' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(b)
  await client.connect(a)
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = (await client.callTool({ name, arguments: args })) as {
      isError?: boolean
      content: Array<{ type: string; text?: string }>
    }
    const text = result.content.find((c) => c.type === 'text')?.text ?? ''
    return { isError: !!result.isError, text, json: () => JSON.parse(text) as Record<string, unknown> }
  }
  return { call, client, close: () => client.close() }
}

describe('comments and the status of a frame', () => {
  it('drawing, writing and answering never move a frame, whatever its status', async () => {
    const { pageId, home } = board()
    for (const status of DEFAULT_FRAME_STATUSES) {
      actions.setFrameStatus(home.id, status, { user: OWNER })
      const drawn = await draw(pageId, home, over(home))
      actions.writeWords(drawn, 'Bigger title')
      actions.tellWords(drawn.id, { change: actions.lifeOf(drawn).change, people: [] })
      const clicked = await click(home)
      actions.replyToComment(clicked.id, 'On it', 'Claude', OWNER.id, 'agent')
      expect(statusOf(home)).toBe(status.name)
    }
  })

  it.each([
    ['drawn, then clicked', true],
    ['clicked, then drawn', false],
  ])('the last open one solved puts a frame in Changes requested up for review: %s', async (_name, drawnFirst) => {
    const { pageId, home, pricing } = board()
    const both = [await draw(pageId, home), await click(home)]
    const [first, last] = drawnFirst ? both : both.reverse()
    await draw(pageId, pricing)
    ask(home)
    actions.replyToComment(last!.id, 'Still open', 'Claude', OWNER.id, 'agent')
    solve(first!)
    expect(statusOf(home)).toBe('Changes requested')
    solve(last!)
    expect(statusOf(home)).toBe('Ready for review')
    expect(store.getFrame(home.id)!.approval).toMatchObject({ approvedBy: 'Bryan' })
    /* solving it once more moves nothing */
    ask(home)
    solve(last!)
    expect(statusOf(home)).toBe('Changes requested')
  })

  it('moves a frame in no other status', async () => {
    const { pageId, home } = board()
    for (const status of DEFAULT_FRAME_STATUSES.filter((s) => s.name !== 'Changes requested')) {
      actions.setFrameStatus(home.id, status, { user: OWNER })
      solve(await draw(pageId, home))
      solve(await click(home))
      expect(statusOf(home)).toBe(status.name)
    }
  })

  it('deleting the last open one moves nothing: nobody solved it', async () => {
    const { pageId, home } = board()
    const drawn = await draw(pageId, home)
    ask(home)
    actions.deleteDrawing(drawn)
    expect(statusOf(home)).toBe('Changes requested')
  })

  it('moves nothing in a workspace whose only draft status is Draft', async () => {
    const { canvas, pageId, home } = board()
    const own: FrameStatus[] = DEFAULT_FRAME_STATUSES.filter((s) => s.id !== 'changes')
    rememberFrameStatuses('ws-plain', own)
    store.getCanvas(canvas.id)!.workspaceId = 'ws-plain'
    expect(statusOf(home)).toBe('Draft')
    solve(await draw(pageId, home))
    solve(await click(home))
    expect(statusOf(home)).toBe('Draft')
    expect(store.getFrame(home.id)!.approval ?? null).toBeNull()
  })
})

describe('the id given to what is under the ink', () => {
  const versions = (canvasId: string) => actions.getComments(canvasId).map((c) => c.ink?.frameVersion)
  const now = (frame: Frame) => store.getFrame(frame.id)!.updatedAt
  /* two versions of a frame are told apart by the clock */
  const tick = () => new Promise((done) => setTimeout(done, 3))

  it('is no change: this comment and the older ones still say the frame is as it was', async () => {
    const { canvas, pageId, home } = board()
    await draw(pageId, home)
    await tick()
    moveDrawnVersion.mockClear()
    const drawn = await draw(pageId, home, over(home))
    const id = drawn.targets![0]!.elementId!
    expect(store.getFrame(home.id)!.html).toContain(`data-doop-id="${id}"`)
    expect(drawn.targets![0]).not.toHaveProperty('selector')
    expect(versions(canvas.id)).toEqual([now(home), now(home)])
    expect(moveDrawnVersion).toHaveBeenCalledTimes(1)
    /* a real change afterwards still says so */
    await tick()
    actions.updateFrame(home.id, { html: '<h1>Other</h1>' }, person)
    expect(versions(canvas.id).every((version) => version! < now(home))).toBe(true)
  })

  it('holds for two people who draw at the same time', async () => {
    const { canvas, pageId, home } = board()
    await tick()
    const seen = drawing(pageId, home, over(home))
    const [ann, ben] = await Promise.all(
      ['ann', 'ben'].map((who) => actions.addDrawnComment(canvas.id, structuredClone(seen), who, who)),
    )
    expect(ann!.targets![0]!.elementId).toBe(ben!.targets![0]!.elementId)
    expect(versions(canvas.id)).toEqual([now(home), now(home)])
  })

  it('keeps the version the pen saw when the frame changed on the way', async () => {
    const { canvas, pageId, home } = board()
    const seen = drawing(pageId, home, over(home))
    const before = now(home)
    await tick()
    actions.updateFrame(home.id, { html: '<h1>Home</h1><p>New</p>' }, person)
    await tick()
    await actions.addDrawnComment(canvas.id, seen, OWNER.name, OWNER.id)
    expect(versions(canvas.id)).toEqual([before])
    expect(now(home)).toBeGreaterThan(before)
  })

  it('is given to nothing that a script made, and nothing whose write failed: the path stays', async () => {
    const { pageId, home } = board()
    const path = 'body > ul:nth-of-type(4) > li:nth-of-type(2)'
    const scripted = await draw(pageId, home, over(home, path))
    expect(scripted.targets![0]).toMatchObject({ selector: path })
    expect(scripted.targets![0]).not.toHaveProperty('elementId')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    saveFrameNow.mockRejectedValueOnce(new Error('disk')).mockRejectedValueOnce(new Error('disk'))
    const unsaved = await draw(pageId, home, over(home))
    expect(unsaved.targets![0]).toMatchObject({ selector: 'body > h1:nth-of-type(1)' })
    vi.mocked(console.error).mockRestore()
  })

  it('leaves the status of a signed-off frame alone', async () => {
    const { pageId, home } = board()
    actions.setFrameApproval(home.id, true, OWNER)
    await draw(pageId, home, over(home))
    expect(statusOf(home)).toBe('Approved')
  })
})

describe('asking one agent to do some comments', () => {
  const ANN = { id: 'ann', name: 'Ann' }
  const by = (who: typeof OWNER, frame: Frame, text: string) =>
    actions.addElementComment(frame.id, { x: 20, y: 20, text }, who.name, who.id)
  const heard = () => {
    const events: { type: string; agent?: string; marks?: string[]; by?: string }[] = []
    const stop = onCanvasEvent((_, e) => {
      if (e.type === 'review.sent')
        events.push({ type: e.type, agent: e.agent, marks: e.marks.map((c) => c.id), by: e.by })
      else if (e.type === 'comment.created') events.push({ type: e.type })
    })
    return { events, stop }
  }
  const statuses = (...frames: Frame[]) => frames.map(statusOf)

  beforeEach(() => {
    vi.clearAllMocks()
    Object.assign(meter, { spent: [], back: [], left: true, during: () => {} })
  })

  it('Diazo: one task for the comments of two people, without the one solved in the meantime', async () => {
    const { canvas, home, pricing, about } = board()
    actions.setFrameApproval(home.id, true, OWNER)
    const mine = (await by(OWNER, home, 'Bigger title'))!
    const hers = (await by(ANN, pricing, 'Darker cards'))!
    const gone = (await by(ANN, about, 'Wrong logo'))!
    /* one more waits for nobody, and stays as it is */
    const other = (await by(ANN, home, 'Not this one'))!
    /* solved while the meter answers */
    meter.during = () => actions.resolveComment(gone.id, ANN.name)
    const { events, stop } = heard()
    const answer = await askAgent({ canvas, agent: 'Diazo', commentIds: [mine.id, hers.id, gone.id], by: OWNER })
    stop()
    expect(answer).toEqual({
      ask: { id: expect.stringMatching(/^ask_/), agent: 'Diazo', author: 'Bryan', sentAt: expect.any(Number) },
      asked: [mine.id, hers.id],
      notFree: [{ id: gone.id, why: 'solved', agent: 'Ann' }],
    })
    expect(meter).toMatchObject({ spent: [OWNER.id], back: [] })
    expect(saveAsk).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => expect(wake).toHaveBeenCalledTimes(1))
    expect(statuses(home, pricing, about)).toEqual(['Changes requested', 'Changes requested', 'Draft'])
    expect(events).toEqual([{ type: 'review.sent', agent: 'Diazo', marks: [mine.id, hers.id], by: 'Bryan' }])
    expect(actions.standingOf(other)).toEqual({ is: 'free' })
  })

  it('an outside agent: no task, and Diazo is not started', async () => {
    const { canvas, home } = board()
    const mine = (await by(OWNER, home, 'Bigger title'))!
    const answer = await askAgent({ canvas, agent: 'Claude Code', commentIds: [mine.id], by: ANN })
    expect(answer).toMatchObject({ asked: [mine.id], notFree: [], ask: { agent: 'Claude Code', author: 'Ann' } })
    expect(meter.spent).toEqual([])
    await new Promise((done) => setTimeout(done, 20))
    expect(wake).not.toHaveBeenCalled()
    expect(actions.hasQueuedWork(canvas.id)).toBe(false)
    expect(actions.standingOf(actions.findComment(mine.id)!)).toEqual({ is: 'waiting', agent: 'Claude Code' })
  })

  it('no task left: nothing is asked, saved, told or moved', async () => {
    const { canvas, home } = board()
    const mine = (await by(OWNER, home, 'Bigger title'))!
    meter.left = false
    const { events, stop } = heard()
    const answer = await askAgent({ canvas, agent: 'Diazo', commentIds: [mine.id], by: OWNER })
    stop()
    expect(answer).toEqual({ limit: { used: 25, limit: 25 } })
    expect(saveAsk).not.toHaveBeenCalled()
    expect(events).toEqual([])
    expect(statusOf(home)).toBe('Draft')
    expect(actions.standingOf(mine)).toEqual({ is: 'free' })
  })

  it('nothing left to ask for: no task, nothing saved, and the answer says why', async () => {
    const { canvas, home } = board()
    const mine = (await by(OWNER, home, 'Bigger title'))!
    actions.resolveComment(mine.id, OWNER.name)
    const answer = await askAgent({ canvas, agent: 'Diazo', commentIds: [mine.id, 'never-was'], by: OWNER })
    expect(answer).toEqual({
      asked: [],
      notFree: [
        { id: mine.id, why: 'solved', agent: 'Bryan' },
        { id: 'never-was', why: 'gone' },
      ],
    })
    expect(meter.spent).toEqual([])
    expect(saveAsk).not.toHaveBeenCalled()
  })

  it('a database that refuses gives the task back, and nobody heard of the ask', async () => {
    const { canvas, home } = board()
    const mine = (await by(OWNER, home, 'Bigger title'))!
    saveAsk.mockRejectedValueOnce(new Error('disk'))
    const { events, stop } = heard()
    await expect(askAgent({ canvas, agent: 'Diazo', commentIds: [mine.id], by: OWNER })).rejects.toThrow('disk')
    stop()
    expect(meter).toMatchObject({ spent: [OWNER.id], back: [OWNER.id] })
    expect(events).toEqual([])
    expect([statusOf(home), actions.getReviews(canvas.id)]).toEqual(['Draft', []])
    expect(actions.standingOf(mine)).toEqual({ is: 'free' })
  })

  it('gives the task back once when its last comment goes before anybody began', async () => {
    const { canvas, home, pricing } = board()
    const first = (await by(OWNER, home, 'Bigger title'))!
    const second = (await by(ANN, pricing, 'Darker'))!
    await askAgent({ canvas, agent: 'Diazo', commentIds: [first.id, second.id], by: OWNER })
    actions.resolveComment(first.id, ANN.name)
    expect(meter.back).toEqual([])
    actions.deleteFrame(pricing.id, person)
    await expect.poll(() => meter.back).toEqual([OWNER.id])
  })

  it('keeps the task once Diazo has begun', async () => {
    const { canvas, home } = board()
    const first = (await by(OWNER, home, 'Bigger title'))!
    await askAgent({ canvas, agent: 'Diazo', commentIds: [first.id], by: OWNER })
    const ask = actions.findComment(first.id)!.reviewId
    expect(actions.takeAgentCommentsFor(canvas.id, 'Diazo', OWNER.id, '', ask).map((c) => c.id)).toEqual([first.id])
    actions.resolveComment(first.id, ANN.name)
    expect(meter.back).toEqual([])
  })

  it('moves no status and sends nothing when the same agent is asked again', async () => {
    const { canvas, home } = board()
    const mine = (await by(OWNER, home, 'Bigger title'))!
    await askAgent({ canvas, agent: 'Claude Code', commentIds: [mine.id], by: OWNER })
    actions.takeComments([actions.findComment(mine.id)!], { name: 'Claude Code', account: OWNER.id })
    actions.failComment(mine.id, 'It stopped')
    actions.setFrameStatus(home.id, statusNamed('Ready for review'), { user: OWNER })
    const { events, stop } = heard()
    const again = await retryAsk(canvas, actions.findComment(mine.id)!, ANN)
    stop()
    expect(again).toMatchObject({ asked: [mine.id], ask: { agent: 'Claude Code', author: 'Ann' } })
    expect(actions.findComment(mine.id)).toMatchObject({ forAgent: true, targetAgent: 'Claude Code' })
    expect([statusOf(home), events, meter.spent]).toEqual(['Ready for review', [], []])
  })
})

describe('a review from before', () => {
  it('resolves: the last open mark on a frame moves it to Ready for review, never to Approved', () => {
    const { canvas, pageId, home } = board()
    const first = mark(pageId, home, 'red', 'Bigger title')
    const second = mark(pageId, home, 'blue', 'Darker?')
    sent(canvas.id, pageId, [first, second])
    ask(home)
    actions.resolveComment(first.id, 'Claude', { user: OWNER, agent: actions.resolveActor({ name: 'Claude' }) })
    expect(statusOf(home)).toBe('Changes requested')
    actions.resolveComment(second.id, 'Claude', { user: OWNER, agent: actions.resolveActor({ name: 'Claude' }) })
    expect(statusOf(home)).toBe('Ready for review')
    expect(store.getFrame(home.id)!.approval).toMatchObject({ approvedBy: 'Bryan', approvedVia: 'Claude' })
    expect(actions.getReviews(canvas.id)[0]?.status).toBe('done')
  })

  it('leaves a frame that was not asked to change where it is, signed off or in Draft', () => {
    const { canvas, pageId, home, pricing } = board()
    actions.setFrameApproval(home.id, true, OWNER)
    const keep = mark(pageId, home, 'green', 'Love this')
    const idea = mark(pageId, pricing, 'blue', 'Annual toggle?')
    sent(canvas.id, pageId, [keep, idea])
    solve(keep)
    solve(idea)
    expect([statusOf(home), statusOf(pricing)]).toEqual(['Approved', 'Draft'])
  })
})

describe('statuses for agents', () => {
  it('get_review and get_canvas show each frame’s status; resolve_comment moves it for the owner', async () => {
    const { canvas, pageId, home, pricing } = board()
    const fix = mark(pageId, home, 'red', 'Bigger title')
    const review = sent(canvas.id, pageId, [fix, mark(pageId, pricing, 'green')])
    ask(home)
    const { call, close } = await connect()
    try {
      const read = (
        await call('get_review', { canvas_id: canvas.id, review_id: review.id, include_images: false })
      ).json()
      expect(read.frames).toEqual([
        {
          id: home.id,
          name: 'Home',
          status: 'Changes requested',
          statusCategory: 'draft',
          openMarks: 1,
          openComments: 1,
        },
        { id: pricing.id, name: 'Pricing', status: 'Draft', statusCategory: 'draft', openMarks: 1, openComments: 1 },
      ])
      expect(String(read.how)).toContain('check_frame')

      const overview = (await call('get_canvas', { canvas_id: canvas.id })).json() as {
        frameStatuses: Array<{ name: string; category: string }>
        frames: Array<{ id: string; status: string; statusCategory: string; approvalStatus: string }>
      }
      expect(overview.frameStatuses.map((s) => s.name)).toEqual([
        'Draft',
        'Changes requested',
        'Ready for review',
        'Approved',
        'Implemented',
      ])
      expect(overview.frames.find((f) => f.id === home.id)).toMatchObject({
        status: 'Changes requested',
        statusCategory: 'draft',
        approvalStatus: 'draft',
      })
      const wanted = (await call('get_canvas', { canvas_id: canvas.id, status: 'Changes requested' })).json() as {
        frames: Array<{ id: string }>
      }
      expect(wanted.frames.map((f) => f.id)).toEqual([home.id])
      expect((await call('get_canvas', { canvas_id: canvas.id, status: 'Shipped' })).isError).toBe(true)

      const frame = (await call('get_frame', { frame_id: home.id })).json()
      expect(frame.status).toBe('Changes requested')

      expect(
        (await call('resolve_comment', { canvas_id: canvas.id, comment_id: fix.id, agent_name: 'Claude' })).isError,
      ).toBe(false)
      expect(statusOf(home)).toBe('Ready for review')
      expect(store.getFrame(home.id)!.approval).toMatchObject({ approvedBy: 'Bryan', approvedVia: 'Claude' })
      const again = (
        await call('get_review', { canvas_id: canvas.id, review_id: review.id, include_images: false })
      ).json()
      expect((again.frames as Array<{ status: string }>)[0]?.status).toBe('Ready for review')
    } finally {
      await close()
    }
  })

  it('set_frame_approval sets a named status for the person, only when asked', async () => {
    const { home } = board()
    const { call, client, close } = await connect()
    try {
      const { tools } = await client.listTools()
      const tool = tools.find((t) => t.name === 'set_frame_approval')!
      expect(tool.description).toContain('ONLY when a human asks you to')
      const set = await call('set_frame_approval', { frame_id: home.id, status: 'Approved', agent_name: 'Claude' })
      expect(set.isError).toBe(false)
      expect(set.json()).toMatchObject({ ok: true, status: 'Approved', frame: { status: 'Approved' } })
      expect(store.getFrame(home.id)!.approval).toMatchObject({
        status: 'ready_for_dev',
        approvedBy: 'Bryan',
        approvedVia: 'Claude',
      })
      const wrong = await call('set_frame_approval', { frame_id: home.id, status: 'Shipped', agent_name: 'Claude' })
      expect(wrong.isError).toBe(true)
      expect(wrong.text).toContain('“Ready for review” (review)')
    } finally {
      await close()
    }
  })
})

describe('an ask over the real server', { timeout: 40_000 }, () => {
  let server: Server
  let stub: StubModel
  let env: Record<string, string>
  let people = 0

  beforeAll(async () => {
    stub = await StubModel.start()
    env = { ...RUN_ENV, RESIDENT_TASK_LIMIT: '2', ...stub.tierEnv() }
    server = await startServer(env)
  }, 70_000)
  afterAll(async () => {
    server?.stop()
    await stub?.stop()
  })

  const signUp = (name: string) => new Person(server).signUp(`loop-${++people}@test.dev`, name)
  const spent = async (by: Person) => ((await (await by.get('/api/agent-allowance')).json()) as { used: number }).used
  const asks = (by: Person, board: RunBoard, agent: string, comments: ElementComment[]) =>
    by.post(`/api/canvases/${board.canvasId}/asks`, { agent, commentIds: comments.map((c) => c.id) })
  const reviewRuns = async (board: RunBoard) => (await board.runs()).filter((run) => run.kind === 'review')

  async function open() {
    const [owner, commenter] = await Promise.all([signUp('Olive'), signUp('Carl')])
    const board = await RunBoard.open(owner, 'Asks')
    await owner.patch(`/api/canvases/${board.canvasId}`, { linkAccess: 'comment' })
    return { owner, commenter, board, theirs: board.as(commenter) }
  }

  it('three comments of two authors, one solved in the meantime: Diazo does the two others for one task', async () => {
    stub.says((turn) => solvesComments(turn))
    const { owner, commenter, board, theirs } = await open()
    const [mine, hers, gone] = [
      await board.comment('Bigger'),
      await theirs.comment('Darker'),
      await theirs.comment('Old'),
    ]
    const left = await board.comment('Not this one')
    await commenter.post(`/api/comments/${gone.id}/resolve`)
    const res = await asks(owner, board, 'Diazo', [mine, hers, gone])
    expect(res.status).toBe(200)
    expect((await res.json()) as AskAnswer).toMatchObject({
      asked: [mine.id, hers.id],
      notFree: [{ id: gone.id, why: 'solved' }],
    })
    await expect.poll(async () => (await board.commentNow(hers.id))?.resolvedBy, { timeout: 15_000 }).toBe('Diazo')
    expect((await board.commentNow(mine.id))?.resolvedBy).toBe('Diazo')
    expect(await reviewRuns(board)).toMatchObject([{ state: 'done', owner: { name: 'Olive' } }])
    expect(await board.commentNow(left.id)).not.toHaveProperty('forAgent')
    expect([await spent(owner), await spent(commenter)]).toEqual([1, 0])
  })

  it('Diazo closes them one after the other, and one it forgets is not solved: one task, and one more to retry it', async () => {
    const { owner, board } = await open()
    const all = [await board.comment('Bigger'), await board.comment('Darker'), await board.comment('Rounder')]
    const [first, second, third] = all.map((c) => c.id) as [string, string, string]
    let goOn = () => {}
    const held = new Promise<void>((done) => (goOn = done))
    const closes = (id: string, said: string): StubReply => ({
      calls: [
        { name: 'reply_to_comment', args: { comment_id: id, text: said } },
        { name: 'resolve_comment', args: { comment_id: id } },
      ],
    })
    const reminders: string[] = []
    stub.says(async (turn) => {
      const last = turn.since.at(-1) ?? ''
      if (last.startsWith('Still open')) reminders.push(last)
      if (!turn.since.length) return closes(first, 'The title is bigger.')
      if (turn.since.length > 3) return { text: 'All three are done.' }
      await held
      return closes(second, 'The title is darker.')
    })
    await asks(owner, board, 'Diazo', all)
    await expect.poll(async () => (await board.commentNow(first))?.resolvedBy, { timeout: 15_000 }).toBe('Diazo')
    const now = async () => {
      const comments = await Promise.all(all.map((c) => board.commentNow(c.id)))
      return agentWork(comments.flatMap((c) => c ?? []))
    }
    expect([...(await now())].map(([id, { is }]) => [id, is])).toEqual([
      [second, 'on'],
      [third, 'next'],
    ])
    goOn()
    await expect.poll(async () => (await board.commentNow(third))?.failedAt, { timeout: 15_000 }).toBeTruthy()
    const forgotten = await board.commentNow(third)
    expect(forgotten?.resolvedAt).toBeUndefined()
    expect(forgotten?.failureReason).toContain('without closing this comment')
    expect((await board.commentNow(second))?.resolvedBy).toBe('Diazo')
    /* it was told once, before the end, which one it left */
    expect(reminders).toEqual([expect.stringContaining(`comment ${third}`)])
    expect(reminders[0]).not.toContain(second)
    /* the run, and what it costs, are as before */
    await expect.poll(() => reviewRuns(board), { timeout: 15_000 }).toMatchObject([{ state: 'done' }])
    expect(await spent(owner)).toBe(1)
    /* one that says it is done, and closes it once it is told */
    stub.says((turn) =>
      turn.since.at(-1)?.startsWith('Still open') ? closes(third, 'The corners are rounder.') : { text: 'Done.' },
    )
    expect((await owner.post(`/api/comments/${third}/retry`)).status).toBe(200)
    await expect.poll(async () => (await board.commentNow(third))?.resolvedBy, { timeout: 15_000 }).toBe('Diazo')
    expect(await spent(owner)).toBe(2)
  })

  it('Diazo says that it did not do one: the run is done, for one task, and Retry of a page from before costs one more', async () => {
    const { owner, board } = await open()
    const [first, second] = [await board.comment('Use the photo'), await board.comment('Darker')]
    const REASON = 'The photo is not on this canvas.'
    const closes = (id: string): StubReply => ({
      calls: [
        { name: 'reply_to_comment', args: { comment_id: id, text: 'It is done.' } },
        { name: 'resolve_comment', args: { comment_id: id } },
      ],
    })
    const reminders: string[] = []
    stub.says((turn) => {
      if (turn.since.at(-1)?.startsWith('Still open')) reminders.push(turn.since.at(-1)!)
      if (!turn.since.length)
        return { calls: [{ name: 'resolve_comment', args: { comment_id: first.id, not_done: REASON } }] }
      return turn.since.some((said) => said.includes('It is done') || said === 'resolved')
        ? { text: 'One of the two is done.' }
        : closes(second.id)
    })
    await asks(owner, board, 'Diazo', [first, second])
    await expect.poll(() => reviewRuns(board), { timeout: 15_000 }).toMatchObject([{ state: 'done' }])
    const left = (await board.commentNow(first.id))!
    expect(left).toMatchObject({ claimedBy: 'Diazo', failedAt: expect.any(Number) })
    expect(left.failureReason ?? left.reviewId ?? left.forAgent ?? left.resolvedAt).toBeUndefined()
    expect((await board.thread(first.id)).filter((c) => c.parentId).map((c) => c.text)).toEqual([REASON])
    expect((await board.commentNow(second.id))?.resolvedBy).toBe('Diazo')
    expect(reminders).toEqual([])
    expect(await spent(owner)).toBe(1)

    stub.says((turn) => (turn.since.length ? { text: 'Done.' } : closes(first.id)))
    expect((await owner.post(`/api/comments/${first.id}/retry`)).status).toBe(200)
    await expect.poll(async () => (await board.commentNow(first.id))?.resolvedBy, { timeout: 15_000 }).toBe('Diazo')
    expect(await spent(owner)).toBe(2)
  })

  it('a person stops Diazo between two comments: what is solved stays, and nobody is asked for the other', async () => {
    const { owner, commenter, board } = await open()
    const [first, second] = [await board.comment('Bigger'), await board.comment('Darker')]
    let goOn: (reply: StubReply) => void = () => {}
    stub.says((turn) =>
      turn.since.length
        ? new Promise<StubReply>((done) => (goOn = done))
        : {
            calls: [
              { name: 'reply_to_comment', args: { comment_id: first.id, text: 'The title is bigger.' } },
              { name: 'resolve_comment', args: { comment_id: first.id } },
            ],
          },
    )
    await asks(owner, board, 'Diazo', [first, second])
    await expect.poll(async () => (await board.commentNow(first.id))?.resolvedBy, { timeout: 15_000 }).toBe('Diazo')
    const [run] = await reviewRuns(board)
    expect((await commenter.post(`/api/runs/${run!.id}/stop`)).status).toBe(403)
    expect((await owner.post(`/api/runs/${run!.id}/stop`)).status).toBe(200)
    /* the answer it was writing comes too late, and closes nothing */
    goOn({ calls: [{ name: 'resolve_comment', args: { comment_id: second.id } }] })
    expect(await reviewRuns(board)).toMatchObject([
      { state: 'stopped', asked: { stopped: { by: 'Olive', changed: false } } },
    ])
    const left = await board.commentNow(second.id)
    for (const key of ['resolvedAt', 'failedAt', 'claimedBy', 'forAgent', 'targetAgent'])
      expect(left).not.toHaveProperty(key)
    expect((await board.commentNow(first.id))?.resolvedBy).toBe('Diazo')
    expect(await spent(owner)).toBe(1)
  })

  it('an outside agent costs nothing, and only who may edit can ask', async () => {
    const { owner, commenter, board } = await open()
    const mine = await board.comment('Bigger')
    expect((await asks(commenter, board, 'Claude Code', [mine])).status).toBe(403)
    expect((await asks(new Person(server), board, 'Claude Code', [mine])).status).toBe(401)
    expect(await board.commentNow(mine.id)).not.toHaveProperty('forAgent')
    expect((await asks(owner, board, 'Claude Code', [mine])).status).toBe(200)
    expect(await board.commentNow(mine.id)).toMatchObject({ forAgent: true, targetAgent: 'Claude Code' })
    expect(await spent(owner)).toBe(0)
    /* one run, which waits for that agent: Diazo starts nothing */
    expect(await reviewRuns(board)).toMatchObject([{ state: 'queued', agent: 'Claude Code' }])
  })

  it('waits for a server that starts again, runs once, and with no task left nothing is asked', async () => {
    const { owner, board } = await open()
    const [first, second, third] = [
      await board.comment('Bigger'),
      await board.comment('Darker'),
      await board.comment('Rounder'),
    ]
    /* Diazo is held on the first ask, so the second waits */
    stub.says(() => new Promise<StubReply>(() => {}))
    await asks(owner, board, 'Diazo', [first])
    await expect.poll(async () => (await board.commentNow(first.id))?.claimedBy).toBe('Diazo')
    expect((await asks(owner, board, 'Diazo', [second])).status).toBe(200)
    expect(await spent(owner)).toBe(2)
    const refused = await asks(owner, board, 'Diazo', [third])
    expect([refused.status, await refused.json()]).toEqual([403, { error: 'resident_limit', used: 2, limit: 2 }])

    stub.says((turn) => solvesComments(turn))
    await server.crash()
    server = await startServer(env, server.dataDir)
    await expect.poll(async () => (await board.commentNow(second.id))?.resolvedBy, { timeout: 20_000 }).toBe('Diazo')
    expect(await board.commentNow(third.id)).not.toHaveProperty('forAgent')
    expect(await spent(owner)).toBe(2)
    const forSecond = (await reviewRuns(board)).filter((run) => run.state === 'done')
    expect(forSecond).toHaveLength(1)
  })
})
