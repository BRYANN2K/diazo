import { createServer, type Server as Receiver } from 'node:http'
import path from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { Client as McpClient } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElementComment } from '../shared/types.ts'
import { Client, startServer, until, type Room, type Server } from './harness.ts'

/**
 * A mark drawn in a review and never sent, from before what one draws was a
 * comment, is its author's alone: they may share it or delete it, one at a time.
 * A database with such drafts, two accounts and one agent, over the real server
 * (./harness.ts). What the server sends is read, not what a screen shows of it.
 */

const HTML = '<h1>Landing</h1><p>One</p>'
const BOX = { x: 100, y: 100, width: 400, height: 300 }
const SECRET = /Secret/

/* the server writes nothing to one of them: its database refuses the row */
const REFUSE_STUCK = `
  CREATE FUNCTION refuse_stuck() RETURNS trigger AS $$
    BEGIN
      IF NEW.id = 'stuck-one' THEN RAISE EXCEPTION 'refused'; END IF;
      RETURN NEW;
    END $$ LANGUAGE plpgsql;
  CREATE TRIGGER refuse_stuck BEFORE INSERT OR UPDATE ON comments FOR EACH ROW EXECUTE FUNCTION refuse_stuck();
`

let server: Server
let ann: Client
let ben: Client
let agent: McpClient
let receiver: Receiver
const delivered: string[] = []
let canvasId: string
let pageId: string
let frameId: string
let seeded: unknown[]
let started: unknown[]

/** Stop the server, work on its database, and start it again. */
async function whileDown(work: (db: PGlite) => Promise<void>) {
  server.stop({ keepData: true })
  await server.stopped
  const db = new PGlite(path.join(server.dataDir, 'data', 'pg'))
  await work(db)
  await db.close()
  server = await startServer({ ANTHROPIC_API_KEY: '', WEBHOOK_ALLOW_PRIVATE_URLS: 'true' }, server.dataDir)
}

const rows = async (db: PGlite) => (await db.query('SELECT * FROM comments ORDER BY id')).rows

async function userId(client: Client): Promise<string> {
  const session = (await (await client.get('/api/auth/get-session')).json()) as { user: { id: string } }
  return session.user.id
}

/** What a tab of this person gets when it opens the canvas. */
async function opened(by: Client) {
  const room = await by.room(canvasId)
  room.close()
  const init = room.messages.find((m) => m.type === 'init')!
  return {
    all: JSON.stringify(init),
    comments: init.comments as ElementComment[],
    reviews: init.reviews as unknown[],
    activity: init.activity as unknown[],
  }
}
const ids = (comments: readonly ElementComment[]) => comments.map(({ id }) => id).sort()
const own = async (by: Client, id: string) => (await opened(by)).comments.find((c) => c.id === id)

/** What a room heard after its first message that names a comment. */
const about = (room: Room, id: string) =>
  room.messages.filter(
    (m) => m.type !== 'init' && ((m.comment as ElementComment | undefined)?.id === id || m.id === id),
  )

/** Something everybody hears: a room that has it has all that was sent before it. */
async function sync(room: Room) {
  const response = await ann.post(`/api/canvases/${canvasId}/comments`, { pageId, x: 900, y: 900, text: 'sync' })
  const { id } = (await response.json()) as ElementComment
  await until(() => about(room, id).length > 0, 'the room to hear the last comment')
}

const share = (by: Client, id: string) => by.post(`/api/comments/${id}/share`)
const remove = (by: Client, id: string) => by.delete(`/api/comments/${id}/mark`)
const restore = (by: Client, id: string) => by.post(`/api/comments/${id}/restore`)

async function tool(name: string, args: Record<string, unknown>) {
  const result = await agent.callTool({ name, arguments: { canvas_id: canvasId, ...args } })
  return { failed: !!result.isError, said: JSON.stringify(result.content) }
}

beforeAll(async () => {
  receiver = createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => (body += String(chunk)))
    req.on('end', () => {
      delivered.push(body)
      res.end('ok')
    })
  })
  await new Promise<void>((resolve) => receiver.listen(0, '127.0.0.1', resolve))
  server = await startServer({ ANTHROPIC_API_KEY: '', WEBHOOK_ALLOW_PRIVATE_URLS: 'true' })
  ann = await new Client(server).signUp('unsent-ann@test.dev', 'Ann')
  ben = await new Client(server).signUp('unsent-ben@test.dev', 'Ben')
  const canvas = (await (await ann.post('/api/canvases', { name: 'Notes' })).json()) as {
    id: string
    pages: { id: string }[]
  }
  canvasId = canvas.id
  pageId = canvas.pages[0]!.id
  const frame = { name: 'Hero', html: HTML, ...BOX }
  frameId = ((await (await ann.post(`/api/canvases/${canvasId}/frames`, frame)).json()) as { id: string }).id
  await ann.post(`/api/canvases/${canvasId}/members`, { email: 'unsent-ben@test.dev' })
  await ann.post(`/api/canvases/${canvasId}/comments`, { pageId, x: 20, y: 20, text: 'For everybody' })
  const address = receiver.address() as { port: number }
  const hook = await ann.post('/api/webhooks', {
    url: `http://127.0.0.1:${address.port}/hook`,
    events: ['comment.created', 'comment.replied', 'comment.resolved', 'review.sent'],
  })
  if (hook.status !== 200) throw new Error(`no webhook: ${await hook.text()}`)
  const { secret } = (await (await ann.post('/api/agent-keys', { name: 'Ann’s agent' })).json()) as { secret: string }
  const [annId, benId] = [await userId(ann), await userId(ben)]

  await whileDown(async (db) => {
    const review = async (id: string, name: string, user: string | null) =>
      db.query(
        `INSERT INTO reviews (id, canvas_id, page_id, status, author_name, author_user_id, created_at)
         VALUES ($1, $2, $3, 'draft', $4, $5, $6)`,
        [id, canvasId, pageId, name, user, Date.now()],
      )
    await review('ann-draft', 'Ann', annId)
    await review('ben-draft', 'Ben', benId)
    await review('lost-draft', 'Somebody', null)
    const ink = {
      strokes: [{ kind: 'pen', points: [{ x: 150, y: 150 }] }],
      color: 'red',
      bbox: { x: 150, y: 150, width: 0, height: 0 },
      frameId,
      frameVersion: 1,
      localBbox: { x: 50, y: 50, width: 0, height: 0 },
    }
    const mark = async (id: string, reviewId: string, user: string | null, name: string, text: string) =>
      db.query(
        `INSERT INTO comments (id, canvas_id, page_id, x, y, snippet, from_name, from_user_id, text, at, ink,
           intent, targets, refs, review_id)
         VALUES ($1, $2, $3, 150, 150, '', $4, $5, $6, $7, $8, 'fix', '[]', '[]', $9)`,
        [id, canvasId, pageId, name, user, text, Date.now(), JSON.stringify(ink), reviewId],
      )
    await mark('mine-one', 'ann-draft', annId, 'Ann', 'Secret: move the logo')
    await mark('mine-two', 'ann-draft', annId, 'Ann', 'Secret: bigger')
    await mark('stuck-one', 'ann-draft', annId, 'Ann', 'Secret: stuck')
    await mark('bens-mark', 'ben-draft', benId, 'Ben', 'Hidden of Ben')
    await mark('orphan-one', 'lost-draft', null, 'Somebody', 'Secret: nobody')
    await db.exec(REFUSE_STUCK)
    seeded = await rows(db)
  })
  await opened(ann)
  await whileDown(async (db) => {
    started = await rows(db)
  })
  agent = new McpClient({ name: 'never-sent', version: '1.0.0' })
  await agent.connect(
    new StreamableHTTPClientTransport(new URL('/mcp', server.base), {
      requestInit: { headers: { Authorization: `Bearer ${secret}` } },
    }),
  )
}, 120_000)

afterAll(async () => {
  await agent?.close()
  server?.stop()
  receiver?.close()
})

describe('a mark that was never sent', () => {
  it('is left as it is in the database by a start of the server', () => {
    expect(started).toEqual(seeded)
  })

  it('is sent to its author alone as the canvas opens, and one without a known account to nobody', async () => {
    const [hers, his] = [await opened(ann), await opened(ben)]
    expect(ids(hers.comments.filter((c) => c.onlyYou))).toEqual(['mine-one', 'mine-two', 'stuck-one'])
    expect(ids(his.comments.filter((c) => c.onlyYou))).toEqual(['bens-mark'])
    expect(his.all).not.toMatch(SECRET)
    for (const id of ['"mine-one"', '"mine-two"', '"stuck-one"', '"orphan-one"', 'ann-draft', 'lost-draft'])
      expect(his.all).not.toContain(id)
    expect(hers.all).not.toContain('Hidden of Ben')
    expect(hers.all).not.toContain('Secret: nobody')
    for (const person of [hers, his]) expect(person.reviews).toEqual([])
  })

  it('is read by no agent, by no tool, and in no request', async () => {
    const read = [
      await tool('get_comments', {}),
      await tool('get_canvas', {}),
      await tool('get_frame', { frame_id: frameId }),
      await tool('get_review', {}),
      await tool('get_review', { claim_all: true, agent_name: 'Claude', include_images: false }),
      await tool('get_review', { comment_ids: ['mine-one'] }),
    ]
    for (const { said } of read) expect(said).not.toMatch(SECRET)
    expect(read[0]!.said).toContain('For everybody')

    for (const refused of [
      await tool('get_review', { review_id: 'ann-draft' }),
      await tool('reply_to_comment', { comment_id: 'mine-one', text: 'Done', agent_name: 'Claude' }),
      await tool('resolve_comment', { comment_id: 'mine-one', agent_name: 'Claude' }),
    ])
      expect(refused.failed).toBe(true)

    expect((await ann.post('/api/comments/mine-one/replies', { text: 'Hello' })).status).toBe(404)
    expect((await ann.post('/api/comments/mine-one/resolve')).status).toBe(404)
    await ann.post(`/api/canvases/${canvasId}/asks`, { agent: 'Claude', commentIds: ['mine-one'] })
    const mine = (await own(ann, 'mine-one'))!
    expect(mine).toMatchObject({ onlyYou: true, text: 'Secret: move the logo' })
    for (const key of ['targetAgent', 'forAgent', 'claimedBy', 'resolvedAt']) expect(mine).not.toHaveProperty(key)
  })

  it('cannot be touched by somebody else, and no old request writes over it', async () => {
    expect((await share(ben, 'mine-one')).status).toBe(404)
    expect((await ben.patch('/api/comments/mine-one/mark', { note: 'Ben was here' })).status).toBe(404)
    await remove(ben, 'mine-one')
    expect((await restore(ben, 'mine-one')).status).toBe(410)
    const again = await ann.post(`/api/canvases/${canvasId}/marks`, {
      id: 'mine-one',
      pageId,
      strokes: [
        {
          kind: 'pen',
          points: [
            { x: 1, y: 1 },
            { x: 90, y: 40 },
          ],
        },
      ],
    })
    expect(again.status).toBe(409)
    expect(await own(ann, 'mine-one')).toMatchObject({ onlyYou: true, text: 'Secret: move the logo' })
  })

  it('stays private and in place when the server cannot share or delete it', async () => {
    expect((await share(ann, 'stuck-one')).status).toBeGreaterThanOrEqual(500)
    expect((await remove(ann, 'stuck-one')).status).toBeGreaterThanOrEqual(500)
    expect(await own(ann, 'stuck-one')).toMatchObject({ onlyYou: true, text: 'Secret: stuck' })
    expect((await opened(ben)).all).not.toMatch(SECRET)
  })

  it('is deleted alone, told to nobody else, and comes back still private', async () => {
    const [theirs, hers] = [await ben.room(canvasId), await ann.room(canvasId)]
    expect((await remove(ann, 'mine-two')).status).toBe(200)
    await until(() => about(hers, 'mine-two').some((m) => m.type === 'comment:deleted'), 'her other tab to hear it')
    expect(ids((await opened(ann)).comments.filter((c) => c.onlyYou))).toEqual(['mine-one', 'stuck-one'])

    expect((await restore(ann, 'mine-two')).status).toBe(200)
    await until(() => about(hers, 'mine-two').some((m) => m.type === 'comment'), 'her other tab to get it back')
    expect((about(hers, 'mine-two').at(-1)!.comment as ElementComment).onlyYou).toBe(true)
    await sync(theirs)
    expect(about(theirs, 'mine-two')).toEqual([])
    expect((await opened(ben)).all).not.toMatch(SECRET)
    theirs.close()
    hers.close()
  })

  it('stays out of a frame that is deleted and brought back', async () => {
    const theirs = await ben.room(canvasId)
    expect((await ann.delete(`/api/frames/${frameId}`)).status).toBe(200)
    const back = await ann.post(`/api/canvases/${canvasId}/frames`, { id: frameId, name: 'Hero', html: HTML, ...BOX })
    expect(back.status).toBe(200)
    await sync(theirs)
    expect(JSON.stringify(theirs.messages.filter((m) => m.type !== 'init'))).not.toMatch(SECRET)
    expect(await own(ann, 'mine-one')).toMatchObject({ onlyYou: true })
    theirs.close()
  })

  it('becomes an open comment of its author once shared, which tells nobody and asks no agent', async () => {
    const theirs = await ben.room(canvasId)
    const before = (await opened(ann)).activity
    const heard = delivered.length
    expect((await share(ann, 'mine-one')).status).toBe(200)
    await until(() => about(theirs, 'mine-one').length > 0, 'the other person to get it')
    const told = about(theirs, 'mine-one')[0]!.comment as ElementComment
    expect(told).toMatchObject({ id: 'mine-one', from: 'Ann', text: 'Secret: move the logo' })
    for (const key of ['onlyYou', 'reviewId', 'forAgent', 'targetAgent', 'resolvedAt'])
      expect(told).not.toHaveProperty(key)
    /* asked again, by a tab that did not hear the answer, it is the same comment */
    expect((await share(ann, 'mine-one')).status).toBe(200)

    const now = await opened(ben)
    expect(now.comments.find((c) => c.id === 'mine-one')).toEqual(told)
    expect(now.all).not.toContain('Secret: bigger')
    expect(now.all).not.toContain('Secret: stuck')
    expect((await opened(ann)).activity).toEqual(before)

    /* the hook works, and the only thing it heard since is the comment written for that */
    await sync(theirs)
    await until(() => delivered.slice(heard).some((body) => body.includes('sync')), 'the webhook')
    expect(delivered.join('\n')).not.toMatch(SECRET)
    theirs.close()
  })

  it('is in the database as each one was left', async () => {
    await whileDown(async (db) => {
      const { rows: now } = await db.query('SELECT id, review_id, parent_id FROM comments ORDER BY id')
      const of = Object.fromEntries((now as { id: string; review_id: string | null }[]).map((r) => [r.id, r.review_id]))
      expect(of).toMatchObject({
        'mine-one': null,
        'mine-two': 'ann-draft',
        'stuck-one': 'ann-draft',
        'bens-mark': 'ben-draft',
        'orphan-one': 'lost-draft',
      })
    })
  }, 60_000)
})
