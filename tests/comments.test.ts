import { createServer, type Server as HttpServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest'
import { Client as McpClient } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import WebSocket from 'ws'
import { openThreadCount, pageThreads, shownComments, threadState } from '../src/lib/comments'
import { isComposingEnter } from '../src/lib/keys'
import { leavingComments } from '../src/lib/leavingComments'
import { useStore } from '../src/lib/store'
import { COMMENT_WINDOW, keptComments } from '../shared/comments'
import type { Review } from '../shared/reviewInk'
import type { Run } from '../shared/runs'
import type { ActivityItem, Canvas, ElementComment, Frame } from '../shared/types'
import { boot, Client, startServer, until, type Room, type Server } from './harness'
import { openPost, type Post } from './post'
import { wakes, type AskRunRig } from './askRunScenario'
import { RunBoard } from './runRig'
import { refuseWrites, startDatabase } from './workerRig'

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

  it('lists one drawn on a frame on the page of that frame, and one drawn off it where it was drawn', () => {
    const ink = { strokes: [], bbox: { x: 0, y: 0, width: 0, height: 0 } }
    const [first] = canvas.frames
    const drawn = [
      canvasComment('on-frame', 'p2', 90, { ink: { ...ink, frameId: first!.id } }),
      canvasComment('off-frame', 'p2', 80, { ink }),
    ]
    const ids = (page: string) => pageThreads(drawn, canvas, page).map((t) => [t.root.id, t.frame?.id])
    expect([ids('p1'), ids('p2')]).toEqual([[['on-frame', first!.id]], [['off-frame', undefined]]])
    expect([openThreadCount(drawn, canvas, 'p1'), openThreadCount(drawn, canvas, 'p2')]).toEqual([1, 1])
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

  it('comes back with it, but not while its author is deleting it here', () => {
    const page = [canvasComment('note', 'p1', 9), canvasComment('older', 'p1', 1)]
    useStore.setState({ comments: page })
    leavingComments.add('drawing')
    useStore.getState().upsertComment(drawing)
    expect(useStore.getState().comments).toEqual(page)
    leavingComments.delete('drawing')
    useStore.getState().upsertComment(drawing)
    expect(useStore.getState().comments.map((c) => c.id)).toEqual(['note', 'drawing', 'older'])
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
  /** How long the words of a comment rest here before the server tells them by itself. */
  const REST = 700
  const ENV = { ANTHROPIC_API_KEY: '', RESIDENT_TASK_LIMIT: '25', DOOP_COMMENT_REST_MS: String(REST) }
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
    server = await startServer({ ...ENV, WEBHOOK_ALLOW_PRIVATE_URLS: 'true' })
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
    /* one webhook for the frame, as before; two lines of activity were one */
    await expect.poll(() => hooked).toEqual(['frame.created'])
    const lines = late.messages.filter((m) => m.type === 'activity')
    expect(lines).toHaveLength(1)
    expect(late.messages.filter((m) => m.type === 'run' || m.type === 'status')).toEqual([])
    /* the task of the request went back with the deletion, and none was spent since */
    expect(await spent()).toBe(tasks - 1)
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
  const answer = (to: ElementComment, text: string, by = ann) =>
    json<ElementComment>(by.post(`/api/comments/${to.id}/replies`, { text }))

  it.each<[string, (frameId: string) => Promise<string>]>([
    ['a clicked comment', async (id) => (await say(id, '@Diazo do this')).id],
    ['an answer', async (id) => (await answer(await say(id, 'Too small'), '@Diazo do this')).parentId!],
    [
      'an answer over MCP',
      async (id) => {
        const { id: comment_id } = await say(id, 'Too small')
        const said = { comment_id, text: '@Diazo do this', agent_name: 'Reader' }
        return (JSON.parse(await agentReads<string>('reply_to_comment', said)) as ElementComment).parentId!
      },
    ],
    [
      'words finished after the click',
      async (id) => {
        const place = { selector: 'h1', x: 5, y: 5, text: '@Diazo do', done: false }
        const made = await json<ElementComment>(ann.post(`/api/frames/${id}/comments`, place))
        await ann.patch(`/api/comments/${made.id}/mark`, { note: '@Diazo do this', done: true })
        return made.id
      },
    ],
  ])('gives back the task of %s, and the one of each Retry', async (_, ask) => {
    const { id } = await make()
    const before = await spent()
    const asked = await ask(id)
    expect(await spent()).toBe(before + 1)
    for (let i = 0; i < 2; i++) {
      await remove(id)
      await expect.poll(() => spent()).toBe(before)
      await make({ id })
      expect(await spent()).toBe(before)
      /* pressed twice, it asks once */
      for (let press = 0; press < 2; press++) {
        const again = await json<ElementComment>(ann.post(`/api/comments/${asked}/retry`))
        expect(again).not.toHaveProperty('failedAt')
        expect(await spent()).toBe(before + 1)
      }
    }
  })

  it('tells nobody of words that were not finished before their frame is back', async () => {
    const { id } = await make()
    const place = { selector: 'h1', x: 5, y: 5, text: '@Diazo hal', done: false }
    const made = await json<ElementComment>(ann.post(`/api/frames/${id}/comments`, place))
    const before = await spent()
    hooked.length = 0
    await remove(id)
    expect((await ann.patch(`/api/comments/${made.id}/mark`, { done: true })).status).toBe(200)
    await new Promise((done) => setTimeout(done, REST + 200))
    expect([hooked, await spent()]).toEqual([[], before])
    await make({ id })
    await expect.poll(() => hooked, { timeout: REST + 3000 }).toEqual(['frame.created', 'comment.created'])
    expect(await spent()).toBe(before + 1)
  })

  it('refuses the words and the undo of what is about a gone frame, and loses none of it', async () => {
    const { id } = await make()
    const [kept, drawn, binned] = [await say(id, 'Kept'), await draw(id), await draw(id)]
    const onPage = await json<ElementComment>(
      ann.post(`/api/canvases/${canvasId}/marks`, { pageId, strokes: [{ kind: 'pen', points: [{ x: 1, y: 1 }, { x: 9, y: 9 }] }] }), // prettier-ignore
    )
    const undo = async (c: ElementComment) => {
      const res = await ann.post(`/api/comments/${c.id}/restore`, {})
      return { status: res.status, gone: ((await res.json()) as { gone?: string }).gone }
    }
    for (const c of [binned, onPage]) expect((await ann.delete(`/api/comments/${c.id}/mark`)).status).toBe(200)
    await remove(id)
    const words = await ann.patch(`/api/comments/${drawn.id}/mark`, { note: 'Late' })
    expect([words.status, ((await words.json()) as { gone?: string }).gone]).toEqual([409, 'frame'])
    expect(await undo(binned)).toEqual({ status: 409, gone: 'frame' })
    /* one that comes back meanwhile leaves the hidden ones where they are */
    expect((await undo(onPage)).status).toBe(200)
    await make({ id })
    const there = await agentHas()
    for (const c of [kept, drawn, onPage]) expect(there).toContain(c.id)
    expect(there).not.toContain(binned.id)
    expect((await undo(binned)).status).toBe(200)
    expect(await agentHas()).toContain(binned.id)
  })

  it('asks nobody when a request is deleted while its frame is gone, and undone after', async () => {
    const { id } = await make()
    const before = await spent()
    const asked = await askByDrawing(id)
    await remove(id)
    await expect.poll(() => spent()).toBe(before)
    await ann.delete(`/api/comments/${asked}/mark`)
    await make({ id })
    const back = await json<ElementComment>(ann.post(`/api/comments/${asked}/restore`, {}))
    expect(back.failureReason).toContain('Retry if you still want it.')
    expect(await spent()).toBe(before)
  })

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
    server = await startServer(ENV, server.dataDir)
    expect(await agentHas()).not.toContain(comment.id)
    expect((await make({ id })).id).toBe(id)
    expect(await agentHas()).toContain(comment.id)
    expect(await spent()).toBe(before)
  }, 70_000)
})

/* The same comment over the REAL server, with somebody who counts what leaves it:
   a mailbox and a webhook receiver (./post.ts). */
describe('a comment the browser saves', () => {
  /** How long the words rest here before the server tells them by itself. */
  const REST = 700
  let server: Server
  let post: Post
  let ada: Client
  let bob: Client
  let guest: Client
  let room: Room
  let home: { canvasId: string; pageId: string }
  let away: { canvasId: string; pageId: string }

  const url = (at = home) => `/api/canvases/${at.canvasId}/comments`
  const body = (more: Record<string, unknown> = {}, at = home) => ({ pageId: at.pageId, x: 1, y: 2, ...more })
  async function click(more: Record<string, unknown>, by = ada, at = home) {
    const res = await by.post(url(at), body(more, at))
    return { status: res.status, body: (await res.json()) as ElementComment & { error?: string } }
  }
  async function words(id: string, more: Record<string, unknown>, by = ada) {
    const res = await by.patch(`/api/comments/${id}/mark`, more)
    return { status: res.status, body: (await res.json()) as ElementComment & { error?: string } }
  }
  async function saved(at = home): Promise<ElementComment[]> {
    const now = await ada.room(at.canvasId)
    now.close()
    return now.messages.find((m) => m.type === 'init')!.comments as ElementComment[]
  }
  const spent = async (by = ada) => ((await (await by.get('/api/agent-allowance')).json()) as { used: number }).used
  /** Everything that left for the comments with this word in them, once it is quiet. */
  async function left(word: string) {
    /* the clock of a comment, then the time a request takes */
    await new Promise((resolve) => setTimeout(resolve, REST + 400))
    return {
      events: post.events.filter((e) => e.comment?.text.includes(word)).map((e) => e.type),
      mails: post.mails.filter((m) => m.text.includes(word)).map((m) => m.to),
      lines: room.messages.filter((m) => m.type === 'activity' && JSON.stringify(m).includes(word)).length,
    }
  }
  const told = { events: ['comment.created'], mails: ['bob@once.test'], lines: 1 }

  beforeAll(async () => {
    post = await openPost()
    server = await startServer({
      ...post.env,
      DOOP_COMMENT_REST_MS: String(REST),
      RESIDENT_TASK_LIMIT: '25',
      ANTHROPIC_API_KEY: '',
      REQUIRE_EMAIL_VERIFICATION: 'false',
    })
    ada = await new Client(server).signUp('ada@once.test', 'Ada')
    bob = await new Client(server).signUp('bob@once.test', 'Bob')
    guest = await new Client(server).signUp('gil@once.test', 'Gil')
    const make = async (by: Client, name: string) => {
      const made = await (await by.post('/api/canvases', { name })).json()
      return { canvasId: String(made.id), pageId: String(made.pages[0].id) }
    }
    home = await make(ada, 'Home')
    away = await make(bob, 'Away')
    await ada.patch(`/api/canvases/${home.canvasId}`, { linkAccess: 'comment' })
    expect((await ada.post(`/api/canvases/${home.canvasId}/members`, { email: 'bob@once.test' })).status).toBeLessThan(
      300,
    )
    expect((await ada.post('/api/webhooks', { url: post.hook, events: post.kinds })).status).toBe(200)
    room = await bob.room(home.canvasId)
  }, 70_000)

  afterAll(async () => {
    room?.close()
    server?.stop()
    await post?.close()
  })

  it('takes the id the browser gives, and sent twice is one comment, told once, for one task', async () => {
    const before = await spent()
    const whole = { id: 'sent-twice', text: '@Bob ask @ux about twins' }
    const both = await Promise.all([click(whole), click(whole)])
    const again = await click({ ...whole, text: 'Other words' })
    for (const { status, body: got } of [...both, again])
      expect({ status, id: got.id, text: got.text }).toEqual({ status: 200, id: whole.id, text: whole.text })
    expect((await saved()).filter(({ id }) => id === whole.id)).toHaveLength(1)
    expect(await left('twins')).toEqual(told)
    expect(await spent()).toBe(before + 1)
  })

  it('refuses an id that is taken, by somebody else, on another canvas or by a drawing, and says nothing of it', async () => {
    const id = 'taken-id-01'
    expect((await click({ id, text: 'Private' }, bob, away)).status).toBe(200)
    const refused = {
      status: 409,
      body: { error: 'This id is taken. Send the comment again under another one.' },
    }
    expect(await click({ id, text: 'Mine' })).toEqual(refused)
    expect(await click({ id, text: 'Mine' }, bob)).toEqual(refused)
    const drawn = { id, pageId: home.pageId, strokes: [{ kind: 'pen', points: [{ x: 1, y: 1 }, { x: 9, y: 9 }] }] } // prettier-ignore
    expect((await ada.post(`/api/canvases/${home.canvasId}/marks`, drawn)).status).toBe(409)
    expect((await saved()).some((c) => c.id === id)).toBe(false)
  })

  it('refuses an id of another shape, and one whose comment was deleted', async () => {
    for (const id of ['short', 'x'.repeat(33), 'with space', '../../etc', 12345678, ''])
      expect((await click({ id, text: 'Here' })).status, String(id)).toBe(400)
    const { body: made } = await click({ id: 'deleted-01', text: 'Oops', done: false })
    expect((await ada.delete(`/api/comments/${made.id}/mark`)).status).toBe(200)
    expect((await click({ id: 'deleted-01', text: 'Oops' })).status).toBe(410)
    expect((await saved()).some((c) => c.id === 'deleted-01')).toBe(false)
  })

  it('shows unfinished words to the people of the canvas, and tells the rest once they are finished', async () => {
    const before = await spent()
    const { body: made } = await click({ text: '@Bo', done: false })
    await words(made.id, { note: '@Bob ask @ux about whales', done: false })
    await until(() => room.messages.some((m) => (m.comment as ElementComment)?.text?.includes('whales')), 'the words')
    expect(post.events.some((e) => e.comment?.id === made.id)).toBe(false)
    expect(await spent()).toBe(before)
    const finished = await Promise.all([words(made.id, { done: true }), words(made.id, { done: true })])
    expect(finished.map(({ status }) => status)).toEqual([200, 200])
    expect(finished[1]!.body).toMatchObject({ forAgent: true, targetAgent: 'UX Lead' })
    expect(await left('whales')).toEqual(told)
    expect(await spent()).toBe(before + 1)
  })

  it('tells them by itself when nobody says that they are finished', async () => {
    const { body: made } = await click({ text: '@Bob', done: false })
    await words(made.id, { note: '@Bob see the otters', done: false })
    expect(await left('otters')).toEqual(told)
  })

  it('sends comment.created before the answer that ends the wait', async () => {
    const { body: made } = await click({ text: 'Look at the herons', done: false })
    expect((await bob.post(`/api/comments/${made.id}/replies`, { text: 'The herons are fine' })).status).toBe(200)
    expect((await left('herons')).events).toEqual(['comment.created', 'comment.replied'])
  })

  it('saves the name of an agent from somebody who cannot edit as a word', async () => {
    const { status, body: made } = await click({ text: '@ux see the lynx' }, guest)
    expect({ status, text: made.text }).toEqual({ status: 200, text: '@ux see the lynx' })
    const answer = await guest.post(`/api/comments/${made.id}/replies`, { text: '@ux again, the lynx' })
    expect(answer.status).toBe(200)
    for (const one of [made, await answer.json()])
      for (const key of ['forAgent', 'targetAgent']) expect(one).not.toHaveProperty(key)
    expect(await spent(guest)).toBe(0)
  })

  it('says nothing of a comment to its author once the canvas is closed to them', async () => {
    const { body: made } = await click({ text: 'Mind the newts', done: false }, guest)
    expect((await ada.post(`/api/comments/${made.id}/replies`, { text: 'Seen' })).status).toBe(200)
    /* the answer finished the words: to say it again changes nothing */
    expect((await words(made.id, { done: true }, guest)).status).toBe(200)
    await ada.patch(`/api/canvases/${home.canvasId}`, { linkAccess: 'none' })
    const { status, body: closed } = await words(made.id, { done: true }, guest)
    expect({ status, text: closed.text }).toEqual({ status: 403, text: undefined })
    await ada.patch(`/api/canvases/${home.canvasId}`, { linkAccess: 'comment' })
  })

  it('tells nobody again when a deletion is undone, and tells once what waited', async () => {
    const undo = (id: string) => ada.post(`/api/comments/${id}/restore`, {})
    const { body: heard } = await click({ text: '@Bob see the storks', done: false })
    await words(heard.id, { done: true })
    expect(await left('storks')).toEqual(told)
    expect((await ada.delete(`/api/comments/${heard.id}/mark`)).status).toBe(200)
    expect((await undo(heard.id)).status).toBe(200)
    await words(heard.id, { note: '@Bob see the storks again', done: true })

    const { body: waiting } = await click({ text: '@Bob see the terns', done: false })
    await ada.delete(`/api/comments/${waiting.id}/mark`)
    expect((await undo(waiting.id)).status).toBe(200)
    expect(await left('terns')).toEqual(told)
    expect(await left('storks')).toEqual(told)
    const { body: gone } = await click({ text: '@Bob see the gulls', done: false })
    await ada.delete(`/api/comments/${gone.id}/mark`)
    expect(await left('gulls')).toEqual({ events: [], mails: [], lines: 0 })
  })

  it('refuses a sign that is not one, and a click without words', async () => {
    expect((await click({ text: 'Here', done: 'no' })).status).toBe(400)
    expect((await click({ text: '  ', done: false })).status).toBeGreaterThanOrEqual(400)
    const { body: made } = await click({ text: 'Here', done: false })
    expect((await words(made.id, { note: ' ', done: false })).status).toBe(400)
    expect((await saved()).find((c) => c.id === made.id)?.text).toBe('Here')
    /* a click that came whole stays as it is, as before */
    const { body: whole } = await click({ text: 'Whole' })
    expect((await words(whole.id, { note: 'Other' })).status).toBe(409)
  })
})

/* A browser that lost its network sends its comments later, some of them twice. The
   server is a process that can be killed, on a database that can refuse
   (./workerRig.ts), with somebody who counts what leaves it (./post.ts). */
describe('a comment that comes late', () => {
  let database: Awaited<ReturnType<typeof startDatabase>>
  let post: Post
  let server: Server
  let env: Record<string, string>
  let ada: Client
  let bob: Client
  let canvasId: string
  let pageId: string
  let frameId: string

  const json = async (res: Promise<Response>) => {
    const answer = await res
    return { status: answer.status, body: (await answer.json()) as Record<string, unknown> }
  }
  const click = (id: string, more: Record<string, unknown> = {}, by = ada) =>
    json(by.post(`/api/canvases/${canvasId}/comments`, { id, pageId, x: 1, y: 2, text: 'Here', ...more }))
  const draw = (id: string, more: Record<string, unknown> = {}, by = ada) =>
    json(
      by.post(`/api/canvases/${canvasId}/marks`, {
        id,
        pageId,
        frameId,
        done: false,
        strokes: [{ kind: 'arrow', points: [{ x: 10, y: 10 }, { x: 60, y: 40 }] }], // prettier-ignore
        ...more,
      }),
    )
  const words = (id: string, more: Record<string, unknown>, by = ada) =>
    json(by.patch(`/api/comments/${id}/mark`, more))
  const bin = (id: string, by = ada) => json(by.delete(`/api/comments/${id}/mark`))
  const undo = (id: string) => json(ada.post(`/api/comments/${id}/restore`, {}))
  /** What somebody who opens the canvas now gets. */
  async function opened() {
    const room = await ada.room(canvasId)
    room.close()
    return room.messages.find((m) => m.type === 'init')!
  }
  const comments = async () => (await opened()).comments as ElementComment[]
  const kept = async (id: string) => (await comments()).find((c) => c.id === id)
  const refuse = () => refuseWrites(database.pg, 'comments')
  /** The process is killed, so only what the database has is left. */
  async function restart() {
    await server.crash()
    server = await boot(env, server.dataDir)
  }
  /** What left for the comments with this word, once it is quiet. */
  async function left(word: string) {
    await new Promise((resolve) => setTimeout(resolve, 600))
    const lines = (await opened()).activity as unknown[]
    return {
      events: post.events.filter((e) => e.comment?.text.includes(word)).map((e) => e.type),
      mails: post.mails.filter((m) => m.text.includes(word)).map((m) => m.to),
      lines: lines.filter((line) => JSON.stringify(line).includes(word)).length,
    }
  }
  const spent = async () => ((await json(ada.get('/api/agent-allowance'))).body as { used: number }).used

  beforeAll(async () => {
    ;[database, post] = await Promise.all([startDatabase(), openPost()])
    env = {
      ...post.env,
      DATABASE_URL: database.pg.url,
      RESIDENT_TASK_LIMIT: '25',
      ANTHROPIC_API_KEY: '',
      REQUIRE_EMAIL_VERIFICATION: 'false',
    }
    server = await boot(env, undefined, inject('templateDir'))
    ada = await new Client(server).signUp('ada@late.test', 'Ada')
    bob = await new Client(server).signUp('bob@late.test', 'Bob')
    const canvas = (await json(ada.post('/api/canvases', { name: 'Late' }))).body
    canvasId = String(canvas.id)
    pageId = (canvas.pages as Array<{ id: string }>)[0]!.id
    const frame = { name: 'Hero', html: '<h1>Too small</h1>', x: 0, y: 0, width: 400, height: 300 }
    frameId = String((await json(ada.post(`/api/canvases/${canvasId}/frames`, frame))).body.id)
    await ada.post(`/api/canvases/${canvasId}/members`, { email: 'bob@late.test' })
    await ada.post('/api/webhooks', { url: post.hook, events: post.kinds })
  }, 70_000)

  afterAll(async () => {
    await server?.crash()
    await Promise.all([database?.remove(), post?.close()])
  })

  it('is an error when the database refuses it, and nobody heard of it', async () => {
    const before = await spent()
    const allow = await refuse()
    for (const answer of [
      await click('refused-01', { text: '@Bob ask @ux about owls' }),
      await draw('refused-02', { note: 'The owls again' }),
      await json(ada.post(`/api/frames/${frameId}/comments`, { selector: 'h1', x: 1, y: 1, text: 'An owl' })),
    ])
      expect(answer).toEqual({ status: 503, body: { error: 'This could not be saved. Try again.' } })
    expect(await comments()).toEqual([])
    expect(await left('owl')).toEqual({ events: [], mails: [], lines: 0 })
    expect(await spent()).toBe(before)
    await allow()
  })

  it('sent again is written, told once, and there when the server starts again', async () => {
    const before = await spent()
    const whole = { text: '@Bob ask @ux about owls' }
    expect(await click('refused-01', whole)).toMatchObject({ status: 200, body: { id: 'refused-01' } })
    expect((await draw('refused-02', { note: 'The owls again' })).status).toBe(200)
    const told = { events: ['comment.created'], mails: ['bob@late.test'], lines: 1 }
    expect(await left('ask @ux about owls')).toEqual(told)
    await restart()
    expect(await kept('refused-01')).toMatchObject(whole)
    expect(await kept('refused-02')).toMatchObject({ text: 'The owls again', ink: { frameId } })
    /* the answer was lost, so the browser sends it a third time */
    expect(await click('refused-01', whole)).toMatchObject({ status: 200, body: whole })
    expect(await left('ask @ux about owls')).toEqual(told)
    expect(await spent()).toBe(before + 1)
  }, 30_000)

  it('sent twice at the same moment, and again after a start, is one comment', async () => {
    const at = { text: '@Bob see the larks' }
    const twice = [...(await Promise.all([click('twice-001', at), click('twice-001', at)]))]
    const drawn = await Promise.all([draw('twice-002'), draw('twice-002')])
    for (const { status, body } of [...twice, ...drawn])
      expect({ status, id: body.id }).toEqual({ status: 200, id: drawn.some((d) => d.body === body) ? 'twice-002' : 'twice-001' }) // prettier-ignore
    await words('twice-001', { note: 'Other words', done: true })
    await restart()
    expect(await click('twice-001', at)).toMatchObject({ status: 200, body: at })
    expect((await draw('twice-002')).status).toBe(200)
    const ids = (await comments()).map(({ id }) => id)
    expect(ids.filter((id) => id.startsWith('twice'))).toHaveLength(2)
    expect((await left('larks')).events).toEqual(['comment.created'])
  }, 30_000)

  it('keeps the words of before when the database refuses the new ones, and writes them when they come again', async () => {
    await draw('words-001', { note: 'First' })
    const allow = await refuse()
    expect((await words('words-001', { note: 'Second', done: false })).status).toBe(503)
    expect((await words('words-001', { done: true })).status).toBe(503)
    expect((await kept('words-001'))?.text).toBe('First')
    expect((await bin('words-001')).status).toBe(503)
    expect(await kept('words-001')).toBeDefined()
    await allow()
    expect(await words('words-001', { note: 'Second', done: true })).toMatchObject({
      status: 200,
      body: { text: 'Second' },
    })
    await restart()
    expect((await kept('words-001'))?.text).toBe('Second')
  }, 30_000)

  it('ends as the last request said, in the database too', async () => {
    const last = async (id: string) =>
      (await database.pg.query<{ text: string }>('select text from comments where id = $1', [id]))[0]?.text
    await draw('order-001')
    /* sent at once they arrive in any order: the room hears which one the server took last */
    const room = await ada.room(canvasId)
    const heard = () =>
      room.messages.flatMap(({ type, comment }) => {
        const { id, text } = (comment ?? {}) as Partial<ElementComment>
        return type === 'comment' && id === 'order-001' ? [text] : []
      })
    await Promise.all(['a', 'ab', 'abc'].map((note) => words('order-001', { note, done: false })))
    await until(() => heard().length === 3, 'the three to be heard')
    room.close()
    expect([...heard()].sort()).toEqual(['a', 'ab', 'abc'])
    const end = heard()[2]
    expect([(await kept('order-001'))?.text, await last('order-001')]).toEqual([end, end])
    /* the bin before the comment itself is written */
    const [, binned] = await Promise.all([draw('order-002', { note: 'Oops' }), bin('order-002')])
    expect(binned.status).toBe(200)
    const [, gone] = await Promise.all([words('order-001', { note: 'Late', done: false }), bin('order-001')])
    expect(gone.status).toBe(200)
    await restart()
    for (const id of ['order-001', 'order-002']) expect(await kept(id), id).toBeUndefined()
  }, 30_000)

  it('stays deleted, whether or not it had come, after a start as well', async () => {
    await click('gone-0001', { done: false })
    for (const id of ['gone-0001', 'gone-0001', 'never-001', 'never-001'])
      expect(await bin(id), id).toEqual({ status: 200, body: { ok: true } })
    expect((await click('never-001')).status).toBe(410)
    /* it says nothing to somebody else */
    expect((await click('gone-0001', {}, bob)).status).toBe(409)
    /* and its author may want it after all */
    expect((await undo('never-001')).status).toBe(410)
    expect((await click('never-001')).status).toBe(200)
    await restart()
    expect((await click('gone-0001')).status).toBe(410)
    expect((await bin('gone-0001')).status).toBe(200)
    expect(await kept('gone-0001')).toBeUndefined()
  }, 30_000)

  /** The next comment is in the database, and the answer is an error all the same. */
  const loseAnswer = () => database.pg.loseAnswer('insert into "comments"')
  const row = async (id: string) =>
    (await database.pg.query<{ text: string }>('select text from comments where id = $1', [id]))[0]?.text

  it('stays deleted when the database had written it and could not say so', async () => {
    const note = 'Of moles'
    for (const [id, send] of [
      ['cut-draw-1', () => draw('cut-draw-1', { note })],
      ['cut-click-1', () => click('cut-click-1', { text: note, done: false })],
      ['cut-whole-1', () => click('cut-whole-1', { text: note })],
    ] as const) {
      loseAnswer()
      expect((await send()).status, id).toBe(503)
      expect([await row(id), await kept(id)], id).toEqual([note, undefined])
      /* nobody else learns of it, nor takes it away */
      expect(await bin(id, bob), id).toEqual({ status: 200, body: { ok: true } })
      expect(await row(id), id).toBe(note)
      const allow = await refuse()
      expect((await bin(id)).status, id).toBe(503)
      await allow()
      expect(await bin(id), id).toEqual({ status: 200, body: { ok: true } })
      expect(await row(id), id).toBe('')
    }
    await restart()
    for (const id of ['cut-draw-1', 'cut-click-1', 'cut-whole-1']) expect(await kept(id), id).toBeUndefined()
    expect((await draw('cut-draw-1', { note })).status).toBe(410)
    expect(await left('moles')).toEqual({ events: [], mails: [], lines: 0 })
  }, 40_000)

  it('is not said to be deleted by somebody who may not comment there any more', async () => {
    loseAnswer()
    expect((await draw('cut-out-1', { note: 'Mine' }, bob)).status).toBe(503)
    const members = (await json(ada.get(`/api/canvases/${canvasId}/members`))).body
    const { userId } = Object.values(members).flat().find((m) => (m as { email?: string }).email === 'bob@late.test') as { userId: string } // prettier-ignore
    await ada.delete(`/api/canvases/${canvasId}/members/${userId}`)
    expect((await bin('cut-out-1', bob)).status).toBe(403)
    expect(await row('cut-out-1')).toBe('Mine')
    await ada.post(`/api/canvases/${canvasId}/members`, { email: 'bob@late.test' })
    expect((await bin('cut-out-1', bob)).status).toBe(200)
    expect(await row('cut-out-1')).toBe('')
  }, 30_000)

  it('comes back when that bin is undone, and is told then, once', async () => {
    loseAnswer()
    expect((await click('cut-undo-1', { text: '@Bob see the voles', done: false })).status).toBe(503)
    expect((await bin('cut-undo-1')).status).toBe(200)
    expect(await undo('cut-undo-1')).toMatchObject({ status: 200, body: { text: '@Bob see the voles' } })
    expect((await undo('cut-undo-1')).status).toBe(200)
    expect(await left('voles')).toMatchObject({ mails: ['bob@late.test'], lines: 1 })
    expect(post.events.filter((e) => e.type === 'comment.created' && e.comment?.text.includes('voles'))).toHaveLength(1)
    await restart()
    expect((await kept('cut-undo-1'))?.text).toBe('@Bob see the voles')
  }, 30_000)

  it('takes its new words when it is sent again, since nobody knows it before that', async () => {
    loseAnswer()
    expect((await draw('cut-words-1', { note: 'First' })).status).toBe(503)
    expect((await words('cut-words-1', { note: 'Second', done: false })).status).toBe(404)
    /* the browser sends the whole comment until it has an answer, then only words */
    expect(await draw('cut-words-1', { note: 'Second' })).toMatchObject({ status: 200, body: { text: 'Second' } })
    expect((await words('cut-words-1', { note: 'Third', done: true })).status).toBe(200)
    await restart()
    expect((await kept('cut-words-1'))?.text).toBe('Third')
  }, 30_000)

  it('is brought back in the database too, and stays deleted when that is refused', async () => {
    await draw('undone-001', { note: 'Back' })
    await bin('undone-001')
    const allow = await refuse()
    expect((await undo('undone-001')).status).toBe(503)
    expect(await kept('undone-001')).toBeUndefined()
    await allow()
    expect((await undo('undone-001')).status).toBe(200)
    await restart()
    expect((await kept('undone-001'))?.text).toBe('Back')
  }, 30_000)

  it('takes the moment it arrives, never the one of another, in the same order after a start', async () => {
    await Promise.all(Array.from({ length: 6 }, (_, i) => click(`moment-0${i}`)))
    const order = async () =>
      (await comments()).filter((c) => c.id.startsWith('moment')).map(({ id, at }) => ({ id, at }))
    const before = await order()
    expect(new Set(before.map(({ at }) => at)).size).toBe(6)
    expect(before).toEqual([...before].sort((a, b) => b.at - a.at))
    await restart()
    expect(await order()).toEqual(before)
  }, 30_000)

  it('has a word beside each refusal that is about it or its place', async () => {
    const asked = { done: false, text: 'Here' }
    const frame = (await json(ada.post(`/api/canvases/${canvasId}/frames`, { name: 'Short', html: '<p>Hi</p>' }))).body
    const onFrame = (id: string) =>
      json(ada.post(`/api/frames/${String(frame.id)}/comments`, { id, x: 1, y: 1, snippet: '', ...asked }))
    expect((await onFrame('frame-0001')).status).toBe(200)
    await ada.delete(`/api/frames/${String(frame.id)}`)
    expect(await onFrame('frame-0002')).toMatchObject({ status: 404, body: { why: 'frame' } })
    /* saved before its frame left, and sent again: nothing was lost */
    expect(await onFrame('frame-0001')).toMatchObject({ status: 200, body: { id: 'frame-0001' } })
    const lateInk = { frameId: frame.id, frame: { updatedAt: 1 }, strokesIn: 'frame' }
    expect(await draw('frame-0003', lateInk)).toMatchObject({ status: 404, body: { why: 'frame' } })
    expect(await click('page-0001', { pageId: 'none' })).toMatchObject({ status: 400, body: { why: 'page' } })
    expect(await draw('page-0002', { pageId: 'none', frameId: undefined })).toMatchObject({
      status: 409,
      body: { why: 'page' },
    })
    /* on a frame that is there, the page it names does not count */
    expect((await draw('page-0003', { pageId: 'none' })).status).toBe(200)
    const cat = await new Client(server).signUp('cat@late.test', 'Cat')
    expect(await click('access-01', {}, cat)).toMatchObject({ status: 403, body: { why: 'access' } })

    for (const id of ['locked-001', 'locked-002', 'locked-003']) await click(id, asked)
    await bob.post('/api/comments/locked-001/replies', { text: 'Yes' })
    await ada.post('/api/comments/locked-002/resolve', {})
    /* an answer and Solve do not wait for their write */
    await until(
      async () =>
        (
          await database.pg.query(
            "select 1 from comments where parent_id = 'locked-001' or (id = 'locked-002' and resolved_at is not null)",
          )
        ).length === 2,
      'the answer and Solve to be written',
    )
    /* one of a review from before that was sent: it is with the agents */
    await database.pg.query(
      "insert into reviews (id, canvas_id, page_id, status, author_name, created_at) values ('sent-1', $1, $2, 'sent', 'Ada', 1)",
      [canvasId, pageId],
    )
    await database.pg.query("update comments set review_id = 'sent-1' where id = 'locked-003'")
    await restart()
    for (const [id, why] of [
      ['locked-001', 'answered'],
      ['locked-002', 'solved'],
      ['locked-003', 'agent'],
    ] as const)
      // prettier-ignore
      for (const answer of [await words(id, { note: 'Late', done: true }), await bin(id)])
        expect(answer, id).toMatchObject({ status: 409, body: { why, lock: why } })

    /* what says nothing of the comment has none */
    for (const { status, body } of [
      await click('short'),
      await click('other-001', { text: 'a'.repeat(10_001), done: false }),
      await words('nobody-01', { note: 'Late' }),
      await words('locked-001', { note: 'Late' }, bob),
    ]) {
      expect(status).toBeGreaterThanOrEqual(400)
      expect(body).not.toHaveProperty('why')
    }
  }, 40_000)

  /* The action by itself, with every request and run that it lets go: tests/openAgain.test.ts. */
  describe('solved, then opened again', () => {
    let cat: Client
    let key: string
    let made = 0

    const open = (id: string, by = ada) => json(by.post(`/api/comments/${id}/open-again`))
    const solve = (id: string, by = ada) => json(by.post(`/api/comments/${id}/resolve`))
    const answer = async (id: string, text: string, by = ada) =>
      String((await json(by.post(`/api/comments/${id}/replies`, { text }))).body.id)
    const link = (linkAccess: string) => ada.patch(`/api/canvases/${canvasId}`, { linkAccess })
    const frameNow = async () => ((await opened()).canvas as Canvas).frames.find((f) => f.id === frameId)
    const runs = async () => (await json(ada.get(`/api/canvases/${canvasId}/runs`))).body as unknown as unknown[]
    const solvedNow = async (...ids: string[]) => {
      const all = await comments()
      return ids.map((id) => !!all.find((c) => c.id === id)?.resolvedAt)
    }
    /** All that opening a comment must leave alone, once it is quiet. */
    const world = async () => {
      await new Promise((resolve) => setTimeout(resolve, 600))
      return [post.events.length, post.mails.length, await spent(), (await runs()).length, await frameNow()]
    }
    const linesOf = (room: Room) =>
      room.messages.flatMap((m) => (m.type === 'activity' ? [m.item as ActivityItem] : []))
    const agentSolves = async (comment_id: string) => {
      const res = await fetch(`${server.base}/mcp`, {
        method: 'POST',
        headers: {
          ...{ 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          ...{ jsonrpc: '2.0', id: 1, method: 'tools/call' },
          params: { name: 'resolve_comment', arguments: { canvas_id: canvasId, comment_id, agent_name: 'Reader' } },
        }),
      })
      expect(res.status).toBe(200)
    }
    /** A comment on the frame, with Ada's words and an answer of Bob. */
    const thread = async (text: string) => {
      const id = `again-${String(++made).padStart(3, '0')}`
      const place = { id, selector: 'h1', x: 5, y: 5, text }
      expect((await json(ada.post(`/api/frames/${frameId}/comments`, place))).status).toBe(200)
      return [id, await answer(id, 'Yes', bob)] as const
    }

    beforeAll(async () => {
      cat = await new Client(server).signUp('again-cat@late.test', 'Cat')
      key = String((await json(ada.post('/api/agent-keys', { name: 'Reader' }))).body.secret)
      await link('comment')
    })

    it('comes back for everybody with the answers that closed with it, and tells nobody', async () => {
      const [id, late] = await thread('@Bob too small')
      const early = await answer(id, 'Not this')
      await solve(early)
      await new Promise((resolve) => setTimeout(resolve, 300))
      const before = await kept(id)
      await solve(id)
      expect(await solvedNow(id, late, early)).toEqual([true, true, true])
      const was = await world()
      const room = await bob.room(canvasId)

      expect(await open(id, cat)).toMatchObject({ status: 200, body: { id } })
      await until(() => linesOf(room).length, 'the line of activity')
      const heard = room.messages.flatMap((m) => (m.type === 'comment' ? [m.comment as ElementComment] : []))
      expect(heard.map((c) => [c.id, c.resolvedAt])).toEqual([[id, undefined], [late, undefined]]) // prettier-ignore
      expect(linesOf(room)).toMatchObject([{ actorName: 'Cat', message: 'opened a comment again' }])
      expect(await world()).toEqual(was)
      room.close()
      await restart()
      /* on its place, with its words, as if nobody had closed it */
      expect(await kept(id)).toEqual(before)
      expect(await solvedNow(id, late, early)).toEqual([false, false, true])
    }, 30_000)

    it('opens once when two people ask at once, and changes nothing when it is open', async () => {
      const [id] = await thread('Of two')
      await solve(id)
      const room = await bob.room(canvasId)
      const both = await Promise.all([open(id), open(id, cat)])
      expect(both.map(({ status, body }) => [status, body.resolvedAt])).toEqual([[200, undefined], [200, undefined]]) // prettier-ignore
      expect((await open(id, bob)).status).toBe(200)
      const was = await world()
      expect(linesOf(room)).toHaveLength(1)
      expect((await open(id)).status).toBe(200)
      expect(await world()).toEqual(was)
      expect(linesOf(room)).toHaveLength(1)
      room.close()
    }, 30_000)

    it('opens after an agent solved it, and asks no agent', async () => {
      const [id, reply] = await thread('@Reader too dark')
      await agentSolves(id)
      expect(await solvedNow(id, reply)).toEqual([true, true])
      const was = await world()
      expect((await open(id)).status).toBe(200)
      expect(await solvedNow(id, reply)).toEqual([false, false])
      const now = await kept(id)
      for (const field of [
        'forAgent',
        'targetAgent',
        'claimedBy',
        'claimedAt',
        'failedAt',
        'failureReason',
        'reviewId',
      ])
        expect(now, field).not.toHaveProperty(field)
      expect(await world()).toEqual(was)
    }, 30_000)

    it('stays solved for who can only look, and for who has no account', async () => {
      const [id] = await thread('Not for you')
      await solve(id)
      await link('view')
      expect((await open(id, cat)).status).toBe(403)
      expect((await open(id, new Client(server))).status).toBe(401)
      await link('none')
      expect((await open(id, cat)).status).toBe(403)
      await link('comment')
      expect(await solvedNow(id)).toEqual([true])
    })

    it('says why when it cannot: its frame is deleted, or nobody has it any more', async () => {
      const frame = await json(ada.post(`/api/canvases/${canvasId}/frames`, { name: 'Gone', html: '<p>Hi</p>' }))
      const at = { id: 'again-gone', x: 1, y: 1, snippet: '', text: 'Here' }
      await ada.post(`/api/frames/${String(frame.body.id)}/comments`, at)
      await solve('again-gone')
      await ada.delete(`/api/frames/${String(frame.body.id)}`)
      expect(await open('again-gone')).toMatchObject({ status: 409, body: { gone: 'frame' } })
      expect(await open('again-never')).toMatchObject({ status: 404, body: { gone: 'comment' } })
    })

    it('is not said to be open while the database refuses it, and is written when one asks again', async () => {
      const [id, reply] = await thread('Not written')
      await solve(id)
      const solvedInRows = async () =>
        (
          await database.pg.query('select 1 from comments where id in ($1, $2) and resolved_at is not null', [
            id,
            reply,
          ])
        ).length
      await until(async () => (await solvedInRows()) === 2, 'Solve to be written')
      const allow = await refuse()
      expect((await open(id)).status).toBe(503)
      await allow()
      expect((await open(id)).status).toBe(200)
      expect(await solvedInRows()).toBe(0)
    }, 30_000)

    /* What a link says to a guest, who is sent no comment. In the page: tests/commentLink.test.ts. */
    describe('the word that a link asks for', () => {
      /** Somebody in the room: the answers they get, and the code it closed with. */
      const visit = async (canvas: string, by = new Client(server)) => {
        const ws = new WebSocket(`ws://localhost:${server.port}/ws`, { headers: { Cookie: by.header() } })
        const heard: Array<Record<string, unknown>> = []
        let closed: number | undefined
        ws.on('message', (data) => heard.push(JSON.parse(String(data)) as Record<string, unknown>))
        ws.on('close', (code) => (closed = code))
        const send = (message: object) => ws.send(JSON.stringify(message))
        ws.on('open', () => send({ type: 'join', canvasId: canvas, clientId: `w-${++made}`, name: 'w', kind: 'user' }))
        await until(() => closed ?? heard.some((m) => m.type === 'init'), 'the room')
        const words = () => heard.filter((m) => m.type === 'comment:standing')
        return {
          words,
          closed: () => closed,
          close: () => ws.close(),
          send,
          async ask(id: string) {
            const had = words().length
            send({ type: 'comment:standing', id })
            await until(() => closed ?? words().length > had, 'a word')
            return words()[had]
          },
        }
      }

      it('is open, solved or gone for a guest, and nothing else', async () => {
        const [id, reply] = await thread('Between us')
        const [solved] = await thread('Between us too')
        await solve(solved)
        const elsewhere = String((await json(bob.post('/api/canvases', { name: 'Elsewhere' }))).body.id)
        const guest = await visit(canvasId)
        const is = (of: string, word: string) => ({ type: 'comment:standing', id: of, is: word })
        expect(await guest.ask(id)).toEqual(is(id, 'open'))
        expect(await guest.ask(reply)).toEqual(is(reply, 'open'))
        expect(await guest.ask(solved)).toEqual(is(solved, 'solved'))
        for (const none of ['again-gone', 'again-never']) expect(await guest.ask(none)).toEqual(is(none, 'gone'))
        /* what is not an id has no answer */
        guest.send({ type: 'comment:standing', id: { id } })
        expect(await guest.ask(id)).toEqual(is(id, 'open'))
        expect(guest.words()).toHaveLength(6)
        guest.close()
        /* asked from another canvas, it is like one that never was */
        const other = await visit(elsewhere, bob)
        expect(await other.ask(solved)).toEqual(is(solved, 'gone'))
        other.close()
      })

      it('is for who may look, and the right is read again at each message', async () => {
        const [id] = await thread('For who may look')
        await link('none')
        const guest = await visit(canvasId)
        expect([guest.closed(), guest.words()]).toEqual([4401, []])
        /* a member who is taken out keeps the room open until it says something */
        const { userId } = Object.values((await json(ada.get(`/api/canvases/${canvasId}/members`))).body)
          .flat()
          .find((m) => (m as { email?: string }).email === 'bob@late.test') as { userId: string }
        const member = await visit(canvasId, bob)
        expect(await member.ask(id)).toMatchObject({ is: 'open' })
        await ada.delete(`/api/canvases/${canvasId}/members/${userId}`)
        expect(await member.ask(id)).toBeUndefined()
        expect([member.closed(), member.words().length]).toEqual([4403, 1])
        await ada.post(`/api/canvases/${canvasId}/members`, { email: 'bob@late.test' })
        await link('comment')
      })
    })
  })

  /* Each rule by itself, with a clock of its own: tests/changedThings.test.ts. */
  describe('who changed the thing since', () => {
    const PAGE = '<!doctype html><html><head></head><body><h1>Tea</h1><button>Buy</button></body></html>'
    let key: string
    let made = 0

    async function tool(name: string, args: object): Promise<string> {
      const res = await fetch(`${server.base}/mcp`, {
        method: 'POST',
        headers: {
          ...{ 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          ...{ jsonrpc: '2.0', id: 1, method: 'tools/call' },
          params: { name, arguments: { agent_name: 'Codex', ...args } },
        }),
      })
      const said = await res.text()
      expect([res.status, said.includes('"isError":true')], said.slice(0, 400)).toEqual([200, false])
      return said
    }
    /** A frame of Ada's with her comment on its button. */
    async function commented(html = PAGE, selector = 'body > button') {
      const frame = await json(ada.post(`/api/canvases/${canvasId}/frames`, { name: 'Since', html }))
      const on = String(frame.body.id)
      const id = `since-${String(++made).padStart(3, '0')}`
      const place = { id, selector, x: 5, y: 5, text: 'Bigger' }
      expect((await json(ada.post(`/api/frames/${on}/comments`, place))).status).toBe(200)
      const html_ = async () => String((await json(ada.get(`/api/frames/${on}`))).body.html)
      const put = async (html: string, by: Client) =>
        expect((await json(by.patch(`/api/frames/${on}`, { html }))).status).toBe(200)
      return {
        ...{ id, frameId: on, html: html_, put },
        swap: async (from: string, to: string, by: Client) => put((await html_()).replace(from, to), by),
      }
    }
    const changeOf = async (id: string) => (await kept(id))?.targets?.[0]?.changed
    const whoOf = async (ids: string[]) => {
      const all = await comments()
      return ids.map((id) => all.find((c) => c.id === id)?.targets?.[0]?.changed?.by)
    }
    const rested = () => new Promise((resolve) => setTimeout(resolve, 2_600))

    beforeAll(async () => {
      key = String((await json(ada.post('/api/agent-keys', { name: 'Codex' }))).body.secret)
    })

    it('is told of each way to write it, of nobody when it is what it was, and is there after a restart', async () => {
      const button = '<button>Buy</button>'
      const main = await json(ada.post(`/api/canvases/${canvasId}/components`, { name: 'Since', html: button }))
      const byPerson = await commented()
      const byAgent = await commented()
      const inTurn = await commented()
      const byComponent = await commented(PAGE.replace(button, '<doop-use component="Since"></doop-use>'))
      const putBack = await commented()
      const elsewhere = await commented()
      const inPieces = await commented()
      const all = [byPerson, byAgent, inTurn, byComponent, putBack, elsewhere, inPieces].map(({ id }) => id)

      await byPerson.swap('>Buy<', '>Buy now<', bob)
      /* an agent writes the whole page again, with the ids that it read */
      const again = async (one: typeof byAgent) => (await one.html()).replace('>Buy<', '>Buy now<')
      await tool('set_frame_html', { frame_id: byAgent.frameId, html: await again(byAgent) })
      await inTurn.swap('>Buy<', '>Buy it<', bob)
      await inTurn.swap('>Buy it<', '>Buy now<', ada)
      await inTurn.swap('Tea', 'Coffee', bob)
      const component = String((main.body.component as { id: string }).id)
      const next = { html: '<button class="big">Buy</button>' }
      expect((await bob.patch(`/api/canvases/${canvasId}/components/${component}`, next)).status).toBe(200)
      const before = await putBack.html()
      await putBack.swap('>Buy<', '>Buy now<', bob)
      await elsewhere.swap('Tea', 'Coffee', bob)
      const [head, foot] = (await again(inPieces)).split('<button') as [string, string]
      await tool('append_frame_html', { frame_id: inPieces.frameId, html_chunk: head, start: true })
      await rested()
      const [, , , , back, , drawn] = await whoOf(all)
      expect([back, drawn]).toEqual(['Bob', undefined])
      await tool('append_frame_html', { frame_id: inPieces.frameId, html_chunk: `<button${foot}`, done: true })
      await putBack.put(before, ada)
      await rested()

      const said = ['Bob', 'Codex', 'Ada', 'Bob', undefined, undefined, 'Codex']
      expect(await whoOf(all)).toEqual(said)
      const { userId } = (await changeOf(inTurn.id))!
      expect(userId).toBe((await kept(inTurn.id))!.fromUserId)
      const read = await tool('get_comments', { canvas_id: canvasId })
      const answer = JSON.parse(/\{.*\}/.exec(read)![0]) as { result: { content: [{ text: string }] } }
      const rows = JSON.parse(answer.result.content[0].text) as Array<{ id: string }>
      /* the name and when, and never whose account it is */
      const { at, by, userId: account } = (await changeOf(byPerson.id))!
      expect(account).toBeTruthy()
      const row = rows.find(({ id }) => id === byPerson.id)
      expect(row).toMatchObject({ changedSince: { by, at } })
      expect(JSON.stringify(row)).not.toContain(account)
      await restart()
      expect(await whoOf(all)).toEqual(said)
      /* and it goes on from there */
      await elsewhere.swap('>Buy<', '>Buy now<', bob)
      await byPerson.swap('>Buy now<', '>Buy<', bob)
      await rested()
      expect(await whoOf([elsewhere.id, byPerson.id])).toEqual(['Bob', undefined])
    }, 60_000)

    it('is noted by a server that stops, or is killed, in those two seconds', async () => {
      const [stopped, killed] = [await commented(), await commented()]
      await stopped.swap('>Buy<', '>Buy now<', bob)
      server.stop({ keepData: true })
      await server.stopped
      server = await boot(env, server.dataDir)
      expect(await whoOf([stopped.id])).toEqual(['Bob'])
      await killed.swap('>Buy<', '>Buy now<', bob)
      await until(
        async () =>
          (await database.pg.query("select 1 from frames where id = $1 and html like '%Buy now%'", [killed.frameId]))
            .length,
        'the page to be written',
      )
      await restart()
      await until(async () => (await whoOf([killed.id]))[0], 'the change to be noted')
      expect(await whoOf([killed.id])).toEqual(['Bob'])
    }, 60_000)
  })

  describe('a question that an agent asks about it', () => {
    let cat: Client
    let key: string
    let agent: McpClient
    let made = 0

    const WORDS = 'Only this title, or all four?'
    async function connect() {
      agent = new McpClient({ name: 'asks', version: '1.0.0' })
      const requestInit = { headers: { Authorization: `Bearer ${key}` } }
      await agent.connect(new StreamableHTTPClientTransport(new URL('/mcp', server.base), { requestInit }))
    }
    const tool = async (name: string, args: Record<string, unknown>, agent_name = 'Reader') => {
      const result = (await agent.callTool({ name, arguments: { canvas_id: canvasId, agent_name, ...args } })) as {
        isError?: boolean
        content: { type: string; text?: string }[]
      }
      return { isError: !!result.isError, text: result.content.map((block) => block.text ?? '').join('\n') }
    }
    const runs = async () => (await json(ada.get(`/api/canvases/${canvasId}/runs`))).body as unknown as Run[]
    const runOf = async (askId: string) => (await runs()).find((run) => run.asked?.id === askId)!
    const sentAt = async (askId: string) =>
      ((await opened()).reviews as Review[]).find((review) => review.id === askId)!.sentAt!
    /** What `diazo wait` says to an agent that has read all up to this, in both versions. */
    const heard = async (seenAt: number) => {
      const rig = { base: () => server.base } as AskRunRig
      return (await wakes({ rig, board: { canvasId } as RunBoard, secret: key }, seenAt)).heard
    }
    const answersOf = async (id: string) => (await comments()).filter((c) => c.parentId === id && !c.question)
    const questionOf = async (id: string) => (await comments()).find((c) => c.parentId === id && c.question)!
    const reply = (id: string, text: string, by = ada, question?: string) =>
      json(by.post(`/api/comments/${id}/replies`, { text, ...(question ? { question } : {}) }))
    const solve = (id: string) => ada.post(`/api/comments/${id}/resolve`)

    /** A comment that Reader was asked for, took and asked about. */
    async function asked(choices = ['Only this', 'Both']) {
      const id = `asks-${String(++made).padStart(4, '0')}`
      await ada.post(`/api/frames/${frameId}/comments`, { id, selector: 'h1', x: 5, y: 5, text: 'Make it softer' })
      const answer = await json(ada.post(`/api/canvases/${canvasId}/asks`, { agent: 'Reader', commentIds: [id] }))
      const askId = (answer.body.ask as Review).id
      await tool('get_review', { review_id: askId, claim: true, include_images: false })
      expect((await kept(id))!.claimedBy).toBe('Reader')
      expect((await tool('reply_to_comment', { comment_id: id, text: WORDS, choices })).isError).toBe(false)
      return { id, askId, question: (await questionOf(id)).id }
    }
    const waits = async (id: string) => {
      const root = (await kept(id))!
      return !!root.questionId && !root.claimedBy && !root.forAgent && !root.resolvedAt
    }

    beforeAll(async () => {
      cat = await new Client(server).signUp('asks-cat@late.test', 'Cat')
      key = String((await json(ada.post('/api/agent-keys', { name: 'Reader' }))).body.secret)
      await ada.patch(`/api/canvases/${canvasId}`, { linkAccess: 'comment' })
      await connect()
    })

    it.each([
      ['two people', () => [ada, bob] as const],
      ['one person on two tabs', () => [ada, ada] as const],
    ])(
      'takes the first answer when %s press at once, and tells the second',
      async (_who, who) => {
        const { id, askId, question } = await asked()
        const before = [await spent(), await sentAt(askId)] as const
        const [one, two] = who()
        const both = await Promise.all([reply(id, 'Only this', one, question), reply(id, 'Both', two, question)])
        expect(both.map((r) => r.status).sort()).toEqual([200, 409])
        expect(both.find((r) => r.status === 409)!.body).toEqual({ error: 'answered already' })
        const [answer, ...more] = await answersOf(id)
        expect(more).toEqual([])
        expect((await questionOf(id)).question!.ended).toEqual({ answer: answer!.id })
        expect(await kept(id)).toMatchObject({ forAgent: true, targetAgent: 'Reader', reviewId: askId })
        expect((await kept(id))!.questionId).toBeUndefined()
        expect(await spent()).toBe(before[0])
        expect(await sentAt(askId)).toBeGreaterThan(before[1])
        await solve(id)
      },
      30_000,
    )

    it('lets a person who can only comment read it, not press it, and their words start nobody', async () => {
      const { id, askId, question } = await asked()
      const seen = await sentAt(askId)
      expect(await reply(id, 'Both', cat, question)).toEqual({
        status: 403,
        body: { error: 'answering an agent needs edit access' },
      })
      expect((await reply(id, 'Both, please', cat)).status).toBe(200)
      expect(await waits(id)).toBe(true)
      expect((await questionOf(id)).question!.ended).toBeUndefined()
      expect(await sentAt(askId)).toBe(seen)
      expect(await heard(seen)).toEqual(['', ''])
      await solve(id)
    }, 30_000)

    it('takes words a person types as the answer, and `diazo wait` wakes on them, in both versions', async () => {
      const { id, askId } = await asked([])
      const [seen, tasks] = [await sentAt(askId), await spent()]
      expect(await heard(seen)).toEqual(['', ''])
      expect((await reply(id, '@Reader all four')).status).toBe(200)
      for (const said of await heard(seen)) expect(said).toContain(`review ${askId} from Ada`)
      expect(await spent()).toBe(tasks)
      await tool('get_review', { review_id: askId, claim: true, include_images: false })
      expect((await kept(id))!.claimedBy).toBe('Reader')
      expect((await tool('get_review', { review_id: askId, include_images: false })).text).toContain('all four')
      await solve(id)
    }, 30_000)

    it('waits through words for a person, and goes to the agent that words name', async () => {
      const { id } = await asked()
      expect((await reply(id, '@Bob what do you think?')).status).toBe(200)
      expect(await waits(id)).toBe(true)
      await tool('set_status', { status: 'Reading' }, 'Codex')
      expect((await reply(id, '@Codex you do it')).status).toBe(200)
      expect(await kept(id)).toMatchObject({ forAgent: true, targetAgent: 'Codex' })
      expect((await kept(id))!.questionId).toBeUndefined()
      expect((await questionOf(id)).question!.ended).toEqual({})
      await solve(id)
    }, 30_000)

    it('is answered by nothing an agent writes, and no agent takes or solves its comment', async () => {
      const { id, askId } = await asked()
      expect((await tool('reply_to_comment', { comment_id: id, text: 'Still waiting.' })).isError).toBe(false)
      expect((await tool('reply_to_comment', { comment_id: id, text: 'Both.' }, 'Codex')).isError).toBe(true)
      for (const name of ['Reader', 'Codex']) {
        await tool('get_review', { claim: true, comment_ids: [id], include_images: false }, name)
        const solved = await tool('resolve_comment', { comment_id: id }, name)
        expect(solved).toMatchObject({ isError: true })
        expect(solved.text).toMatch(/waits for the answer/)
        expect((await tool('resolve_comment', { comment_id: id, not_done: 'No.' }, name)).isError).toBe(true)
      }
      expect(await waits(id)).toBe(true)
      expect((await runOf(askId)).state).toBe('needs_input')
      await solve(id)
    }, 30_000)

    it('is still there after a restart, and is answered then', async () => {
      const { id, askId, question } = await asked()
      await restart()
      await connect()
      expect(await waits(id)).toBe(true)
      expect(await kept(id)).toMatchObject({ questionId: question, targetAgent: 'Reader' })
      expect((await questionOf(id)).question).toEqual({ kind: 'words', choices: ['Only this', 'Both'] })
      expect((await runOf(askId)).state).toBe('needs_input')
      await tool('get_review', { claim: true, comment_ids: [id], include_images: false })
      expect(await waits(id)).toBe(true)
      expect((await reply(id, 'Both', ada, question)).status).toBe(200)
      expect(await kept(id)).toMatchObject({ forAgent: true, targetAgent: 'Reader' })
      await solve(id)
    }, 30_000)

    it('ends with Solve and with Stop, and does not come back with its buttons', async () => {
      const solved = await asked()
      expect((await solve(solved.id)).status).toBe(200)
      expect((await questionOf(solved.id)).question!.ended).toEqual({})
      await ada.post(`/api/comments/${solved.id}/open-again`)
      expect((await kept(solved.id))!.questionId).toBeUndefined()
      expect((await reply(solved.id, 'Both', ada, solved.question)).status).toBe(409)
      await solve(solved.id)

      const stopped = await asked()
      const run = await runOf(stopped.askId)
      expect(run.state).toBe('needs_input')
      expect((await ada.post(`/api/runs/${run.id}/stop`)).status).toBeLessThan(300)
      expect((await kept(stopped.id))!.questionId).toBeUndefined()
      expect((await questionOf(stopped.id)).question!.ended).toEqual({})
      expect((await reply(stopped.id, 'Both', ada, stopped.question)).status).toBe(409)
      expect(await answersOf(stopped.id)).toEqual([])
      await solve(stopped.id)
    }, 30_000)
  })
})
