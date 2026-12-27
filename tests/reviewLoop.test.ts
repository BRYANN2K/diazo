import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_FRAME_STATUSES, type FrameStatus } from '../shared/frameStatuses.ts'
import { INTENT_OF_COLOR, type MarkColor, type Review } from '../shared/reviewInk.ts'
import type { ElementComment, Frame } from '../shared/types.ts'

/* Comments and the status of a frame: drawing and writing never move it, and
   solving the last open comment of a frame in Changes requested puts it up for
   review again. A review from before is still sent and worked. Nothing but a
   person signs a frame off. Persistence is stubbed; the store, the actions and
   the MCP server are the real ones. */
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
  deleteComment: () => {},
  saveReview: () => {},
  deleteReview: () => {},
  saveActivity: () => {},
  saveDecision: () => {},
  saveProposal: () => {},
  saveFrameVersion: () => {},
  saveComponent: () => {},
}))
vi.mock('../server/resident.ts', () => ({ onFeedback: () => {} }))
vi.mock('../server/distill.ts', () => ({ onDecision: () => {} }))

const actions = await import('../server/actions.ts')
const { store } = await import('../server/store.ts')
const { buildMcpServer } = await import('../server/mcp.ts')
const { parseMarkInput } = await import('../server/reviewInput.ts')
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

/** Send a review that holds these marks. */
function send(canvasId: string, pageId: string, marks: ElementComment[]) {
  const review: Review = {
    id: `review-${++drawings}`,
    canvasId,
    pageId,
    status: 'draft',
    authorName: OWNER.name,
    authorUserId: OWNER.id,
    createdAt: Date.now(),
  }
  actions.hydrateLogs({
    tasks: new Map(),
    feedback: new Map(),
    comments: new Map([[canvasId, marks.map((m) => Object.assign(m, { reviewId: review.id }))]]),
    activity: new Map([[canvasId, []]]),
    decisions: new Map(),
    proposals: new Map(),
    reviews: new Map([[canvasId, [review]]]),
  })
  return actions.sendReview(review.id, OWNER.name, { wakeResident: false, userId: OWNER.id })!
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
      actions.tellWords(drawn.id, { change: actions.lifeOf(drawn).change, mentions: { ids: [], roleText: '' } })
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

describe('a review from before', () => {
  it('sends: each frame with a fix mark moves to Changes requested, the others stay', () => {
    const { canvas, pageId, home, pricing, about } = board()
    actions.setFrameApproval(about.id, true, OWNER)
    send(canvas.id, pageId, [
      mark(pageId, home, 'red', 'Bigger title'),
      mark(pageId, pricing, 'green', 'Keep the cards'),
      mark(pageId, about, 'red', 'Wrong logo'),
    ])
    expect([statusOf(home), statusOf(pricing), statusOf(about)]).toEqual([
      'Changes requested',
      'Draft',
      'Changes requested',
    ])
    expect(store.getFrame(home.id)!.approval).toMatchObject({ statusId: 'changes', approvedBy: 'Bryan' })
    expect(actions.getActivity(canvas.id).map((a) => a.message)).toContain('moved “Home” to Changes requested')
  })

  it('resolves: the last open mark on a frame moves it to Ready for review, never to Approved', () => {
    const { canvas, pageId, home } = board()
    const first = mark(pageId, home, 'red', 'Bigger title')
    const second = mark(pageId, home, 'blue', 'Darker?')
    send(canvas.id, pageId, [first, second])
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
    send(canvas.id, pageId, [keep, idea])
    solve(keep)
    solve(idea)
    expect([statusOf(home), statusOf(pricing)]).toEqual(['Approved', 'Draft'])
  })
})

describe('statuses for agents', () => {
  it('get_review and get_canvas show each frame’s status; resolve_comment moves it for the owner', async () => {
    const { canvas, pageId, home, pricing } = board()
    const fix = mark(pageId, home, 'red', 'Bigger title')
    const review = send(canvas.id, pageId, [fix, mark(pageId, pricing, 'green')])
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
