import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_FRAME_STATUSES, type FrameStatus } from '../shared/frameStatuses.ts'
import { INTENT_OF_COLOR, type MarkColor, type Review } from '../shared/reviewInk.ts'
import type { ElementComment, Frame } from '../shared/types.ts'
import type { AskAnswer } from '../shared/asks.ts'
import { agentWork } from '../shared/agentWork.ts'
import type { PutBackFacts, PutBackRefusal } from '../shared/putBack.ts'
import type { RollbackResult } from '../shared/runReplay.ts'
import { openPost, type Post } from './post.ts'
import { Client as Person, startServer, type Server } from './harness.ts'
import { page, RUN_ENV, RunBoard } from './runRig.ts'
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
const { askOnceMore } = await import('../server/commentAgain.ts')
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

describe('a comment that an agent solved, asked for once more', () => {
  const ANN = { id: 'ann', name: 'Ann' }
  const now = (comment: ElementComment) => actions.findComment(comment.id)!
  const thread = (comment: ElementComment) => actions.commentThread(now(comment)).map((c) => `${c.from}: ${c.text}`)
  const memory = (canvasId: string) => actions.getDecisions(canvasId).map((d) => d.text)

  beforeEach(() => {
    vi.clearAllMocks()
    Object.assign(meter, { spent: [], back: [], left: true, during: () => {} })
  })

  function does(comment: ElementComment, agent: string) {
    actions.takeComments([now(comment)], { name: agent, account: OWNER.id })
    actions.resolveComment(comment.id, agent, {
      user: OWNER,
      agent: actions.resolveActor({ name: agent, kind: 'agent' }),
    })
  }
  async function solved(agent: string, text = 'Bigger title') {
    const { canvas, home } = board()
    const comment = (await actions.addElementComment(home.id, { x: 20, y: 20, text }, OWNER.name, OWNER.id))!
    await askAgent({ canvas, agent, commentIds: [comment.id], by: OWNER })
    does(comment, agent)
    vi.clearAllMocks()
    Object.assign(meter, { spent: [], back: [] })
    const more = (text?: string, by = OWNER) => askOnceMore({ canvas, commentId: comment.id, text, by })
    return { canvas, home, comment, more }
  }

  it('opens again, says so in the thread and asks who solved it; solved again it is one decision', async () => {
    const { canvas, home, comment, more } = await solved('Claude Code')
    expect(memory(canvas.id)).toEqual(['Bigger title'])
    actions.setFrameStatus(home.id, statusNamed('Approved'), { user: OWNER })
    const before = actions.findReview(now(comment).reviewId!)!.sentAt!
    const sent: string[] = []
    const stop = onCanvasEvent((_, e) => void sent.push(e.type))
    expect(await more(undefined, ANN)).toMatchObject({ reply: { from: 'Ann', text: 'Do it another way.' } })
    stop()
    expect(now(comment)).toMatchObject({ forAgent: true, targetAgent: 'Claude Code' })
    expect(now(comment)).not.toHaveProperty('resolvedAt')
    expect(thread(comment)).toEqual(['Bryan: Bigger title', 'Ann: Do it another way.'])
    const ask = actions.findReview(now(comment).reviewId!)!
    expect(ask).toMatchObject({ status: 'sent', authorName: 'Ann' })
    /* `diazo wait` wakes for what is later than what it saw */
    expect(ask.sentAt).toBeGreaterThan(before)
    expect([statusOf(home), sent, meter.spent]).toEqual(['Approved', ['comment.replied'], []])

    does(comment, 'Claude Code')
    expect(memory(canvas.id)).toEqual(['Bigger title'])
    await more('And in blue')
    does(comment, 'Claude Code')
    expect(memory(canvas.id)).toEqual(['Bigger title\nAnd in blue'])
    await more()
    does(comment, 'Claude Code')
    await more('And in blue')
    does(comment, 'Claude Code')
    expect(memory(canvas.id)).toEqual(['Bigger title\nAnd in blue'])
  })

  it('is one task for Diazo, and the same request sent again is the same', async () => {
    const { comment, more } = await solved('Diazo')
    const [first, second] = [await more('Rounder'), await more('Rounder')]
    expect(second).toEqual(first)
    expect(thread(comment)).toEqual(['Bryan: Bigger title', 'Bryan: Rounder'])
    expect(meter).toMatchObject({ spent: [OWNER.id], back: [] })
    await vi.waitFor(() => expect(wake).toHaveBeenCalled())
    expect(actions.standingOf(now(comment))).toEqual({ is: 'waiting', agent: 'Diazo' })
  })

  it('stays solved, whole, with no task left', async () => {
    const { canvas, comment, more } = await solved('Diazo')
    const was = structuredClone(now(comment))
    meter.left = false
    expect(await more()).toEqual({ limit: { used: 25, limit: 25 } })
    expect(now(comment)).toEqual(was)
    expect(thread(comment)).toEqual(['Bryan: Bigger title'])
    expect(saveAsk).not.toHaveBeenCalled()
    expect(memory(canvas.id)).toEqual(['Bigger title'])
  })

  it('stays solved when the database refuses, and the task comes back', async () => {
    const { comment, more } = await solved('Diazo')
    const was = structuredClone(now(comment))
    saveAsk.mockRejectedValueOnce(new Error('disk'))
    await expect(more('Rounder')).rejects.toThrow('disk')
    expect(now(comment)).toEqual(was)
    expect(thread(comment)).toEqual(['Bryan: Bigger title'])
    expect(meter).toMatchObject({ spent: [OWNER.id], back: [OWNER.id] })
  })

  it('goes to one of two people who press at once, for one task', async () => {
    const { comment, more } = await solved('Diazo')
    const both = await Promise.all([more(), more('Rounder', ANN)])
    expect(both).toMatchObject([{ reply: { text: 'Do it another way.' } }, { stays: true }])
    expect(thread(comment)).toEqual(['Bryan: Bigger title', 'Bryan: Do it another way.'])
    expect(meter.spent.length - meter.back.length).toBe(1)
  })

  it('is nothing for a comment that is open, or that a person solved', async () => {
    const { canvas, home } = board()
    const comment = (await actions.addElementComment(home.id, { x: 20, y: 20, text: 'A' }, OWNER.name, OWNER.id))!
    const more = () => askOnceMore({ canvas, commentId: comment.id, by: OWNER })
    expect(await more()).toEqual({ stays: true })
    actions.resolveComment(comment.id, OWNER.name)
    expect(await more()).toEqual({ stays: true })
    expect([thread(comment), meter.spent]).toEqual([['Bryan: A'], []])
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

describe('a comment put back, over the real server', { timeout: 60_000 }, () => {
  const AGENT = 'Claude Code'
  let server: Server
  let post: Post
  let env: Record<string, string>
  let people = 0
  const agents: Client[] = []

  beforeAll(async () => {
    post = await openPost()
    /* a card needs a task to be left: the resident has no model here, so an outside agent takes it */
    env = { ...RUN_ENV, ...post.env, RESIDENT_TASK_LIMIT: '25', REQUIRE_EMAIL_VERIFICATION: 'false' }
    server = await startServer(env)
  }, 70_000)
  afterAll(async () => {
    await Promise.all(agents.splice(0).map((mcp) => mcp.close()))
    server?.stop()
    await post?.close()
  })

  const signUp = (name: string) => new Person(server).signUp(`back-${++people}@test.dev`, name)

  /** A canvas of Olive, and Claude Code connected to it. */
  async function open() {
    const owner = await signUp('Olive')
    const board = await RunBoard.open(owner, 'Back')
    const { secret } = (await (await owner.post('/api/agent-keys', { name: 'Outside' })).json()) as { secret: string }
    const mcp = new Client({ name: 'put-back', version: '1.0.0' })
    const headers = { Authorization: `Bearer ${secret}` }
    await mcp.connect(new StreamableHTTPClientTransport(new URL('/mcp', server.base), { requestInit: { headers } }))
    agents.push(mcp)
    const on = { canvas_id: board.canvasId }

    async function call(name: string, args: Record<string, unknown>): Promise<string> {
      const result = (await mcp.callTool({ name, arguments: { agent_name: AGENT, ...args } })) as {
        isError?: boolean
        content: { text?: string }[]
      }
      const text = result.content.map((block) => block.text ?? '').join('\n')
      if (result.isError) throw new Error(`${name}: ${text}`)
      return text
    }
    const take = (...made: ElementComment[]) =>
      call('get_review', { ...on, comment_ids: made.map((c) => c.id), claim: true, include_images: false })
    const edit = (frame: Frame, find: string, replace: string) =>
      call('edit_frame_html', { frame_id: frame.id, old_str: find, new_str: replace })
    const solve = (comment: ElementComment) => call('resolve_comment', { ...on, comment_id: comment.id })
    /** One comment, done by the agent: what `find` says is `replace` after it. */
    async function done(words: string, frame: Frame, find: string, replace: string): Promise<ElementComment> {
      const comment = await board.comment(words)
      await take(comment)
      await edit(frame, find, replace)
      await solve(comment)
      return comment
    }
    const address = `/api/canvases/${board.canvasId}/put-back`
    async function facts(comments: ElementComment[], by = owner): Promise<PutBackFacts | null> {
      const res = await by.get(`${address}?${comments.map((c) => `comment=${c.id}`).join('&')}`)
      expect(res.status).toBe(200)
      return ((await res.json()) as { facts: PutBackFacts | null }).facts
    }
    const press = (comments: ElementComment[], told: string, by = owner) =>
      by.post(address, { commentIds: comments.map((c) => c.id), told })
    /** Ask, then say yes to whatever is told. */
    async function putBack(comments: ElementComment[], by = owner): Promise<RollbackResult> {
      const res = await press(comments, (await facts(comments, by))!.told, by)
      expect(res.status).toBe(200)
      return (await res.json()) as RollbackResult
    }
    const html = async (frame: Frame) => (await board.frame(frame.id))?.html
    const solvedBy = async (...comments: ElementComment[]) =>
      Promise.all(comments.map(async (c) => (await board.commentNow(c.id))?.resolvedBy ?? 'open'))
    const byHand = async (frame: Frame, from: string, to: string, by = owner) => {
      const now = (await html(frame))!
      expect(now).toContain(from)
      expect((await by.patch(`/api/frames/${frame.id}`, { html: now.replace(from, to) })).status).toBe(200)
    }
    return { owner, board, on, call, take, edit, solve, done, facts, press, putBack, html, solvedBy, byHand }
  }

  it('the frame, the comment and its thread come back, for everybody and after a restart', async () => {
    const { owner, board, on, call, take, edit, solve, facts, press, html } = await open()
    const hook = await owner.post('/api/webhooks', { url: post.hook, events: post.kinds })
    expect(hook.status).toBe(200)
    const hero = await board.addFrame('Hero')
    const bigger = await board.comment('Bigger')
    await take(bigger)
    await edit(hero, '<h1>Hero</h1>', '<h1>Bigger</h1>')
    await call('reply_to_comment', { ...on, comment_id: bigger.id, text: 'It is bigger.' })
    await solve(bigger)
    const signed = await owner.put(`/api/frames/${hero.id}/approval`, {
      status: 'ready_for_dev',
      expectedUpdatedAt: (await board.frame(hero.id))!.updatedAt,
    })
    expect(signed.status).toBe(200)
    await expect.poll(() => post.events.length).toBe(3)
    const [runs, mails, events] = [(await board.runs()).length, post.mails.length, post.events.length]

    const told = (await facts([bigger]))!
    expect(told).toEqual({
      told: expect.any(String) as string,
      before: [{ frameId: hero.id, versionId: expect.any(String) as string }],
      along: [],
      since: { commentIds: [], agents: [] },
      changedBy: [],
      goingComments: 0,
    })
    const res = await press([bigger], told.told)
    expect(res.status).toBe(200)
    const result = (await res.json()) as RollbackResult
    expect(result.deleted).toEqual([])
    expect(result.restored.map((r) => r.replaced.html)).toEqual([page('Hero').replace('<h1>Hero', '<h1>Bigger')])

    expect(await html(hero)).toBe(page('Hero'))
    /* the status moves as after any edit */
    expect((await board.frame(hero.id))!.approval?.status).toBe('needs_review')
    const thread = await board.thread(bigger.id)
    expect(thread.map((c) => c.text).sort()).toEqual(['Bigger', 'It is bigger.'])
    for (const comment of thread) expect(comment).not.toHaveProperty('resolvedAt')
    for (const comment of thread)
      for (const key of ['resolvedBy', 'claimedBy', 'forAgent', 'targetAgent', 'failedAt'])
        expect(comment).not.toHaveProperty(key)
    /* what was there is in the history, as the agent's */
    const [kept] = await board.versions(hero.id)
    expect(kept).toMatchObject({ savedBy: AGENT })
    const version = (await (await owner.get(`/api/frames/${hero.id}/versions/${kept!.id}`)).json()) as { html: string }
    expect(version.html).toContain('<h1>Bigger</h1>')
    /* nobody is asked, and nothing is sent */
    expect((await board.runs()).length).toBe(runs)
    expect([post.mails.length, post.events.length]).toEqual([mails, events])

    expect(await facts([bigger])).toBeNull()
    const again = await press([bigger], told.told)
    expect([again.status, ((await again.json()) as PutBackRefusal).gone]).toEqual([409, true])

    await server.crash()
    server = await startServer(env, server.dataDir)
    expect(await html(hero)).toBe(page('Hero'))
    expect((await board.commentNow(bigger.id))!.resolvedAt).toBeUndefined()
    expect(await facts([bigger])).toBeNull()
    expect([post.mails.length, post.events.length]).toEqual([mails, events])
  })

  it('only who may edit, and only a comment that an agent did', async () => {
    const { owner, board, done, facts, press, html, solvedBy } = await open()
    const hero = await board.addFrame('Hero')
    const bigger = await done('Bigger', hero, '<h1>Hero</h1>', '<h1>Bigger</h1>')
    const byPerson = await board.comment('Done by hand')
    await owner.post(`/api/comments/${byPerson.id}/resolve`)
    expect(await facts([byPerson])).toBeNull()
    const told = (await facts([bigger]))!.told
    const carl = await signUp('Carl')
    for (const linkAccess of ['comment', 'view']) {
      await owner.patch(`/api/canvases/${board.canvasId}`, { linkAccess })
      expect((await carl.get(`/api/canvases/${board.canvasId}/put-back?comment=${bigger.id}`)).status).toBe(403)
      expect((await press([bigger], told, carl)).status).toBe(403)
    }
    expect(await html(hero)).toContain('<h1>Bigger</h1>')
    expect(await solvedBy(bigger)).toEqual([AGENT])
  })

  it('nothing is offered without the page from before: never kept, or gone from the history', async () => {
    const { owner, board, take, solve, done, facts, press, solvedBy, byHand } = await open()
    const ines = await signUp('Inès')
    await owner.patch(`/api/canvases/${board.canvasId}`, { linkAccess: 'edit' })
    const hero = await board.addFrame('Hero')
    /* closed with no write, as every comment that was solved before pages were kept */
    const nothing = await board.comment('Nothing to do')
    await take(nothing)
    await solve(nothing)
    expect(await facts([nothing])).toBeNull()

    const bigger = await done('Bigger', hero, '<h1>Hero</h1>', '<h1>Bigger</h1>')
    const { told } = (await facts([bigger]))!
    /* a frame keeps its last fifty, and each change of hand files one */
    await byHand(hero, '</main>', '<p>0</p></main>', ines)
    for (let turn = 1; turn < 50; turn++)
      await byHand(hero, `<p>${turn - 1}</p>`, `<p>${turn}</p>`, turn % 2 ? owner : ines)
    expect(await facts([bigger])).toBeNull()
    expect((await press([bigger], told)).status).toBe(409)
    expect(await solvedBy(bigger)).toEqual([AGENT])
  })

  it('a change of somebody else since is told by name, also one made while the agent was at it', async () => {
    const { owner, board, take, edit, solve, done, facts, press, html, solvedBy, byHand } = await open()
    const ines = await signUp('Inès')
    await owner.patch(`/api/canvases/${board.canvasId}`, { linkAccess: 'edit' })
    const hero = await board.addFrame('Hero')
    const bigger = await done('Bigger', hero, '<h1>Hero</h1>', '<h1>Bigger</h1>')
    const told = (await facts([bigger]))!
    expect(told.changedBy).toEqual([])
    /* a move, a new name and a stamp change no design */
    await owner.patch(`/api/frames/${hero.id}`, { x: 400, name: 'Cover' })
    await owner.post(`/api/frames/${hero.id}/element-id`, { selector: 'body > main > h1' })
    expect(await facts([bigger])).toEqual(told)

    await byHand(hero, '</main>', '<p>Hers</p></main>', ines)
    /* asked before she wrote, answered after: nothing moves, and it asks again */
    const late = await press([bigger], told.told)
    expect(late.status).toBe(409)
    const now = ((await late.json()) as PutBackRefusal).facts!
    expect(now.changedBy).toEqual([{ name: 'Inès', isYou: false }])
    expect((await facts([bigger], ines))!.changedBy).toEqual([{ name: 'Inès', isYou: true }])
    expect(await html(hero)).toContain('<p>Hers</p>')
    expect(await solvedBy(bigger)).toEqual([AGENT])
    expect((await press([bigger], now.told)).status).toBe(200)
    expect(await html(hero)).not.toContain('<p>Hers</p>')
    expect((await board.versions(hero.id))[0]).toMatchObject({ savedBy: 'Inès' })

    /* between two writes of the agent */
    const darker = await board.comment('Darker')
    await take(darker)
    await edit(hero, '<h1>', '<h1 class="dark">')
    await byHand(hero, '</main>', '<p>Mine</p></main>')
    await edit(hero, 'class="dark"', 'class="darker"')
    await solve(darker)
    expect((await facts([darker]))!.changedBy).toEqual([{ name: 'Olive', isYou: true }])
  })

  it('work of the same agent for no comment is told, also when it did a comment after it', async () => {
    const { board, edit, done, facts } = await open()
    const hero = await board.addFrame('Hero')
    const bigger = await done('Bigger', hero, '<h1>Hero</h1>', '<h1>Bigger</h1>')
    await edit(hero, '</main>', '<p>On its own</p></main>')
    const darker = await done('Darker', hero, '<h1>Bigger', '<h1>Darker')
    const told = (await facts([bigger]))!
    expect(told.since.commentIds).toEqual([darker.id])
    expect(told.changedBy).toEqual([{ name: AGENT, isYou: false }])
    /* put back alone, the later comment takes only its own work */
    expect((await facts([darker]))!.changedBy).toEqual([])
  })

  it('two other comments of the agent since go too, and those with the same page from before', async () => {
    const { board, take, edit, solve, facts, putBack, html, solvedBy } = await open()
    const hero = await board.addFrame('Hero')
    const all = [
      await board.comment('Bigger'),
      await board.comment('Darker'),
      await board.comment('Rounder'),
      await board.comment('The same'),
    ]
    const [bigger, darker, rounder, same] = all as [ElementComment, ElementComment, ElementComment, ElementComment]
    await take(...all)
    await edit(hero, '<h1>Hero', '<h1>Bigger')
    await solve(bigger)
    await edit(hero, '<h1>Bigger', '<h1>Darker')
    await solve(darker)
    await edit(hero, '<h1>Darker', '<h1>Rounder')
    await solve(rounder)
    await solve(same)

    const first = (await facts([bigger]))!
    expect([...first.since.commentIds].sort()).toEqual([darker.id, rounder.id, same.id].sort())
    expect([first.since.agents, first.along, first.changedBy]).toEqual([[AGENT], [], []])
    const third = (await facts([rounder]))!
    expect([third.along, third.since.commentIds]).toEqual([[same.id], []])

    await putBack([rounder])
    expect(await html(hero)).toBe(page('Hero').replace('<h1>Hero', '<h1>Darker'))
    expect(await solvedBy(...all)).toEqual([AGENT, AGENT, 'open', 'open'])
    /* what is open again is not counted a second time */
    expect((await facts([bigger]))!.since.commentIds).toEqual([darker.id])
    await putBack([bigger])
    expect(await html(hero)).toBe(page('Hero'))
    expect(await solvedBy(...all)).toEqual(['open', 'open', 'open', 'open'])
    expect(await facts([darker])).toBeNull()
  })

  it('a comment done while one is asked makes it ask again', async () => {
    const { board, done, facts, press, html, solvedBy } = await open()
    const hero = await board.addFrame('Hero')
    const bigger = await done('Bigger', hero, '<h1>Hero', '<h1>Bigger')
    const told = (await facts([bigger]))!
    const darker = await done('Darker', hero, '<h1>Bigger', '<h1>Darker')
    const late = await press([bigger], told.told)
    expect(late.status).toBe(409)
    const now = ((await late.json()) as PutBackRefusal).facts!
    expect(now.since).toEqual({ commentIds: [darker.id], agents: [AGENT] })
    expect(await html(hero)).toContain('<h1>Darker')
    expect(await solvedBy(bigger, darker)).toEqual([AGENT, AGENT])
    expect((await press([bigger], now.told)).status).toBe(200)
    expect(await solvedBy(bigger, darker)).toEqual(['open', 'open'])
    expect(await html(hero)).toBe(page('Hero'))
  })

  it('nothing is put back while an agent is at work on the frame, for a comment or for a card', async () => {
    const { board, on, call, take, edit, solve, done, facts, press, html, solvedBy } = await open()
    const hero = await board.addFrame('Hero')
    const bigger = await done('Bigger', hero, '<h1>Hero', '<h1>Bigger')
    const told = (await facts([bigger]))!
    const darker = await board.comment('Darker')
    await take(darker)
    await edit(hero, '<h1>Bigger', '<h1>Darker')

    const busy = (await facts([bigger]))!
    expect(busy.busy).toBe(AGENT)
    /* the page from before is there all the same, to look at */
    expect(busy.before).toEqual(told.before)
    const refused = await press([bigger], busy.told)
    expect([refused.status, ((await refused.json()) as PutBackRefusal).busy]).toEqual([409, AGENT])
    expect(await html(hero)).toContain('<h1>Darker')
    expect(await solvedBy(bigger)).toEqual([AGENT])
    await solve(darker)
    expect((await facts([bigger]))!.busy).toBeUndefined()

    const run = await board.runOf(await board.queueCard('Polish the hero'), 'queued')
    await call('claim_card', { ...on, run_id: run.id })
    await edit(hero, '<h1>Darker', '<h1>Polished')
    expect((await facts([bigger]))!.busy).toBe(AGENT)
    await call('finish_card', { ...on, run_id: run.id, outcome: 'done', summary: 'Polished.' })
    const after = (await facts([bigger]))!
    expect(after.busy).toBeUndefined()
    /* what it did for the card is no comment's work: it is named */
    expect(after.changedBy).toEqual([{ name: AGENT, isYou: false }])
  })

  it('the comments left since keep their thing, and one whose thing was not there stays in the list', async () => {
    const { owner, board, done, facts, putBack, html } = await open()
    const hero = await board.addFrame('Hero')
    const bigger = await done('Bigger', hero, '</h1>', '</h1><h2>Second</h2>')
    const tall = await done('Taller', hero, '</h2>', '</h2><aside>New</aside>')
    /* the h2 was there before "Taller", the aside was not */
    const leave = async (words: string, selector: string) => {
      const stamped = await owner.post(`/api/frames/${hero.id}/element-id`, { selector })
      const { elementId } = (await stamped.json()) as { elementId: string }
      const res = await owner.post(`/api/frames/${hero.id}/comments`, { text: words, elementId, selector, x: 4, y: 4 })
      return (await res.json()) as ElementComment
    }
    const kept = await leave('Left on the second', 'body > main > h2')
    const lost = await leave('Left on the new one', 'body > main > aside')
    expect((await facts([tall]))!.changedBy).toEqual([])

    await putBack([tall])
    expect(await html(hero)).toContain(`<h2 data-doop-id="${kept.elementId}">Second</h2>`)
    expect(await html(hero)).not.toContain('<aside')
    for (const comment of [kept, lost]) {
      const now = await board.commentNow(comment.id)
      expect(now).toMatchObject({ elementId: comment.elementId, text: comment.text })
      expect(now!.resolvedAt).toBeUndefined()
    }
    expect((await board.commentNow(bigger.id))!.resolvedBy).toBe(AGENT)
  })

  it('two frames go back together and one that was made goes, with its comments, or none moves', async () => {
    const { owner, board, on, call, take, edit, solve, facts, press, putBack, html, solvedBy } = await open()
    const [hero, about] = [await board.addFrame('Hero'), await board.addFrame('About')]
    const price = await board.comment('A price page')
    await take(price)
    await edit(hero, '<h1>Hero', '<h1>Cheap')
    await edit(about, '<h1>About', '<h1>Fair')
    await call('create_frame', { ...on, name: 'Price', html: page('Price') })
    await solve(price)
    const made = (await board.frames()).find((frame) => frame.name === 'Price')!
    const left = (await (
      await owner.post(`/api/frames/${made.id}/comments`, { text: 'Too dear', x: 5, y: 5 })
    ).json()) as ElementComment

    const told = (await facts([price]))!
    expect(told.before.map((b) => [b.frameId, !!b.versionId]).sort()).toEqual(
      [
        [hero.id, true],
        [about.id, true],
        [made.id, false],
      ].sort(),
    )
    expect([told.goingComments, told.changedBy]).toEqual([1, []])
    const result = await putBack([price])
    expect(result.restored.map((r) => r.frame.id).sort()).toEqual([hero.id, about.id].sort())
    expect(result.deleted.map((f) => f.id)).toEqual([made.id])
    expect([await html(hero), await html(about), await html(made)]).toEqual([page('Hero'), page('About'), undefined])
    expect(await board.commentNow(left.id)).toBeUndefined()
    /* ⌘Z of the person who pressed brings the frame back by its id, and its comments with it */
    const [gone] = result.deleted
    expect((await owner.post(`/api/canvases/${board.canvasId}/frames`, gone)).status).toBe(200)
    expect((await board.commentNow(left.id))?.text).toBe('Too dear')
    expect(await solvedBy(price)).toEqual(['open'])

    /* one of its frames is gone, and its history with it: none goes back */
    const both = await board.comment('Both')
    await take(both)
    await edit(hero, '<h1>Hero', '<h1>One')
    await edit(about, '<h1>About', '<h1>Two')
    await solve(both)
    const before = (await facts([both]))!
    await owner.delete(`/api/frames/${about.id}`)
    expect(await facts([both])).toBeNull()
    expect((await press([both], before.told)).status).toBe(409)
    expect(await html(hero)).toContain('<h1>One')
    expect(await solvedBy(both)).toEqual([AGENT])
  })

  it('"Undo" of an ask puts back all that it did, and opens them all', async () => {
    const { board, on, call, take, edit, solve, facts, putBack, html, solvedBy } = await open()
    const hero = await board.addFrame('Hero')
    const all = [await board.comment('Bigger'), await board.comment('A photo'), await board.comment('Nothing to do')]
    const [bigger, photo, nothing] = all as [ElementComment, ElementComment, ElementComment]
    await take(...all)
    await edit(hero, '<h1>Hero', '<h1>Bigger')
    await solve(bigger)
    await edit(hero, '<h1>Bigger', '<h1>Half a photo')
    await call('resolve_comment', { ...on, comment_id: photo.id, not_done: 'No photo here.' })
    await solve(nothing)

    const told = (await facts(all))!
    expect([told.changedBy, told.since.commentIds, told.along]).toEqual([[], [], []])
    await putBack(all)
    expect(await html(hero)).toBe(page('Hero'))
    expect(await solvedBy(...all)).toEqual(['open', 'open', 'open'])
  })

  /** A comment on the title of a page, with two ideas of the agent for it. */
  async function ideas(words = 'Show me two ideas') {
    const all = await open()
    const { owner, board, on, call, take } = all
    const hero = await board.addFrame('Hero')
    const made = await owner.post(`/api/frames/${hero.id}/comments`, {
      selector: 'body > main > h1',
      x: 40,
      y: 40,
      text: words,
    })
    const comment = (await made.json()) as ElementComment
    await take(comment)
    const two = [1, 2].map((n) => `<h${n} class="idea">Idea ${'AB'[n - 1]}</h${n}>`)
    const gives = () =>
      call('reply_to_comment', { ...on, comment_id: comment.id, text: 'A is loud, B is quiet.', ideas: two })
    await gives()
    const answers = async () => (await board.thread(comment.id)).filter((c) => c.parentId).sort((a, b) => a.at - b.at)
    const asked = async () => (await answers()).filter((c) => c.question).at(-1)!
    const press = async (more: { take?: string; isSure?: boolean } = {}, by = owner) =>
      by.post(`/api/comments/${comment.id}/ideas`, { question: (await asked()).id, ...more })
    const now = async () => (await board.commentNow(comment.id))!
    const run = async () => (await board.runs()).find((r) => r.kind === 'review')!
    return { ...all, hero, comment, gives, answers, asked, press, now, run }
  }

  it('an idea taken is a change of the agent, with the page just before as its "before", and it can be chosen again', async () => {
    const { owner, board, hero, comment, press, now, asked, run, html, facts, putBack, byHand } = await ideas()
    expect(await html(hero)).toContain('>Hero</h1>')
    expect((await run()).state).toBe('needs_input')
    /* somebody writes elsewhere in the page: that is no change of the title */
    await byHand(hero, '</main>', '<p>Tea</p></main>')
    const before = await html(hero)
    const res = await press({ take: 'A' })
    expect(res.status).toBe(200)
    expect(await html(hero)).toMatch(/<h1 class="idea" data-doop-id="[^"]+">Idea A<\/h1><p>Tea<\/p>/)
    expect(await now()).toMatchObject({ resolvedBy: AGENT, resolvedAt: expect.any(Number) as number })
    expect((await asked()).question).toMatchObject({ kind: 'ideas', ended: { took: 'A', by: 'Olive' } })
    expect((await board.frame(hero.id))!.updatedBy).toBe(AGENT)
    expect((await run()).state).toBe('done')
    expect((await press({ take: 'B' })).status).toBe(409)

    /* "before" is the page with that paragraph, and nobody else's work goes with it */
    expect(await facts([comment])).toMatchObject({ changedBy: [], since: { commentIds: [] } })
    await putBack([comment])
    expect(await html(hero)).toBe(before)
    expect((await now()).resolvedAt).toBeUndefined()
    expect((await asked()).question).not.toHaveProperty('ended')
    expect((await run()).state).toBe('needs_input')
    expect((await press({ take: 'B' })).status).toBe(200)
    expect(await html(hero)).toContain('Idea B</h2>')
    expect((await asked()).question).toMatchObject({ ended: { took: 'B', by: 'Olive' } })
    expect(owner).toBeDefined()
  })

  it('two others: the agent is asked with both codes, the first ones can be taken until it gives them', async () => {
    const { on, call, comment, press, asked, answers, now, gives, run, html, hero } = await ideas()
    const [first, res] = [await asked(), await press()]
    expect(res.status).toBe(200)
    expect((await answers()).map((c) => `${c.from}: ${c.text}`)).toEqual([
      `${AGENT}: A is loud, B is quiet.`,
      'Olive: Two others, please.',
    ])
    expect(await now()).toMatchObject({ forAgent: true, targetAgent: AGENT })
    expect((await press()).status).toBe(409)
    const read = await call('get_review', { ...on, comment_ids: [comment.id], claim: true, include_images: false })
    for (const words of ['Two others', 'Idea A</h1>', 'Idea B</h2>']) expect(read).toContain(words)
    expect((await run()).state).toBe('running')
    /* new ones take the place of the first */
    await gives()
    const second = await asked()
    expect(second.id).not.toBe(first.id)
    expect((await answers()).find((c) => c.id === first.id)!.question).toMatchObject({ ended: {} })
    expect((await run()).state).toBe('needs_input')

    /* nobody gave others yet: one of these is taken, and the agent hears who decided */
    expect((await press()).status).toBe(200)
    await call('get_review', { ...on, comment_ids: [comment.id], claim: true, include_images: false })
    expect((await press({ take: 'B' })).status).toBe(200)
    expect(await html(hero)).toContain('Idea B</h2>')
    await expect(gives()).rejects.toThrow('“Olive” took idea B')
    expect(await call('resolve_comment', { ...on, comment_id: comment.id })).toContain('took idea B')
    expect((await run()).state).toBe('done')
  })

  it('of two people at once the first one decides, and the other reads who did', async () => {
    const { owner, board, hero, press, asked, html } = await ideas()
    const ines = await signUp('Inès')
    await owner.patch(`/api/canvases/${board.canvasId}`, { linkAccess: 'edit' })
    const both = await Promise.all([press({ take: 'A' }, ines), press({ take: 'B' })])
    expect(both.map((r) => r.status).sort()).toEqual([200, 409])
    const isInes = both[0].status === 200
    expect((await asked()).question).toMatchObject({
      ended: isInes ? { took: 'A', by: 'Inès' } : { took: 'B', by: 'Olive' },
    })
    expect(await html(hero)).toContain(isInes ? 'Idea A' : 'Idea B')
    const reader = await signUp('Rita')
    await owner.patch(`/api/canvases/${board.canvasId}`, { linkAccess: 'comment' })
    expect((await press({ take: 'A' }, reader)).status).toBe(403)
  })

  it('a thing changed since asks first, and one that is gone takes no idea', async () => {
    const { hero, press, asked, now, html, byHand } = await ideas()
    await byHand(hero, '>Hero</h1>', '>Hero!</h1>')
    const res = await press({ take: 'A' })
    expect([res.status, ((await res.json()) as { changed?: boolean }).changed]).toEqual([409, true])
    expect([(await now()).resolvedAt, await html(hero)]).toEqual([undefined, expect.stringContaining('>Hero!</h1>')])
    const all = (await html(hero))!
    await byHand(hero, all.match(/<h1.*<\/h1>/)![0], '')
    const gone = await press({ take: 'A', isSure: true })
    expect([gone.status, ((await gone.json()) as { gone?: boolean }).gone]).toEqual([409, true])
    expect((await asked()).question).not.toHaveProperty('ended')
    await byHand(hero, '</main>', `${all.match(/<h1.*<\/h1>/)![0]}</main>`)
    expect((await press({ take: 'A', isSure: true })).status).toBe(200)
    expect(await html(hero)).toContain('Idea A</h1></main>')
  })

  it('ideas outlive a restart, also while the agent looks for two others', async () => {
    const { board, press, asked, now, hero } = await ideas()
    await press()
    await server.crash()
    server = await startServer(env, server.dataDir)
    expect((await asked()).question).toMatchObject({ kind: 'ideas', others: expect.any(String) as string })
    expect((await now()).questionId).toBeUndefined()
    expect((await press({ take: 'A' })).status).toBe(200)
    expect((await board.frame(hero.id))!.html).toContain('Idea A')
  })
})
