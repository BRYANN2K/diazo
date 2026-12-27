import { createServer, type Server as HttpServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { openThreadCount, pageThreads, shownComments, threadState } from '../src/lib/comments'
import { isComposingEnter } from '../src/lib/keys'
import { useStore } from '../src/lib/store'
import { COMMENT_WINDOW, keptComments } from '../shared/comments'
import type { Canvas, ElementComment, Frame } from '../shared/types'
import { Client, startServer, type Room, type Server } from './harness.ts'
import { RunBoard } from './runRig.ts'

/**
 * The Comments panel lists the threads on the page in view — pinned to its
 * frames or to the canvas itself: replies fold under their root, resolved
 * roots read as resolved, and the rail badge counts only the open ones.
 */

const frame = (id: string, pageId?: string) => ({
  id,
  canvasId: 'c',
  name: id,
  x: 0,
  y: 0,
  width: 10,
  height: 10,
  html: '',
  ...(pageId ? { pageId } : {}),
})
const canvas = {
  id: 'c',
  name: 'c',
  pages: [
    { id: 'p1', name: 'Page 1' },
    { id: 'p2', name: 'Page 2' },
  ],
  frames: [frame('legacy'), frame('hero', 'p1'), frame('pricing', 'p2')],
} as unknown as Canvas

function comment(id: string, frameId: string, at: number, extra: Partial<ElementComment> = {}): ElementComment {
  return { id, canvasId: 'c', frameId, elementId: 'h1h1h1', snippet: '', from: 'Ada', text: id, at, ...extra }
}

/* a comment pinned to a point on the canvas: a page and world coordinates, no frame */
function canvasComment(id: string, pageId: string, at: number, extra: Partial<ElementComment> = {}): ElementComment {
  return { id, canvasId: 'c', pageId, x: 10, y: 20, snippet: '', from: 'Ada', text: id, at, ...extra }
}

/* the store keeps comments newest first */
const comments: ElementComment[] = [
  comment('reply-late', 'hero', 50, { parentId: 'root-a' }),
  comment('root-c', 'pricing', 40),
  comment('root-b', 'legacy', 30, { resolvedAt: 35, resolvedBy: 'Bob' }),
  comment('reply-early', 'hero', 20, { parentId: 'root-a' }),
  comment('orphan', 'hero', 15, { parentId: 'gone' }),
  comment('root-a', 'hero', 10),
]

describe('pageThreads', () => {
  it('groups replies under their root, oldest first, and drops orphans', () => {
    const threads = pageThreads(comments, canvas, 'p1')
    const a = threads.find((t) => t.root.id === 'root-a')
    expect(a?.replies.map((r) => r.id)).toEqual(['reply-early', 'reply-late'])
    expect(a?.frame?.name).toBe('hero')
    expect(threads.some((t) => t.root.id === 'orphan')).toBe(false)
  })

  it('keeps to the page in view, counting frames without a pageId as the first page', () => {
    expect(pageThreads(comments, canvas, 'p1').map((t) => t.root.id)).toEqual(['root-a', 'root-b'])
    expect(pageThreads(comments, canvas, 'p2').map((t) => t.root.id)).toEqual(['root-c'])
    expect(pageThreads(comments, canvas, null).map((t) => t.root.id)).toEqual(['root-a', 'root-b'])
    expect(pageThreads(comments, null, 'p1')).toEqual([])
  })

  it('orders threads by their latest activity and reads resolution off the root', () => {
    const [first, second] = pageThreads(comments, canvas, 'p1')
    expect(first?.lastAt).toBe(50)
    expect(second?.lastAt).toBe(30)
    expect(threadState(first!)).toBe('open')
    expect(threadState(second!)).toBe('resolved')
  })
})

describe('isComposingEnter', () => {
  /* the panel's reply field sends on Enter, except the Enter that confirms
     an IME composition — that one is still choosing characters */
  it('lets a plain Enter send and holds a composition Enter back', () => {
    expect(isComposingEnter({ key: 'Enter', keyCode: 13, nativeEvent: { isComposing: false } })).toBe(false)
    expect(isComposingEnter({ key: 'Enter', keyCode: 13, nativeEvent: { isComposing: true } })).toBe(true)
    /* Safari: composition already ended, only the keyCode gives it away */
    expect(isComposingEnter({ key: 'Enter', keyCode: 229, nativeEvent: { isComposing: false } })).toBe(true)
    expect(isComposingEnter({ key: 'a', keyCode: 229, nativeEvent: { isComposing: true } })).toBe(false)
  })
})

describe('openThreadCount', () => {
  it('counts only unresolved roots on the page', () => {
    expect(openThreadCount(comments, canvas, 'p1')).toBe(1)
    expect(openThreadCount(comments, canvas, 'p2')).toBe(1)
    expect(openThreadCount([], canvas, 'p1')).toBe(0)
  })
})

describe('comments pinned to the canvas', () => {
  const mixed: ElementComment[] = [
    canvasComment('pin-reply', 'p2', 70, { parentId: 'pin-b' }),
    canvasComment('pin-b', 'p2', 60),
    canvasComment('pin-a', 'p1', 45),
    ...comments,
  ]

  it('lists them on their page without a frame, replies folded under the root', () => {
    const p1 = pageThreads(mixed, canvas, 'p1')
    expect(p1.map((t) => t.root.id)).toEqual(['root-a', 'pin-a', 'root-b'])
    expect(p1.find((t) => t.root.id === 'pin-a')?.frame).toBeUndefined()
    const p2 = pageThreads(mixed, canvas, 'p2')
    expect(p2.map((t) => t.root.id)).toEqual(['pin-b', 'root-c'])
    expect(p2[0]?.replies.map((r) => r.id)).toEqual(['pin-reply'])
    expect(p2[0]?.lastAt).toBe(70)
  })

  it('counts them in the open badge', () => {
    expect(openThreadCount(mixed, canvas, 'p1')).toBe(2)
    expect(openThreadCount(mixed, canvas, 'p2')).toBe(2)
    expect(openThreadCount([canvasComment('done', 'p1', 1, { resolvedAt: 2 })], canvas, 'p1')).toBe(0)
  })
})

/* a hundred and twenty comments after the ones a test is about, all solved: an open one stays */
const LATER = Array.from({ length: 120 }, (_, i) => canvasComment(`later-${i}`, 'p1', 1000 + i, { resolvedAt: 9000 }))
const old = (extra: Partial<ElementComment> = {}) => [
  canvasComment('old', 'p2', 1, extra),
  canvasComment('old-first', 'p2', 2, { ...extra, parentId: 'old' }),
  canvasComment('old-second', 'p2', 3, { ...extra, parentId: 'old' }),
]
const OLD_IDS = ['old-second', 'old-first', 'old']

describe('what the browser keeps', () => {
  /** The store of a tab that saw these arrive, oldest first, by id, newest first. */
  function arrived(...arriving: ElementComment[]): string[] {
    useStore.setState({ comments: [] })
    for (const c of arriving) useStore.getState().upsertComment(c)
    return useStore.getState().comments.map((c) => c.id)
  }
  const newest = LATER.slice(-COMMENT_WINDOW)
    .map((c) => c.id)
    .reverse()

  it('keeps an open comment and its two answers, a hundred and twenty comments later', () => {
    expect(arrived(...old(), ...LATER)).toEqual([...newest, ...OLD_IDS])
    const { comments: kept } = useStore.getState()
    expect(openThreadCount(kept, canvas, 'p2')).toBe(1)
    expect(pageThreads(kept, canvas, 'p2')[0]?.replies.map((r) => r.id)).toEqual(['old-first', 'old-second'])
  })

  it('lets a solved one go whole', () => {
    expect(arrived(...old({ resolvedAt: 9 }), ...LATER)).toEqual(newest)
  })

  it('lets one go once it is solved, at the next comment', () => {
    arrived(...old(), ...LATER)
    for (const c of old({ resolvedAt: 9 })) useStore.getState().upsertComment(c)
    expect(useStore.getState().comments).toHaveLength(COMMENT_WINDOW + 3)
    useStore.getState().upsertComment(canvasComment('next', 'p1', 5000, { resolvedAt: 9000 }))
    expect(useStore.getState().comments.map((c) => c.id)).toEqual(['next', ...newest.slice(0, -1)])
  })

  it('keeps every comment of a review, done or not', () => {
    const mark = canvasComment('mark', 'p1', 1, { reviewId: 'r1', resolvedAt: 9 })
    expect(arrived(mark, ...LATER)).toEqual([...newest, 'mark'])
  })
})

describe('keptComments', () => {
  const ids = (list: ElementComment[], inReview: (c: ElementComment) => boolean = () => false) =>
    keptComments([...list].reverse(), inReview).map((c) => c.id)

  it('keeps the whole of a solved thread while one of its messages is among the newest', () => {
    const [root, first, second] = old({ resolvedAt: 9 })
    const late = { ...second!, at: 1050 }
    const list = [root!, first!, ...LATER.slice(0, 50), late, ...LATER.slice(50)]
    expect(ids(list).slice(-2)).toEqual(['old-first', 'old'])
    expect(ids(list)).toContain('old-second')
  })

  it('leaves the thread open when an answer alone is solved', () => {
    const [root, first, second] = old()
    expect(ids([root!, { ...first!, resolvedAt: 9 }, second!, ...LATER]).slice(-3)).toEqual(OLD_IDS)
  })

  it('drops an answer without its comment, and gives its place to another', () => {
    const orphan = canvasComment('orphan', 'p1', 9000, { parentId: 'gone' })
    const kept = ids([...LATER, orphan])
    expect(kept).toHaveLength(COMMENT_WINDOW)
    expect(kept).not.toContain('orphan')
    expect(ids([orphan])).toEqual([])
  })

  it('changes nothing for a hundred comments or fewer', () => {
    const list = [...old({ resolvedAt: 9 }), ...LATER.slice(0, 97)]
    expect(ids(list)).toEqual(list.map((c) => c.id).reverse())
  })
})

describe('a drawing over a deleted frame', () => {
  const drawing = canvasComment('drawing', 'p1', 5, { ink: { frameId: 'gone' } as never })
  const answer = canvasComment('answer', 'p1', 6, { parentId: 'drawing' })

  it('is in no list and in no count, with its answer, until the frame is back', () => {
    const here = { ...canvas, frames: [...canvas.frames, frame('gone', 'p1')] } as Canvas
    expect([pageThreads([answer, drawing], canvas, 'p1'), openThreadCount([drawing], canvas, 'p1')]).toEqual([[], 0])
    expect(pageThreads([answer, drawing], here, 'p1')[0]?.replies).toEqual([answer])
    expect(shownComments({ comments: [answer, drawing], canvas })).toEqual([])
    expect(shownComments({ comments: [answer, drawing], canvas: here })).toEqual([answer, drawing])
  })

  it('gives the same list while a frame is only moved', () => {
    const comments = [drawing, canvasComment('note', 'p1', 1)]
    const first = shownComments({ comments, canvas })
    const moved = { ...canvas, frames: canvas.frames.map((f) => ({ ...f, x: 9 })) }
    expect(shownComments({ comments, canvas: moved })).toBe(first)
  })
})

/* The real server (./harness.ts), with two people, an agent and what listens to a
   webhook. In one process and by the piece: tests/frameComesBack.test.ts. */
describe('a frame deleted and brought back', () => {
  let server: Server
  let ann: Client
  let ben: Client
  let key: string
  let canvasId: string
  let pageId: string
  let hook: HttpServer
  /** what the webhook heard */
  const hooked: string[] = []
  const rooms: Room[] = []

  const json = async <T>(answer: Promise<Response>) => (await (await answer).json()) as T
  const SHAPE = { name: 'Hero', html: '<h1>Hero</h1><p>One</p>', x: 0, y: 0, width: 400, height: 300 }
  const make = (more: object = {}, by = ann) =>
    json<Frame>(by.post(`/api/canvases/${canvasId}/frames`, { ...SHAPE, ...more }))
  const remove = async (id: string, by = ann) => expect((await by.delete(`/api/frames/${id}`)).status).toBe(200)
  const say = (frameId: string, text: string, by = ann) =>
    json<ElementComment>(by.post(`/api/frames/${frameId}/comments`, { selector: 'h1', x: 5, y: 5, text }))
  const draw = (frameId: string, by = ann) =>
    json<ElementComment>(
      by.post(`/api/canvases/${canvasId}/marks`, {
        pageId,
        frameId,
        strokes: [
          {
            kind: 'pen',
            points: [
              { x: 20, y: 20 },
              { x: 90, y: 50 },
            ],
          },
        ],
      }),
    )
  const enter = async (by: Client) => {
    const room = await by.room(canvasId)
    rooms.push(room)
    return room
  }
  /** The comments a page has in the end: those it opened with, then those it heard. */
  const has = (room: Room) => {
    const init = room.messages.find((m) => m.type === 'init')!.comments as ElementComment[]
    const later = room.messages.flatMap((m) => (m.type === 'comment' ? [m.comment as ElementComment] : []))
    return new Set([...init, ...later].map((c) => c.id))
  }
  const agentReads = async <T>(name: string, args: object = {}) => {
    const res = await fetch(`${server.base}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: { canvas_id: canvasId, ...args } },
      }),
    })
    const { result } = (await res.json()) as { result: { content: { text: string }[] } }
    return result.content[0]!.text as T
  }
  const agentHas = async () =>
    (JSON.parse(await agentReads<string>('get_comments')) as ElementComment[]).map((c) => c.id).sort()
  const spent = async (by = ann) => (await json<{ used: number }>(by.get('/api/agent-allowance'))).used

  beforeAll(async () => {
    hook = createServer((req, res) => {
      let body = ''
      req.on('data', (chunk) => (body += chunk))
      req.on('end', () => {
        hooked.push(
          (JSON.parse(body) as { event?: string; type?: string }).event ?? String(req.headers['x-doop-event']),
        )
        res.end('ok')
      })
    })
    await new Promise<void>((done) => hook.listen(0, '127.0.0.1', done))
    server = await startServer({ ANTHROPIC_API_KEY: '', RESIDENT_TASK_LIMIT: '25', WEBHOOK_ALLOW_PRIVATE_URLS: 'true' })
    ;[ann, ben] = await Promise.all([
      new Client(server).signUp('back-ann@test.dev', 'Ann'),
      new Client(server).signUp('back-ben@test.dev', 'Ben'),
    ])
    const made = await json<Canvas>(ann.post('/api/canvases', { name: 'Back' }))
    canvasId = made.id
    pageId = made.pages![0]!.id
    await ann.patch(`/api/canvases/${canvasId}`, { linkAccess: 'edit' })
    key = (await json<{ secret: string }>(ann.post('/api/agent-keys', { name: 'Reader' }))).secret
    const url = `http://127.0.0.1:${(hook.address() as AddressInfo).port}/`
    const events = ['frame.created', 'comment.created', 'comment.replied', 'comment.resolved']
    expect((await ann.post('/api/webhooks', { url, events })).status).toBe(200)
  }, 70_000)

  afterAll(() => {
    for (const room of rooms) room.close()
    server?.stop()
    hook?.close()
  })

  it('gives its comments to nobody, then to everybody again, and tells nobody twice', async () => {
    const { id } = await make()
    const early = await enter(ben)
    const open = await say(id, '@Diazo make it bigger')
    const answer = await json<ElementComment>(ben.post(`/api/comments/${open.id}/replies`, { text: 'Yes' }))
    const solved = await say(id, 'Done')
    await ann.post(`/api/comments/${solved.id}/resolve`)
    const drawn = await draw(id)
    const all = [open, answer, solved, drawn].map((c) => c.id).sort()
    expect(await agentHas()).toEqual(all)
    const written = ['comment.created', 'comment.created', 'comment.created', 'comment.replied', 'comment.resolved']
    await expect.poll(() => [...hooked].sort()).toEqual([...written, 'frame.created'])
    const tasks = await spent()

    await remove(id)
    expect(await agentHas()).toEqual([])
    const late = await enter(ben)
    expect([...has(late)]).toEqual([])
    hooked.length = 0
    early.messages.splice(1)

    expect((await make({ id })).id).toBe(id)
    expect(await agentHas()).toEqual(all)
    for (const room of [early, late]) await expect.poll(() => [...has(room)].sort()).toEqual(all)
    /* one webhook for the frame, as before; two lines of activity were one; no task */
    await expect.poll(() => hooked).toEqual(['frame.created'])
    const lines = late.messages.filter((m) => m.type === 'activity')
    expect(lines).toHaveLength(1)
    expect(late.messages.filter((m) => m.type === 'run' || m.type === 'status')).toEqual([])
    expect(await spent()).toBe(tasks)
  })

  it('gives a new id when somebody was faster, and says nothing of it', async () => {
    const { id } = await make()
    const comment = await say(id, 'Too small')
    await remove(id)
    const both = await Promise.all([make({ id }), make({ id }, ben)])
    expect(both.filter((f) => f.id === id)).toHaveLength(1)
    const other = both.find((f) => f.id !== id)!
    expect(other).toMatchObject({ name: 'Hero', canvasId })
    expect(await agentHas()).toContain(comment.id)
    for (const frame of both) await remove(frame.id)
    expect(await agentHas()).not.toContain(comment.id)
  })

  describe('its id asked for on the canvas of somebody else', () => {
    let hers: RunBoard
    let his: RunBoard

    beforeAll(async () => {
      hers = await RunBoard.open(ann, 'Private')
      his = await RunBoard.open(ben, 'Elsewhere')
    })

    const askFor = (id: string, board: RunBoard) =>
      json<Frame>(board.client.post(`/api/canvases/${board.canvasId}/frames`, { ...SHAPE, id }))
    const herComments = async () =>
      (JSON.parse(await agentReads<string>('get_comments', { canvas_id: hers.canvasId })) as ElementComment[]).map(
        (c) => c.text,
      )

    /** What he gets for her id, and all that he can read with it. */
    const heGets = async (id: string) => {
      const made = await askFor(id, his)
      const status = async (path: string) => (await ben.get(`/api/frames/${id}/${path}`)).status
      const room = await ben.room(his.canvasId)
      rooms.push(room)
      return {
        hasHerId: made.id === id,
        onHisCanvas: made.canvasId === his.canvasId,
        versions: (await his.versions(made.id)).length,
        comparisons: (await json<unknown[]>(ben.get(`/api/frames/${made.id}/drift`))).length,
        comments: has(room).size,
        herVersions: await status('versions'),
        herComparisons: await status('drift'),
      }
    }
    const NOTHING = {
      ...{ hasHerId: false, onHisCanvas: true, versions: 0, comparisons: 0, comments: 0 },
      ...{ herVersions: 404, herComparisons: 404 },
    }

    it('gives nothing of a frame that somebody deleted, which still comes back at home', async () => {
      const { id } = await hers.addFrame('Home')
      await say(id, 'Between us')
      await remove(id)
      expect(await heGets(id)).toEqual(NOTHING)
      expect((await askFor(id, hers)).id).toBe(id)
      expect(await herComments()).toEqual(['Between us'])
    })

    it('gives nothing of a frame that a run took out, which still comes back at home', async () => {
      const on = { canvas_id: hers.canvasId, agent_name: 'Reader' }
      const run = await hers.runOf(await hers.queueCard('A page of prices'), 'queued')
      await agentReads('claim_card', { ...on, run_id: run.id })
      await agentReads('create_frame', { ...on, name: 'Pricing', html: SHAPE.html })
      await agentReads('finish_card', { ...on, run_id: run.id, outcome: 'done', summary: 'One frame.' })
      const id = (await hers.review(run.id)).frames[0]!.frameId
      expect((await hers.decide(run.id, 'revert')).status).toBe(200)
      expect(await hers.frame(id)).toBeUndefined()

      expect(await heGets(id)).toEqual(NOTHING)
      expect((await askFor(id, hers)).id).toBe(id)
      expect((await hers.versions(id)).length).toBeGreaterThan(0)
    })
  })

  it('refuses an edit made on the frame that was deleted', async () => {
    const before = await make()
    await remove(before.id)
    const back = await make({ id: before.id })
    const late = { html: '<h1>Old</h1>', expectedUpdatedAt: before.updatedAt }
    expect((await ben.patch(`/api/frames/${before.id}`, late)).status).toBe(409)
    expect(back.updatedAt).toBeGreaterThan(before.updatedAt)
  })

  it('does not take an id from an agent, nor from somebody who may only look', async () => {
    const { id } = await make()
    await remove(id)
    expect(
      await agentReads<string>('create_frame', { id, name: 'Mine', html: '<p>x</p>', agent_name: 'Reader' }),
    ).toContain('id')
    await ann.patch(`/api/canvases/${canvasId}`, { linkAccess: 'view' })
    expect((await ben.post(`/api/canvases/${canvasId}/frames`, { ...SHAPE, id })).status).toBe(403)
    await ann.patch(`/api/canvases/${canvasId}`, { linkAccess: 'edit' })
    expect((await make({ id })).id).toBe(id)
  })

  /** A drawing whose words ask the agent, which spends one task. */
  const askByDrawing = async (frameId: string, by = ann) => {
    const { id } = await draw(frameId, by)
    expect((await by.patch(`/api/comments/${id}/mark`, { note: '@Diazo do this' })).status).toBe(200)
    return id
  }
  const bothSpent = async () => [await spent(ann), await spent(ben)]

  it('gives back the task of a request that nobody had begun, once, to who paid', async () => {
    const { id } = await make()
    const before = await bothSpent()
    const asked = await askByDrawing(id)
    await askByDrawing(id, ben)
    await askByDrawing(id, ben)
    const paid = [before[0]! + 1, before[1]! + 2]
    expect(await bothSpent()).toEqual(paid)

    await remove(id)
    await expect.poll(bothSpent).toEqual(before)
    /* nothing can be asked on a drawing that is gone, and nothing is paid for it */
    expect((await ann.post(`/api/comments/${asked}/replies`, { text: '@Diazo now' })).status).toBe(404)

    const room = await enter(ben)
    await make({ id })
    const back = () => room.messages.map((m) => m.comment as ElementComment | undefined).find((c) => c?.id === asked)
    await expect.poll(() => back()?.failureReason).toContain('Retry if you still want it.')
    expect(await bothSpent()).toEqual(before)
    await remove(id)
    await make({ id })
    expect(await bothSpent()).toEqual(before)

    await ann.post(`/api/comments/${asked}/retry`)
    expect(await bothSpent()).toEqual([before[0]! + 1, before[1]])
  })

  it('is the same after the server started again in between', async () => {
    const { id } = await make()
    const comment = await say(id, 'Too small')
    const before = await spent()
    await askByDrawing(id)
    await remove(id)
    await expect.poll(() => spent()).toBe(before)
    server.stop({ keepData: true })
    await server.stopped
    server = await startServer({ ANTHROPIC_API_KEY: '', RESIDENT_TASK_LIMIT: '25' }, server.dataDir)
    expect(await agentHas()).not.toContain(comment.id)
    expect((await make({ id })).id).toBe(id)
    expect(await agentHas()).toContain(comment.id)
    expect(await spent()).toBe(before)
  }, 70_000)
})
