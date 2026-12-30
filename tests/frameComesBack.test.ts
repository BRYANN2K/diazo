import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { drizzle as pgliteDrizzle } from 'drizzle-orm/pglite'
import { db } from '../server/db/index.ts'
import * as t from '../server/db/schema.ts'
import { FRAME_WAS_GONE_REASON } from '../shared/comments.ts'
import type { Actor, ElementComment } from '../shared/types.ts'

/*
 * A frame deleted and brought back under its id, over a database of its own that
 * can be slow: what is written last stays, and what was filed under the id comes
 * back right. Emails, events and starts of the agent are counted. The same over
 * the network, with several people, is in tests/comments.test.ts.
 */
vi.mock('../server/db/index.ts', async () => {
  const { PGlite } = await import('@electric-sql/pglite')
  const { drizzle } = await import('drizzle-orm/pglite')
  const schema = await import('../server/db/schema.ts')
  return { db: drizzle(new PGlite(), { schema }) }
})
const mocks = vi.hoisted(() => ({
  woken: vi.fn(),
  sendMail: vi.fn(async (_mail: { to: string; text: string }) => {}),
}))
vi.mock('../server/resident.ts', () => ({ onFeedback: mocks.woken, onCardStopped: () => {} }))
vi.mock('../server/distill.ts', () => ({ onDecision: () => {} }))
vi.mock('../server/mailer.ts', () => ({ mailerConfigured: true, sendMail: mocks.sendMail }))
vi.mock('../server/notificationPrefs.ts', () => ({
  mailableForComments: async (ids: string[]) => ids.map((id) => ({ id, name: id, email: `${id}@example.com` })),
}))

const persist = await import('../server/db/persist.ts')
const actions = await import('../server/actions.ts')
const events = await import('../server/events.ts')
const notify = await import('../server/commentNotifications.ts')
const runFrames = await import('../server/runFrames.ts')
const runs = await import('../server/runs.ts')
const { store } = await import('../server/store.ts')
const { DEFAULT_ROLE_ID, roleName } = await import('../shared/agents.ts')

const AGENT = roleName(DEFAULT_ROLE_ID)
const ann: Actor = { name: 'Ann', kind: 'user', color: '#000' }
const PICTURES = ['aaaaaaaaaa', 'bbbbbbbbbb']
const HTML = `<h1>Hero</h1><img src="/a/${PICTURES[0]}.png">`

const room = vi.fn()
const told = vi.fn()
let canvasId = ''
let pageId = ''
let frameId = ''
let quiet = () => {}

beforeAll(async () => {
  const { migrate } = await import('drizzle-orm/pglite/migrator')
  await migrate(db as unknown as ReturnType<typeof pgliteDrizzle>, { migrationsFolder: 'server/db/migrations' })
}, 60_000)

beforeEach(() => {
  runs._resetRuns()
  runFrames._resetRunFrames()
  actions.wire(room, () => {})
  const canvas = store.createCanvas('Notes', 'ann')
  canvasId = canvas.id
  pageId = canvas.pages![0]!.id
  canvas.memberIds = ['ben']
  frameId = actions.createFrame(canvasId, { name: 'Hero', html: HTML, width: 400, height: 300 }, ann)!.id
  const quiets = [events.onCanvasEvent(told), events.onCanvasEvent(notify.onCanvasEvent)]
  quiet = () => quiets.forEach((stop) => stop())
  vi.clearAllMocks()
})
afterEach(async () => {
  quiet()
  vi.restoreAllMocks()
  vi.useRealTimers()
  await persist.flush((id) => store.getFrame(id))
})

const say = async (text: string) => (await actions.addElementComment(frameId, { x: 5, y: 5, text }, 'Ann', 'ann'))!
const draw = async (seen = store.getFrame(frameId)!.updatedAt) => {
  const box = { x: 1, y: 1, width: 5, height: 5 }
  const stroke = { kind: 'pen' as const, points: [{ x: 1, y: 1 }], bbox: box }
  const ink = { strokes: [stroke], bbox: box, frameId, frameVersion: seen } as never
  return (await actions.addDrawnComment(canvasId, { pageId, ink, targets: [], refs: [] }, 'Ann', 'ann'))!
}
const remove = () => actions.deleteFrame(frameId, ann)
const bringBack = (html = HTML, hadId: unknown = frameId) =>
  actions.recreateFrame(canvasId, { name: 'Hero', html, width: 400, height: 300 }, ann, hadId)
const ids = (comments: ElementComment[]) => comments.map((c) => c.id)
const given = () => ids(actions.getComments(canvasId))
const heard = (type: string) => room.mock.calls.map(([, message]) => message).filter((m) => m.type === type)

describe('the writes of a frame that comes back', () => {
  /** The database takes its time over the next deletions, as a busy one does. */
  function slowDeletions(ms: number) {
    const really = db.delete.bind(db)
    vi.spyOn(db, 'delete').mockImplementation(((table: never) => {
      const query = really(table)
      const where = query.where.bind(query)
      query.where = ((condition: never) => {
        const late = new Promise((done) => setTimeout(done, ms)).then(() => where(condition))
        return late
      }) as never
      return query
    }) as never)
  }
  const inDatabase = async () => {
    const [row] = await db.select().from(t.frames).where(eq(t.frames.id, frameId))
    const refs = await db.select().from(t.assetRefs).where(eq(t.assetRefs.frameId, frameId))
    return { html: row?.html, pictures: refs.map((ref) => ref.assetId).sort() }
  }

  it('a late deletion takes neither the frame nor its pictures, and a restart finds them with the comments', async () => {
    const comment = await say('Too small')
    await persist.flush((id) => store.getFrame(id))
    slowDeletions(60)
    remove()
    const html = HTML + `<img src="/a/${PICTURES[1]}.png">`
    expect((await bringBack(html))?.id).toBe(frameId)
    await persist.flush((id) => store.getFrame(id))
    expect(await inDatabase()).toEqual({ html, pictures: PICTURES })
    const data = await persist.hydrate()
    store.init(data.canvases)
    actions.hydrateLogs(data)
    expect(store.getFrame(frameId)?.name).toBe('Hero')
    expect(given()).toEqual([comment.id])
  })

  it('deleted, back and deleted again, it stays deleted, and the shutdown waits for it', async () => {
    slowDeletions(30)
    remove()
    await bringBack()
    remove()
    await persist.flush((id) => store.getFrame(id))
    expect(await inDatabase()).toEqual({ html: undefined, pictures: [] })
  })

  it('a restart between the two leaves the comments kept, and given to nobody', async () => {
    const comment = await say('@Diazo make it bigger')
    remove()
    await persist.flush((id) => store.getFrame(id))
    const data = await persist.hydrate()
    store.init(data.canvases)
    actions.hydrateLogs(data)
    expect(given()).toEqual([])
    expect(actions.nextWork(canvasId, AGENT)).toBeUndefined()
    await bringBack()
    expect(given()).toEqual([comment.id])
  })
})

describe('the id asked for', () => {
  it('is given when no frame has it, once', async () => {
    remove()
    const both = await Promise.all([bringBack(), bringBack()])
    expect(new Set(both.map((f) => f?.id)).size).toBe(2)
    expect(both.filter((f) => f?.id === frameId)).toHaveLength(1)
    expect(store.getCanvas(canvasId)?.frames).toHaveLength(2)
  })

  it('is not given when a frame has it, on this canvas or on another, nor when only the database knows it', async () => {
    const other = store.createCanvas('Other', 'zoe')
    const there = actions.createFrame(other.id, { name: 'Theirs' }, ann)!
    await db.insert(t.frames).values({
      ...{ id: 'onlyInBase', canvasId: 'gone', name: 'x', x: 0, y: 0, width: 1, height: 1, html: '' },
      ...{ createdAt: 1, updatedAt: 1, updatedBy: 'x' },
    })
    for (const id of [frameId, there.id, 'onlyInBase']) {
      const made = await bringBack(HTML, id)
      expect(made?.id).toMatch(/^[A-Za-z0-9_-]{10}$/)
      expect(made?.id).not.toBe(id)
    }
    expect(store.getFrame(there.id)?.canvasId).toBe(other.id)
  })

  it('must look like one of ours', async () => {
    for (const id of [
      'short',
      'elevenchars',
      'ten chars!',
      '../../../x',
      '',
      7,
      null,
      undefined,
      { id: 'x' },
      ['aaaaaaaaaa'],
    ]) {
      const made = await bringBack(HTML, id)
      expect(made?.id).toMatch(/^[A-Za-z0-9_-]{10}$/)
      expect(made?.id).not.toBe(id)
    }
  })

  it('costs the frame its id, never the frame, when the database does not answer', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    remove()
    await persist.flush(() => undefined)
    vi.spyOn(db, 'select').mockImplementationOnce(() => {
      throw new Error('no database')
    })
    const made = await bringBack()
    expect(made?.name).toBe('Hero')
    expect(made?.id).not.toBe(frameId)
  })

  describe('that another canvas keeps something under', () => {
    const at = { canvasId: '', frameId: '' }
    const design = { html: HTML, width: 4, height: 3 }
    const version = { ...design, savedAt: 1, savedBy: 'Ann' }
    const run = { runId: 'run', name: 'Hero', created: true, touchedAt: 1 }
    /** Asked for on somebody else's canvas. */
    const takenAway = async () => {
      const other = store.createCanvas('Other', 'zoe')
      return (await actions.recreateFrame(other.id, { name: 'Mine' }, ann, frameId))!.id === frameId
    }
    /** The activity has a line for every frame there was: without it, the rest shows. */
    const forgetActivity = async () => {
      for (const { id } of store.allCanvases()) actions.getActivity(id).length = 0
      await db.delete(t.activity)
    }
    /* a version goes with its frame, unless a revert took the frame away */
    const takeOut = () => actions.deleteFrame(frameId, ann, { keepHistory: true })
    beforeEach(() => Object.assign(at, { canvasId, frameId }))

    it.each<[string, () => unknown]>([
      ['a version', () => db.insert(t.frameVersions).values({ id: nanoid(), ...at, ...version })],
      [
        'a version on its way to the database',
        () => persist.saveFrameVersion({ id: nanoid(), ...at, ...version, htmlBytes: HTML.length }),
      ],
      [
        'a comparison with a web page',
        () =>
          db.insert(t.driftComparisons).values({
            ...{ id: nanoid(), ...at, url: 'https://a.test', via: 'server', source: 'ui' },
            ...{ requestedBy: 'Ann', createdAt: 1 },
          }),
      ],
      ['what a run did to it', () => db.insert(t.runFrames).values({ ...at, ...run })],
      [
        'what a run does to it now',
        () => {
          const live = runs.openRun({ canvasId, kind: 'task', agent: AGENT, owner: { name: 'Ann' }, title: 'Hero' })
          runs.moveRun(live.id, 'failed')
          runFrames.noteCreatedFor(live.id, undefined, store.getFrame(frameId)!)
        },
      ],
      ['a comment', () => say('Here')],
      ['a drawing', () => draw()],
      [
        'a decision',
        () =>
          db.insert(t.decisions).values({ id: nanoid(), ...at, text: 'x', source: 'comment', fromName: 'Ann', at: 1 }),
      ],
      [
        'a reference',
        () =>
          db
            .insert(t.memoryReferences)
            .values({ id: nanoid(), ...at, ...design, title: 'x', pinnedBy: 'Ann', pinnedAt: 1 }),
      ],
      [
        'a dev task on two frames',
        () =>
          db.insert(t.frameDevTasks).values({
            ...{ id: nanoid(), canvasId, frameIds: ['another-one', frameId], requestedByUserId: 'ann' },
            ...{
              requestedByName: 'Ann',
              agent: 'x',
              hostLabel: 'x',
              state: 'queued',
              handoff: {},
              createdAt: 1,
              updatedAt: 1,
            },
          } as typeof t.frameDevTasks.$inferInsert),
      ],
    ])('is not given there for %s, and is given here', async (_, keep) => {
      takeOut()
      await persist.flush(() => undefined)
      await forgetActivity()
      expect(await takenAway()).toBe(true)
      actions.deleteFrame(frameId, ann)
      await forgetActivity()
      await bringBack()
      await keep()
      takeOut()
      await forgetActivity()
      expect(await takenAway()).toBe(false)
      expect((await bringBack())?.id).toBe(frameId)
    })

    it('is not given there when nothing is left of the frame but its activity', async () => {
      remove()
      expect(await takenAway()).toBe(false)
      await persist.flush(() => undefined)
      actions.getActivity(canvasId).length = 0
      expect(await takenAway()).toBe(false)
      expect((await bringBack())?.id).toBe(frameId)
    })

    it('is given here after the canvas was copied with the reference of a frame that is gone', async () => {
      actions.pinReference(canvasId, frameId, ann)
      remove()
      const copy = (await store.duplicateCanvas(canvasId, 'zoe', 'Zoe'))!
      expect(copy.references).toHaveLength(1)
      expect((await bringBack())?.id).toBe(frameId)
    })
  })
})

describe('the version of the frame', () => {
  it('is a later one even within the same millisecond, so an edit of before is refused', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.now())
    /* two edits in one millisecond: the frame is ahead of the clock */
    for (const x of [1, 2]) actions.updateFrame(frameId, { x }, ann)
    const before = store.getFrame(frameId)!.updatedAt
    remove()
    expect((await bringBack())!.updatedAt).toBeGreaterThan(before)
  })
})

describe('the comments of a deleted frame', () => {
  it('are given to nobody, drawings and answers included, and come back as they were', async () => {
    const clicked = await say('Too small')
    const answer = actions.replyToComment(clicked.id, 'Agreed', 'Ben', 'ben')!
    const drawn = await draw()
    const aside = actions.replyToComment(drawn.id, 'Yes', 'Ben', 'ben')!
    const solved = await say('Done')
    actions.resolveComment(solved.id, 'Ann')
    const onPage = (await actions.addCanvasComment(canvasId, { pageId, x: 1, y: 2, text: 'Page' }, 'Ann', 'ann'))!
    const before = structuredClone(actions.getComments(canvasId))
    remove()
    expect(given()).toEqual([onPage.id])
    room.mockClear()
    await bringBack()
    const back = actions.getComments(canvasId)
    expect(ids(back)).toEqual(ids(before))
    /* only the version its ink was made on is new */
    const same = (c: ElementComment) => ({ ...c, ...(c.ink ? { ink: { ...c.ink, frameVersion: 0 } } : {}) })
    expect(back.map(same)).toEqual(before.map(same))
    /* the room hears the frame first, then each thread from its first comment */
    expect(room.mock.calls.map(([, m]) => m.type).slice(0, 6)).toEqual(['frame:created', ...Array(5).fill('comment')])
    const order = heard('comment').map((m) => m.comment.id)
    expect(new Set(order)).toEqual(new Set([clicked, answer, drawn, aside, solved].map((c) => c.id)))
    expect(order.indexOf(clicked.id)).toBeLessThan(order.indexOf(answer.id))
    expect(order.indexOf(drawn.id)).toBeLessThan(order.indexOf(aside.id))
  })

  it('come back beside its sliders, who set them and what is asked, and no drawing says that it changed', async () => {
    const asked = ' data-ask="16" data-ask-why="Dusk" data-ask-by="Codex" data-ask-at="9"'
    const set = `<style data-doop-slider="Time" data-min="5" data-max="21" data-step="0.25" data-unit="time" data-left="13" data-by="Codex" data-set-by="ann"${asked}>:root{--time:18.75}</style>`
    const lake = { name: 'Lake', html: set + HTML, width: 400, height: 300 }
    frameId = actions.createFrame(canvasId, lake, ann, { id: nanoid(10) })!.id
    const { html } = store.getFrame(frameId)!
    expect(html).toBe(set + HTML)
    const [comment, drawn] = [await say('Too small'), await draw()]
    remove()
    await bringBack(html)
    expect(store.getFrame(frameId)?.html).toBe(html)
    expect(new Set(given())).toEqual(new Set([comment.id, drawn.id]))
    expect(actions.findComment(drawn.id)?.ink?.frameVersion).toBe(store.getFrame(frameId)?.updatedAt)
  })

  it('open ones come back after a hundred others, a solved one that old does not', async () => {
    const [kept, old] = [await say('Open'), await say('Solved')]
    actions.resolveComment(old.id, 'Ann')
    remove()
    for (let i = 0; i < 101; i++)
      await actions.addCanvasComment(canvasId, { pageId, x: 1, y: 2, text: `Later ${i}` }, 'Ann', 'ann')
    await bringBack()
    expect(given()).toContain(kept.id)
    expect(given()).not.toContain(old.id)
  })

  it('a drawing does not say that the frame changed when it comes back the same, and does when it is another', async () => {
    const drawn = await draw()
    const version = () => actions.findComment(drawn.id)?.ink?.frameVersion
    remove()
    await bringBack()
    expect(version()).toBe(store.getFrame(frameId)?.updatedAt)
    const seen = version()
    remove()
    await bringBack('<h1>Another</h1>')
    expect(version()).toBe(seen)
    expect(store.getFrame(frameId)?.updatedAt).not.toBe(seen)
  })
})

describe('nobody is told again', () => {
  const sent = () => mocks.sendMail.mock.calls.map(([mail]) => mail.to)

  it('one event for the frame, none for its comments, no start of the agent', async () => {
    await say('@Diazo make it bigger')
    await say('A note')
    await vi.waitFor(() => expect(mocks.woken).toHaveBeenCalledTimes(1))
    vi.clearAllMocks()
    remove()
    await bringBack()
    await new Promise((done) => setTimeout(done, 20))
    expect(told.mock.calls.map(([, event]) => event.type)).toEqual(['frame.created'])
    expect(mocks.woken).not.toHaveBeenCalled()
    expect(heard('activity').map((m) => m.item.message)).toEqual(['deleted frame “Hero”', 'created frame “Hero”'])
  })

  it('a waiting email leaves once when the frame is back in time, and never when it is not', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await say('Too small')
    remove()
    await bringBack()
    await vi.advanceTimersByTimeAsync(notify.COALESCE_MS)
    expect(sent()).toEqual(['ben@example.com'])
    await vi.advanceTimersByTimeAsync(notify.COALESCE_MS)
    mocks.sendMail.mockClear()
    await say('Too big')
    await draw()
    remove()
    await vi.advanceTimersByTimeAsync(notify.COALESCE_MS)
    await bringBack()
    await vi.advanceTimersByTimeAsync(2 * notify.COALESCE_MS)
    expect(sent()).toEqual([])
  })
})

describe('a request to the agent', () => {
  it('nobody had begun comes back stopped: the next one is taken alone', async () => {
    const asked = await say('@Diazo make it bigger')
    remove()
    expect(actions.pendingWorkAgents(canvasId)).toEqual([])
    expect(actions.nextWork(canvasId, AGENT)).toBeUndefined()
    expect(actions.takeAgentCommentsFor(canvasId, AGENT)).toEqual([])
    await bringBack()
    const reason = { failureReason: FRAME_WAS_GONE_REASON, failedAt: expect.any(Number) }
    expect(actions.findComment(asked.id)).toMatchObject(reason)
    expect(actions.pendingWorkAgents(canvasId)).toEqual([])
    const next = await say('@Diazo and bolder')
    expect(ids(actions.takeAgentCommentsFor(canvasId, AGENT))).toEqual([next.id])
    /* it is in its row: a restart does not start it either */
    await persist.flush((id) => store.getFrame(id))
    const [row] = await db.select().from(t.comments).where(eq(t.comments.id, asked.id))
    expect(row).toMatchObject(reason)
    actions.retryComment(asked.id, 'Ann')
    expect(ids(actions.takeAgentCommentsFor(canvasId, AGENT))).toEqual([asked.id])
  })

  it('taken, failed, solved or waiting for an answer before comes back exactly as it was', async () => {
    const [taken, failed, solved, plain] = [
      await say('@Diazo one'),
      await say('@Diazo two'),
      await say('@Diazo three'),
      await say('@Diazo four'),
    ]
    actions.takeAgentCommentsFor(canvasId, AGENT)
    actions.failComment(failed.id, 'No key')
    actions.resolveComment(solved.id, 'Ann')
    actions.askQuestion(plain.id, { name: AGENT, isDiazo: true }, { text: 'How big?', choices: [] })
    const states = () => structuredClone([taken, failed, solved, plain].map((c) => actions.findComment(c.id)))
    const before = states()
    const runState = () => runs.runOfAsk(actions.findComment(plain.id)!.reviewId!)?.state
    expect(runState()).toBe('needs_input')
    remove()
    await bringBack()
    expect(states()).toEqual(before)
    expect(runState()).toBe('needs_input')
  })
})

describe('the task of a request', () => {
  const ASK = '@Diazo do this'
  const used = async () => {
    const rows = await db.select().from(t.residentUsage).orderBy(t.residentUsage.userId)
    return rows.map((row) => row.used)
  }
  const clicked = async (payer?: string) => {
    const comment = await say(ASK)
    actions.holdTask(comment, payer)
    return comment
  }
  const answered = async (payer: string) => {
    const root = await say('Too small')
    const at = Date.now()
    const by = { authorName: 'Ben', authorUserId: 'ben', createdAt: at, sentAt: at }
    const ask = { id: `ask_name.${root.id}`, canvasId, pageId: root.pageId ?? '', status: 'sent' as const, ...by }
    actions.replyToComment(root.id, ASK, 'Ben', 'ben', 'user', { ids: [], agents: ['Diazo'] }, 'Diazo')
    actions.placeAsk(ask, 'Diazo', [root.id], { held: payer, how: 'name' })
    return root
  }
  const drawn = async (payer: string) => {
    const comment = await draw()
    actions.writeWords(comment, ASK)
    const { change } = actions.lifeOf(comment)
    actions.tellWords(comment.id, { change, people: [], agent: 'Diazo', held: payer })
    return comment
  }
  const retried = async (payer: string) => {
    const comment = await say(ASK)
    actions.failComment(comment.id, 'No key')
    actions.holdTask(actions.retryComment(comment.id, 'Ben')!, payer)
    return comment
  }
  /** Long enough for a task given back by mistake to reach the database. */
  const settled = async () => {
    await new Promise((done) => setTimeout(done, 30))
    return used()
  }
  /* Ann and Ben, ten tasks each */
  beforeEach(async () => {
    await db.delete(t.residentUsage)
    await db.insert(t.residentUsage).values(['ann', 'ben'].map((userId) => ({ userId, used: 10, updatedAt: 1 })))
  })

  it.each([
    ['clicked', clicked],
    ['an answer', answered],
    ['drawn', drawn],
    ['asked again with Retry', retried],
  ])('%s goes back to who paid, once, however often the frame goes', async (_, ask) => {
    const asked = await ask('ben')
    for (let i = 0; i < 2; i++) {
      remove()
      expect(await settled()).toEqual([10, 9])
      await bringBack()
      expect(actions.findComment(asked.id)?.failureReason).toBe(FRAME_WAS_GONE_REASON)
      expect(await settled()).toEqual([10, 9])
    }
  })

  it('goes back to each of several people, and again after a Retry', async () => {
    const asked = await clicked('ann')
    await drawn('ben')
    await answered('ben')
    remove()
    expect(await settled()).toEqual([9, 8])
    await bringBack()
    actions.holdTask(actions.retryComment(asked.id, 'Ben')!, 'ben')
    remove()
    expect(await settled()).toEqual([9, 7])
  })

  it('stays spent when an agent had begun, when it failed or was solved, and when nobody paid', async () => {
    const begun = await clicked('ann')
    actions.takeAgentCommentsFor(canvasId, AGENT)
    /* told who paid after the agent had begun */
    actions.holdTask(begun, 'ann')
    actions.failComment((await clicked('ann')).id, 'No key')
    actions.resolveComment((await clicked('ann')).id, 'Ann')
    await clicked()
    remove()
    await bringBack()
    expect(await settled()).toEqual([10, 10])
  })

  it('goes back at once when the frame went while it was being asked', async () => {
    const comment = await say(ASK)
    remove()
    actions.holdTask(comment, 'ann')
    expect(await settled()).toEqual([9, 10])
    await bringBack()
    expect(await settled()).toEqual([9, 10])
  })
})

describe('a comment an outside agent takes because a person told it to', () => {
  const claude = { name: 'Claude Code', account: 'ann' }
  const used = async () => (await db.select().from(t.residentUsage)).map((row) => row.used)

  it('tells nobody, starts nobody and spends nothing', async () => {
    await db.delete(t.residentUsage)
    const [plain, second] = [await say('Softer'), await draw()]
    vi.clearAllMocks()
    expect(ids(actions.takeComments([plain, second], claude))).toEqual([plain.id, second.id])
    expect(actions.takeComments([plain, second], claude)).toEqual([])
    await new Promise((done) => setTimeout(done, 30))
    for (const call of [told, mocks.woken, mocks.sendMail]) expect(call).not.toHaveBeenCalled()
    expect(await used()).toEqual([])
    expect(heard('comment')).toHaveLength(2)
    expect(actions.takeAgentCommentsFor(canvasId, AGENT)).toEqual([])
  })

  it('gives back the task of a request that waited for Diazo, once, and Diazo no longer gets it', async () => {
    await db.delete(t.residentUsage)
    await db.insert(t.residentUsage).values({ userId: 'ann', used: 10, updatedAt: 1 })
    const asked = await say('@Diazo do this')
    actions.holdTask(asked, 'ann')
    for (let i = 0; i < 2; i++) actions.takeComments([asked], claude)
    await vi.waitFor(async () => expect(await used()).toEqual([9]))
    expect(actions.takeAgentCommentsFor(canvasId, AGENT)).toEqual([])
    expect(actions.findComment(asked.id)?.claimedBy).toBe('Claude Code')
  })

  it('finishes words that were still being written, which are told once', async () => {
    const input = { x: 5, y: 5, text: 'Softer', unfinished: { picked: [] } }
    const comment = (await actions.addElementComment(frameId, input, 'Ann', 'ann'))!
    const created = () => told.mock.calls.filter(([, event]) => event.type === 'comment.created').length
    expect([actions.isUnfinished(comment.id), created()]).toEqual([true, 0])
    actions.takeComments([comment], claude)
    expect([actions.isUnfinished(comment.id), created()]).toEqual([false, 1])
    actions.takeComments([comment], claude)
    expect(created()).toBe(1)
  })
})

describe('the decision on a frame of a run', () => {
  it.each(['failed', 'stopped', 'needs_review'] as const)('of a run that is %s does not wake up', async (state) => {
    const run = runs.openRun({ canvasId, kind: 'task', agent: AGENT, owner: { name: 'Ann' }, title: 'Hero' })
    runs.moveRun(run.id, 'running')
    runFrames.noteCreatedFor(run.id, undefined, store.getFrame(frameId)!)
    runs.moveRun(run.id, state)
    expect(runFrames.hasPendingFrame(run.id)).toBe(true)
    remove()
    await bringBack()
    await vi.waitFor(async () => {
      const [record] = await runFrames.recordsOnFrame(frameId)
      expect(record).toMatchObject({ decision: 'reverted', decidedBy: { name: 'Ann' } })
    })
    expect(runFrames.hasPendingFrame(run.id)).toBe(false)
    expect(runs.getRun(run.id)?.state).toBe(state === 'needs_review' ? 'done' : state)
  })
})
