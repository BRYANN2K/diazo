import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CommentLife } from '../server/commentLife.ts'
import type { Canvas, ElementComment, Frame } from '../shared/types.ts'

/* The notifier sits on the canvas event bus behind the real action layer, so
   these tests post real comments and only stub what leaves the process:
   persistence, the SMTP mailer, the recipient lookup and workspace rolls. */
const mocks = vi.hoisted(() => ({
  sendMail: vi.fn(async (_mail: { to: string; subject: string; text: string }) => {}),
  mailable: vi.fn(async (ids: string[]) => ids.map((id) => ({ id, name: id, email: `${id}@example.com` }))),
  workspaceMembers: vi.fn((_id: string): string[] => []),
  saveComment: vi.fn((_comment: ElementComment) => {}),
  saveCommentNow: vi.fn(async (_comment: ElementComment, _life?: CommentLife) => {}),
  deleteCommentNow: vi.fn(async (_comment: ElementComment) => {}),
  forgetComment: vi.fn((_id: string) => {}),
  wake: vi.fn(),
  /* the free tasks: how many are left, and what was spent and given back */
  tasks: { left: 5, spent: 0 },
  /* what a look-up of names waits for */
  lookup: vi.fn(async () => {}),
}))
/* the last test keeps its comment in a database of its own, by the real writes */
const real = vi.hoisted(() => ({ persist: undefined as typeof import('../server/db/persist.ts') | undefined }))
vi.mock('../server/db/index.ts', async () => {
  const { PGlite } = await import('@electric-sql/pglite')
  const { drizzle } = await import('drizzle-orm/pglite')
  return { db: drizzle(new PGlite(), { schema: await import('../server/db/schema.ts') }) }
})
vi.mock('../server/db/persist.ts', async (importOriginal) => {
  real.persist = await importOriginal<typeof import('../server/db/persist.ts')>()
  return {
    saveFrame: () => {},
    saveFrameNow: async () => {},
    saveCanvas: () => {},
    saveTask: () => {},
    saveFeedback: () => {},
    saveComment: mocks.saveComment,
    saveCommentNow: mocks.saveCommentNow,
    isDeletedComment: real.persist.isDeletedComment,
    deleteCommentNow: mocks.deleteCommentNow,
    forgetComment: mocks.forgetComment,
    deleteComment: () => {},
    readComment: (id: string) => real.persist!.readComment(id),
    moveDrawnVersion: async () => {},
    saveActivity: () => {},
    saveDecision: () => {},
    saveProposal: () => {},
  }
})
vi.mock('../server/resident.ts', () => ({ onFeedback: mocks.wake }))
vi.mock('../server/mailer.ts', () => ({ mailerConfigured: true, sendMail: mocks.sendMail }))
vi.mock('../server/notificationPrefs.ts', () => ({ mailableForComments: mocks.mailable }))
vi.mock('../server/allowance.ts', () => ({
  consumeResidentTask: async () => {
    const ok = mocks.tasks.left > 0
    if (ok) {
      mocks.tasks.left -= 1
      mocks.tasks.spent += 1
    }
    return { ok, byoModel: false, used: mocks.tasks.spent, limit: mocks.tasks.spent + mocks.tasks.left }
  },
  heldTask: (gate: { ok: boolean }, userId: string) => (gate.ok ? userId : undefined),
  giveBackResidentTask: async () => {
    mocks.tasks.left += 1
    mocks.tasks.spent -= 1
  },
}))
vi.mock('../server/canvasPeople.ts', async () => {
  const { resolveMentions } = await import('../shared/personMentions.ts')
  const people = ['alice', 'bob', 'carol'].map((id) => ({ id, name: id }))
  return {
    pickedIds: (value: unknown) => value,
    threadAuthorIds: () => [],
    resolveCommentMentions: async (_canvas: unknown, text: string, { picked }: { picked?: string[] } = {}) => {
      await mocks.lookup()
      return resolveMentions(text, { people, picked })
    },
  }
})
vi.mock('../server/workspaces.ts', () => ({
  workspaceMemberIds: mocks.workspaceMembers,
  isWorkspaceMember: (id: string, userId: string) => mocks.workspaceMembers(id).includes(userId),
  hasRole: () => false,
}))

const actions = await import('../server/actions.ts')
const events = await import('../server/events.ts')
const notify = await import('../server/commentNotifications.ts')
const { finishWords, readNames, finishBeforeAnswer } = await import('../server/commentWords.ts')
const { once, remove, saveWords } = await import('../server/commentWrites.ts')
const { store } = await import('../server/store.ts')
const { resolveMentions } = await import('../shared/personMentions.ts')

const CANVAS: Canvas = {
  id: 'c1',
  name: 'Landing',
  ownerId: 'alice',
  memberIds: ['bob'],
  workspaceId: 'ws1',
  linkAccess: 'edit', // dave, below, comes in through the share link
  createdAt: 0,
  updatedAt: 0,
  frames: [],
}
const FRAME: Frame = {
  id: 'f1',
  canvasId: CANVAS.id,
  name: 'Hero',
  html: '<h1>Hi</h1><p/>',
  x: 0,
  y: 0,
  width: 10,
  height: 10,
  createdAt: 0,
  updatedAt: 0,
  updatedBy: 'alice',
}

const PAGES = [{ id: 'p1', name: 'Page 1' }]

let unsubscribe = () => {}

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  Object.assign(mocks.tasks, { left: 5, spent: 0 })
  mocks.workspaceMembers.mockReturnValue(['carol'])
  actions.wire(
    () => {},
    () => {},
  )
  actions.hydrateLogs({
    tasks: new Map(),
    feedback: new Map(),
    comments: new Map([[CANVAS.id, []]]),
    activity: new Map(),
    decisions: new Map(),
    proposals: new Map(),
  })
  vi.spyOn(store, 'getFrame').mockImplementation((id) => (id === FRAME.id ? FRAME : undefined))
  /* a comment stamps its element's id into the frame: apply it to the fixture */
  vi.spyOn(store, 'updateFrame').mockImplementation((id, patch) => {
    const f = store.getFrame(id)
    return f ? Object.assign(f, patch) : undefined
  })
  vi.spyOn(store, 'getCanvas').mockImplementation((id) => (id === CANVAS.id ? { ...CANVAS, pages: PAGES } : undefined))
  unsubscribe = events.onCanvasEvent(notify.onCanvasEvent)
})

afterEach(async () => {
  unsubscribe()
  if (!vi.isFakeTimers()) {
    /* held on a real timer, which these fake ones never ring: out of the mail */
    for (const left of actions.getComments(CANVAS.id))
      notify.onCanvasEvent(CANVAS.id, { type: 'comment.deleted', comment: left })
    vi.useFakeTimers()
  }
  /* drain anything a test left in the window so it cannot leak into the next */
  await vi.advanceTimersByTimeAsync(notify.COALESCE_MS)
  vi.useRealTimers()
})

async function comment(text: string, from = 'alice', userId = from) {
  return (await actions.addElementComment(FRAME.id, { selector: 'h1', snippet: '<h1/>', text }, from, userId))!
}

async function deliver() {
  await vi.advanceTimersByTimeAsync(notify.COALESCE_MS)
}

const sentTo = () => mocks.sendMail.mock.calls.map(([m]) => m.to).sort()

describe('who is told', () => {
  it('emails the invited and workspace members, never the author', async () => {
    await comment('Too small', 'alice')
    await deliver()
    expect(sentTo()).toEqual(['bob@example.com', 'carol@example.com'])
  })

  it('tells a share-link visitor about replies to their thread, and not the replier', async () => {
    const root = await comment('Can this be bigger?', 'dave')
    mocks.sendMail.mockClear()
    await deliver()
    mocks.sendMail.mockClear()
    actions.replyToComment(root.id, 'Sure', 'alice', 'alice')
    await deliver()
    expect(sentTo()).toEqual(['bob@example.com', 'carol@example.com', 'dave@example.com'])
  })

  it("sends an agent's reply to the account that ran it", async () => {
    const root = await comment('Make it pop', 'dave')
    await deliver()
    mocks.sendMail.mockClear()
    /* MCP attributes an agent reply to the connecting user — alice here */
    actions.replyToComment(root.id, 'Done — bumped the heading', 'Doop', 'alice', 'agent')
    await deliver()
    expect(sentTo()).toContain('alice@example.com')
    expect(sentTo()).toContain('dave@example.com')
  })

  it('sends nothing when the recipient opted out, was banned, or is gone', async () => {
    mocks.workspaceMembers.mockReturnValue([]) // bob is the only recipient left
    mocks.mailable.mockResolvedValueOnce([])
    await comment('Hello', 'alice')
    await deliver()
    expect(mocks.sendMail).not.toHaveBeenCalled()
  })

  it('sends nothing to someone who lost access inside the window', async () => {
    const root = await comment('Can this be bigger?', 'dave') // a share-link visitor
    await deliver()
    mocks.sendMail.mockClear()
    actions.replyToComment(root.id, 'Sure', 'alice', 'alice')
    /* before the batch sends: bob is removed, carol's workspace membership
       ends, and the share link dave came in through is turned off */
    vi.spyOn(store, 'getCanvas').mockReturnValue({ ...CANVAS, memberIds: [], linkAccess: 'none' })
    mocks.workspaceMembers.mockReturnValue([])
    await deliver()
    expect(mocks.sendMail).not.toHaveBeenCalled()
  })

  it('sends nothing when the canvas was deleted inside the window', async () => {
    await comment('Hello', 'alice')
    vi.spyOn(store, 'getCanvas').mockReturnValue(undefined)
    await deliver()
    expect(mocks.sendMail).not.toHaveBeenCalled()
  })
})

describe('coalescing', () => {
  it('bundles a burst from one person into one email per recipient', async () => {
    await comment('One', 'alice')
    await comment('Two', 'alice')
    await comment('Three', 'alice')
    expect(notify.pendingBatches()).toBe(2)
    await deliver()
    expect(mocks.sendMail).toHaveBeenCalledTimes(2)
    const toBob = mocks.sendMail.mock.calls.map(([m]) => m).find((m) => m.to === 'bob@example.com')!
    expect(toBob.subject).toBe('alice left 3 comments on “Landing”')
    expect(toBob.text).toContain('“One”')
    expect(toBob.text).toContain('“Three”')
    expect(notify.pendingBatches()).toBe(0)
  })

  it('counts several authors as "new comments"', async () => {
    await comment('One', 'alice')
    await comment('Two', 'dave')
    await deliver()
    const toBob = mocks.sendMail.mock.calls.map(([m]) => m).find((m) => m.to === 'bob@example.com')!
    expect(toBob.subject).toBe('2 new comments on “Landing”')
  })

  it('waits the full window before sending', async () => {
    await comment('One', 'alice')
    await vi.advanceTimersByTimeAsync(notify.COALESCE_MS - 1000)
    expect(mocks.sendMail).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
    expect(mocks.sendMail).toHaveBeenCalled()
  })
})

describe('the email itself', () => {
  const person = { id: 'bob', name: 'Bob', email: 'bob@example.com' }

  it('says "the canvas" for a comment pinned to the canvas and links to its page', async () => {
    const root = (await actions.addCanvasComment(
      CANVAS.id,
      { pageId: 'p1', x: 10, y: 20, text: 'Gap here' },
      'alice',
      'alice',
    ))!
    await deliver()
    const toBob = mocks.sendMail.mock.calls.map(([m]) => m).find((m) => m.to === 'bob@example.com')!
    expect(toBob.subject).toBe('alice commented on “Landing”')
    expect(toBob.text).toContain('alice commented on the canvas:')
    expect(toBob.text).toContain(`/c/c1?page=p1&comment=${root.id}`)
    expect(toBob.text).not.toContain('frame=')
  })

  it('names the author and frame, quotes the text, and deep-links the thread', async () => {
    const root = await comment('Too small', 'alice')
    const mail = notify.digest(person, CANVAS, [{ comment: root, frameName: FRAME.name, actorKind: 'user' }])
    expect(mail.to).toBe('bob@example.com')
    expect(mail.subject).toBe('alice commented on “Landing”')
    expect(mail.text).toContain('Hi Bob,')
    expect(mail.text).toContain('alice commented on “Hero”:')
    expect(mail.text).toContain('“Too small”')
    expect(mail.text).toContain(`/c/c1?frame=f1&comment=${root.id}`)
    expect(mail.text).toContain('/settings?pane=account')
  })

  it('links a reply to its root, since only roots have pins', async () => {
    const root = await comment('Too small', 'dave')
    const reply = actions.replyToComment(root.id, 'Agreed', 'alice', 'alice')!
    const mail = notify.digest(person, CANVAS, [{ comment: reply, frameName: FRAME.name, actorKind: 'user' }])
    expect(mail.subject).toBe('alice replied on “Landing”')
    expect(mail.text).toContain('alice replied in “Hero”:')
    expect(mail.text).toContain(`&comment=${root.id}`)
    expect(mail.text).not.toContain(`&comment=${reply.id}`)
  })

  it('trims very long comments', async () => {
    const root = await comment('x'.repeat(2000), 'alice')
    const mail = notify.digest(person, CANVAS, [{ comment: root, frameName: FRAME.name, actorKind: 'user' }])
    expect(mail.text).toContain('x'.repeat(597) + '…')
    expect(mail.text).not.toContain('x'.repeat(598))
  })
})

describe('@mentions', () => {
  const mails = () => mocks.sendMail.mock.calls.map(([m]) => m)
  const tagged = (ids: string[]) => ({ ids, agents: [] })

  async function mention(text: string, ids: string[], from = 'alice') {
    return (await actions.addElementComment(
      FRAME.id,
      { selector: 'h1', snippet: '<h1/>', text, mentions: tagged(ids) },
      from,
      from,
    ))!
  }

  it('emails a mentioned person at once, and leaves them out of the digest', async () => {
    const root = await mention('@bob can you check the spacing?', ['bob'])
    await vi.advanceTimersByTimeAsync(0)
    expect(mails().map((m) => m.to)).toEqual(['bob@example.com'])
    const [sent] = mails()
    expect(sent!.subject).toBe('alice mentioned you on “Landing”')
    expect(sent!.text).toContain('alice mentioned you in “Hero”:')
    expect(sent!.text).toContain(`/c/c1?frame=f1&comment=${root.id}`)
    mocks.sendMail.mockClear()
    await deliver()
    expect(sentTo()).toEqual(['carol@example.com'])
  })

  it('writes to nobody else when the person mentioned turned emails off', async () => {
    /* the name was read against everyone, so it is bob's mention even if
       bob is not mailable: nobody with a shorter name gets it instead */
    mocks.mailable.mockImplementation(async (ids: string[]) =>
      ids.filter((id) => id !== 'bob').map((id) => ({ id, name: id, email: `${id}@example.com` })),
    )
    await mention('@bob ok?', ['bob'])
    await vi.advanceTimersByTimeAsync(0)
    expect(mocks.sendMail).not.toHaveBeenCalled()
    await deliver()
    expect(sentTo()).toEqual(['carol@example.com'])
    mocks.mailable.mockImplementation(async (ids: string[]) =>
      ids.map((id) => ({ id, name: id, email: `${id}@example.com` })),
    )
  })

  it('never mails the author about their own mention', async () => {
    await mention('@alice note to self', ['alice'])
    await vi.advanceTimersByTimeAsync(0)
    expect(mocks.sendMail).not.toHaveBeenCalled()
  })

  it('never mails someone who cannot open the canvas', async () => {
    vi.spyOn(store, 'getCanvas').mockReturnValue({ ...CANVAS, pages: PAGES, linkAccess: 'none' })
    await mention('@erin look', ['erin'])
    await vi.advanceTimersByTimeAsync(0)
    expect(mocks.sendMail).not.toHaveBeenCalled()
  })

  it('reaches someone in the thread who is not a member', async () => {
    const root = await comment('Can this be bigger?', 'dave')
    await deliver()
    mocks.sendMail.mockClear()
    actions.replyToComment(root.id, 'Done, @dave', 'alice', 'alice', 'user', tagged(['dave']))
    await vi.advanceTimersByTimeAsync(0)
    expect(sentTo()).toEqual(['dave@example.com'])
  })

  it('lets an agent tag the person whose account ran it', async () => {
    const root = await comment('Make it pop', 'dave')
    await deliver()
    mocks.sendMail.mockClear()
    actions.replyToComment(root.id, 'Done. @alice', 'Doop', 'alice', 'agent', tagged(['alice']))
    await vi.advanceTimersByTimeAsync(0)
    expect(mails().find((m) => m.to === 'alice@example.com')?.subject).toBe('Doop mentioned you on “Landing”')
  })

  it('queues the digest at once, so a reply never lands before its parent', async () => {
    await mention('@bob first', ['bob'])
    await comment('second', 'alice')
    await deliver()
    const toCarol = mails().find((m) => m.to === 'carol@example.com')!
    expect(toCarol.text.indexOf('first')).toBeLessThan(toCarol.text.indexOf('second'))
  })
})

describe('a drawing', () => {
  const mails = () => mocks.sendMail.mock.calls.map(([m]) => m)
  const toBob = () => mails().filter((m) => m.to === 'bob@example.com')

  async function draw(frame: Frame | null = FRAME) {
    const bbox = { x: 1, y: 1, width: 5, height: 5 }
    const strokes = [{ kind: 'pen' as const, points: [{ x: 1, y: 1 }] }]
    const on = frame ? { frameId: frame.id, frameVersion: 0, localBbox: bbox } : {}
    const input = { pageId: 'p1', ink: { strokes, bbox, ...on }, targets: [], refs: [] }
    return (await actions.addDrawnComment(CANVAS.id, input, 'alice', 'alice'))!
  }
  const say = (drawn: Awaited<ReturnType<typeof draw>>, text: string, ids: string[] = [], before: string[] = []) => {
    actions.writeWords(drawn, text)
    const { change } = actions.lifeOf(drawn)
    const [agent] = resolveMentions(text, {}).agents
    actions.tellWords(drawn.id, { change, people: ids, before, agent })
  }

  it('is in one email, with the words written after the stroke', async () => {
    const drawn = await draw()
    await vi.advanceTimersByTimeAsync(notify.COALESCE_MS / 2)
    say(drawn, 'Too smal')
    say(drawn, 'Too small')
    await deliver()
    await deliver()
    expect(sentTo()).toEqual(['bob@example.com', 'carol@example.com'])
    const [mail] = toBob()
    expect(mail!.subject).toBe('alice drew on “Landing”')
    expect(mail!.text).toContain('alice drew on “Hero”:\n\n  “Too small”')
    expect(mail!.text).toContain(`&comment=${drawn.id}`)
  })

  it('says where it is when it has no words, and quotes nothing', async () => {
    await draw()
    await draw(null)
    await deliver()
    const [mail] = toBob()
    expect(mail!.subject).toBe('alice left 2 comments on “Landing”')
    expect(mail!.text).toContain('alice drew on “Hero”\n')
    expect(mail!.text).toContain('alice drew on the canvas\n')
    expect(mail!.text).not.toMatch(/“\s*”/)
  })

  it('tells a person its words name later at once, and once', async () => {
    const drawn = await draw()
    say(drawn, '@bob look', ['bob'])
    await vi.advanceTimersByTimeAsync(0)
    expect(mails().map((m) => [m.to, m.subject])).toEqual([['bob@example.com', 'alice mentioned you on “Landing”']])
    say(drawn, '@bob look again', ['bob'], ['bob'])
    await deliver()
    expect(toBob()).toHaveLength(1)
    expect(mails().find((m) => m.to === 'carol@example.com')?.text).toContain('“@bob look again”')
  })

  it('is in no email once it is deleted, and leaves the others in', async () => {
    const drawn = await draw()
    await comment('Too small')
    actions.deleteDrawing(drawn)
    await deliver()
    expect(toBob().map((m) => m.subject)).toEqual(['alice commented on “Landing”'])
    mocks.sendMail.mockClear()
    actions.deleteDrawing(await draw())
    expect(notify.pendingBatches()).toBe(0)
    await deliver()
    expect(mocks.sendMail).not.toHaveBeenCalled()
  })

  it('is in its email again once its deletion is undone, one time', async () => {
    const drawn = await draw()
    say(drawn, 'Too small')
    actions.deleteDrawing(drawn)
    await vi.advanceTimersByTimeAsync(notify.COALESCE_MS / 2)
    expect(actions.restoreComment(drawn.id)).toBe(drawn)
    expect(actions.restoreComment(drawn.id)).toBeUndefined()
    await deliver()
    await deliver()
    expect(toBob()).toHaveLength(1)
    expect(toBob()[0]!.text).toContain('“Too small”')
    /* told already: undone again, it is in no other */
    actions.deleteDrawing(drawn)
    actions.restoreComment(drawn.id)
    await deliver()
    expect(toBob()).toHaveLength(1)
  })

  it('cannot come back once its author had five minutes', async () => {
    const drawn = await draw()
    actions.deleteDrawing(drawn)
    await vi.advanceTimersByTimeAsync(actions.UNDO_MS)
    expect(actions.restoreComment(drawn.id)).toBeUndefined()
    expect(actions.wasDeleted(drawn.id)).toBe(true)
  })

  it('keeps the role its words name when the server starts again', async () => {
    /* the database works in real time */
    vi.useRealTimers()
    const { db } = await import('../server/db/index.ts')
    const schema = await import('../server/db/schema.ts')
    const { migrate } = await import('drizzle-orm/pglite/migrator')
    await migrate(db as unknown as Parameters<typeof migrate>[0], { migrationsFolder: 'server/db/migrations' })
    await db
      .insert(schema.canvases)
      .values({ id: CANVAS.id, name: CANVAS.name, pages: PAGES, createdAt: 1, updatedAt: 1 })
    mocks.saveComment.mockImplementation(real.persist!.saveComment)
    mocks.saveCommentNow.mockImplementation(real.persist!.saveCommentNow)
    const drawn = await draw(null)
    say(drawn, '@ux tighten')
    await vi.waitFor(() => expect(mocks.wake).toHaveBeenCalledTimes(1))
    /* one connection: what was asked before this is in */
    await vi.waitFor(async () => expect((await db.select().from(schema.comments))[0]?.targetAgent).toBe('UX Lead'))
    const { comments, ...rest } = await real.persist!.hydrate()
    actions.hydrateLogs({ ...rest, comments })
    const back = actions.findComment(drawn.id)!
    expect(back).not.toBe(drawn)
    expect(back).toMatchObject({ text: '@ux tighten', forAgent: true, targetAgent: 'UX Lead', ink: drawn.ink })
    expect(mocks.wake).toHaveBeenCalledTimes(1)
  })
})

describe('words that are not finished', () => {
  const REST = 2 * 60_000
  const mails = () => mocks.sendMail.mock.calls.map(([m]) => m)
  const to = (who: string) => mails().filter((m) => m.to === `${who}@example.com`)
  const activity = () => actions.getActivity(CANVAS.id).map((line) => line.message)
  const settled = () => vi.advanceTimersByTimeAsync(0)
  /** What the webhooks and the emails hear, in order. */
  let heard: string[] = []
  let quiet = () => {}
  /** The lines of the activity from before the test: it is one log for the file. */
  let lines = 0

  beforeEach(() => {
    heard = []
    lines = activity().length
    quiet = events.onCanvasEvent((_id, event) => {
      if ('comment' in event) heard.push(event.type)
    })
  })
  afterEach(() => quiet())

  const written = () => activity().length - lines
  async function click(text: string, who = 'alice') {
    const input = { pageId: 'p1', x: 1, y: 2, text, unfinished: { picked: [] } }
    return (await actions.addCanvasComment(CANVAS.id, input, who, who))!
  }
  async function stroke() {
    const bbox = { x: 1, y: 1, width: 5, height: 5 }
    const ink = { strokes: [{ kind: 'pen' as const, points: [{ x: 1, y: 1 }] }], bbox }
    const input = { pageId: 'p1', ink, targets: [], refs: [], unfinished: { picked: [] } }
    return (await actions.addDrawnComment(CANVAS.id, input, 'alice', 'alice'))!
  }
  /** Nothing left the server for a comment, however long the emails are held. */
  async function nothingLeft() {
    await deliver()
    expect([mails(), heard, written(), mocks.tasks.spent, mocks.wake.mock.calls]).toEqual([[], [], 0, 0, []])
  }

  it('tells nobody a name typed then erased, and leaves once, two minutes after the last change', async () => {
    const said: ElementComment[] = []
    actions.wire(
      (_id, message) => {
        if (message.type === 'comment') said.push({ ...message.comment })
      },
      () => {},
    )
    const root = await click('@bob')
    await vi.advanceTimersByTimeAsync(REST - 1)
    actions.writeWords(root, 'Too small')
    await vi.advanceTimersByTimeAsync(REST - 1)
    /* the people of the canvas saw it all along */
    expect(said.map((c) => c.text)).toEqual(['@bob', 'Too small'])
    expect([heard, mails(), written()]).toEqual([[], [], 0])
    await vi.advanceTimersByTimeAsync(1)
    expect(heard).toEqual(['comment.created'])
    expect(written()).toBe(1)
    expect(activity()[0]).toBe('commented on the canvas: “Too small”')
    await deliver()
    await deliver()
    expect(to('bob').map((m) => m.subject)).toEqual(['alice commented on “Landing”'])
    expect(to('bob')[0]!.text).toContain('“Too small”')
  })

  it('does not say that it moved before anybody was told of it', async () => {
    const { id } = await click('Too small')
    const move = (x: number) => actions.moveComment(id, { pageId: 'p1', x, y: 50 }, 'alice')
    await move(40)
    expect([heard, written()]).toEqual([[], 0])
    await finishWords(id)
    expect([written(), activity()[0]]).toEqual([1, 'commented on the canvas: “Too small”'])
    await move(60)
    expect([written(), activity()[0]]).toEqual([2, 'moved a comment onto the canvas'])
  })

  it('tells each person once, and only somebody new when the words change twice more', async () => {
    const named = (who: string) => to(who).filter((m) => m.subject.includes('mentioned you'))
    const root = await click('@bob')
    actions.writeWords(root, '@bob look at the title')
    await finishWords(root.id)
    expect(named('bob')).toHaveLength(1)
    expect(named('bob')[0]!.text).toContain('“@bob look at the title”')
    actions.writeWords(root, '@bob look at the title, please')
    await finishWords(root.id)
    actions.writeWords(root, '@bob and @carol look')
    await settled()
    expect(to('carol')).toHaveLength(0)
    /* before the mail that was held for her leaves: she hears of it once */
    await finishWords(root.id)
    await deliver()
    await deliver()
    expect([to('bob').length, to('carol').length, named('carol').length]).toEqual([1, 1, 1])
    expect(heard).toEqual(['comment.created', 'comment.mentioned'])
    expect(written()).toBe(1)
  })

  it('asks a role once, for one task, when it is named alone after a stroke', async () => {
    const drawn = await stroke()
    actions.writeWords(drawn, '@u')
    actions.writeWords(drawn, '@ux')
    await settled()
    expect(drawn.forAgent).toBeUndefined()
    expect(mocks.tasks.spent).toBe(0)
    /* the browser twice, and the clock */
    await Promise.all([finishWords(drawn.id), finishWords(drawn.id)])
    await vi.advanceTimersByTimeAsync(REST)
    expect(drawn).toMatchObject({ text: '@ux', forAgent: true, targetAgent: 'UX Lead' })
    actions.writeWords(drawn, '@ux tighter')
    await finishWords(drawn.id)
    expect(mocks.tasks.spent).toBe(1)
    expect(mocks.wake).toHaveBeenCalledTimes(1)
    expect(heard).toEqual(['comment.created'])
  })

  it('counts, for an agent, from the moment its role was asked', async () => {
    const root = await click('@ux tighter')
    const later = await click('Fine', 'bob')
    expect(actions.agentMoment(root)).toBe(root.at)
    await vi.advanceTimersByTimeAsync(1000)
    await finishWords(root.id)
    expect(actions.agentMoment(root)).toBeGreaterThan(later.at)
    expect((await click('Next')).at).toBeGreaterThan(actions.agentMoment(root))
    expect(actions.getComments(CANVAS.id).map((c) => c.text)).toEqual(['Next', 'Fine', '@ux tighter'])
  })

  it('does not tell the names of older words when the look-up answers late', async () => {
    const root = await click('@bob and @ux')
    let answer = () => {}
    mocks.lookup.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    const first = finishWords(root.id)
    await settled()
    actions.writeWords(root, '@carol')
    answer()
    await first
    expect([heard, mails(), mocks.tasks.spent]).toEqual([[], [], 0])
    await finishWords(root.id)
    expect(mails().map((m) => m.to)).toEqual(['carol@example.com'])
    expect(root.forAgent).toBeUndefined()
  })

  it('leaves before an answer that comes before the two minutes, with its role asked', async () => {
    const root = await click('@bob ask @ux')
    await finishBeforeAnswer(root)
    actions.replyToComment(root.id, 'Agreed', 'carol', 'carol')
    await vi.advanceTimersByTimeAsync(REST)
    expect(heard).toEqual(['comment.created', 'comment.replied'])
    expect(to('bob')[0]!.subject).toBe('alice mentioned you on “Landing”')
    expect(root).toMatchObject({ forAgent: true, targetAgent: 'UX Lead' })
    expect(mocks.tasks.spent).toBe(1)
    await deliver()
    const digest = to('bob')[1]!.text
    expect(digest).toContain('“Agreed”')
    expect(digest).not.toContain('ask @ux')
  })

  it('leaves before an answer whoever posts it, and before Solve, which asks no role', async () => {
    const answered = await click('@bob first')
    actions.replyToComment(answered.id, 'Done', 'Diazo', undefined, 'agent')
    const solved = await click('@bob second @ux')
    actions.resolveComment(solved.id, 'carol')
    await vi.advanceTimersByTimeAsync(REST)
    expect(heard.filter((type) => type !== 'comment.mentioned')).toEqual([
      'comment.created',
      'comment.replied',
      'comment.created',
      'comment.resolved',
    ])
    expect(to('bob').filter((m) => m.subject.includes('mentioned you'))).toHaveLength(2)
    expect(mocks.tasks.spent).toBe(0)
    expect(solved.forAgent).toBeUndefined()
  })

  it('ends its wait when an agent takes it, and leaves the request as it is', async () => {
    const root = await click('@ux tighter')
    await finishWords(root.id)
    actions.writeWords(root, 'tighter @bob')
    expect(actions.isUnfinished(root.id)).toBe(true)
    actions.takeAgentCommentsFor(CANVAS.id, 'UX Lead')
    expect(actions.isUnfinished(root.id)).toBe(false)
    await vi.advanceTimersByTimeAsync(REST)
    expect(root).toMatchObject({ forAgent: true, claimedBy: 'UX Lead' })
    expect(to('bob')).toHaveLength(1)
    expect([heard, mocks.tasks.spent]).toEqual([['comment.created', 'comment.mentioned'], 1])
  })

  it('tells nobody when it is deleted, or when its page or its canvas is gone', async () => {
    actions.deleteDrawing(await click('@bob look @ux'))
    /* deleted while its names are read: the task goes back */
    const root = await click('@bob look @ux')
    const telling = finishWords(root.id)
    actions.deleteDrawing(root)
    await telling
    await click('@bob look @ux')
    vi.spyOn(store, 'getCanvas').mockReturnValue({ ...CANVAS, pages: [{ id: 'p2', name: 'Page 2' }] })
    await vi.advanceTimersByTimeAsync(REST)
    vi.spyOn(store, 'getCanvas').mockReturnValue(undefined)
    heard = heard.filter((type) => type !== 'comment.deleted')
    await nothingLeft()
  })

  it('asks nobody when its author cannot edit any more, and still tells the people', async () => {
    const root = await click('@bob ask @ux', 'dave')
    vi.spyOn(store, 'getCanvas').mockReturnValue({ ...CANVAS, pages: PAGES, linkAccess: 'comment' })
    await vi.advanceTimersByTimeAsync(REST)
    expect(to('bob')).toHaveLength(1)
    expect(root.forAgent).toBeUndefined()
    expect(mocks.tasks.spent).toBe(0)
  })

  it('is saved with nobody asked when no task is left, and asks once there is one', async () => {
    mocks.tasks.left = 0
    const root = await click('@ux tighter')
    expect(await finishWords(root.id)).toEqual({ used: 0, limit: 0 })
    expect(root.forAgent).toBeUndefined()
    expect(heard).toEqual(['comment.created'])
    mocks.tasks.left = 1
    expect(await finishWords(root.id)).toBeUndefined()
    expect(root.forAgent).toBe(true)
    expect([heard, mocks.tasks.spent]).toEqual([['comment.created'], 1])
  })

  it('does not wait when a comment comes whole, by a click, from an agent or as an answer', async () => {
    const canvas = store.getCanvas(CANVAS.id)!
    const { mentions, agent } = await readNames(canvas, 'alice', '@bob ask @ux')
    const at = { pageId: 'p1', x: 1, y: 2 }
    const whole = (await actions.addCanvasComment(
      CANVAS.id,
      { ...at, text: '@bob ask @ux', mentions, asks: agent },
      'alice',
      'alice',
    ))!
    expect(heard).toEqual(['comment.created'])
    expect(whole.forAgent).toBe(true)
    await actions.addCanvasComment(CANVAS.id, { ...at, text: 'Checked' }, 'Diazo')
    actions.replyToComment(whole.id, 'Yes', 'carol', 'carol')
    expect(heard).toEqual(['comment.created', 'comment.created', 'comment.replied'])
    await settled()
    expect(to('bob')).toHaveLength(1)
    expect([written(), mocks.tasks.spent]).toEqual([3, 1])
    await vi.advanceTimersByTimeAsync(REST)
    expect(heard).toHaveLength(3)
  })
})

describe('while the database writes', () => {
  const input = { pageId: 'p1', x: 1, y: 2, unfinished: { picked: [] } }
  const leave = async (text: string) =>
    (await actions.addCanvasComment(CANVAS.id, { ...input, text }, 'alice', 'alice'))!

  it('somebody else’s comment is told first, so this one takes a later moment', async () => {
    let other: ElementComment | undefined
    mocks.saveCommentNow.mockImplementationOnce(async () => {
      expect(actions.getComments(CANVAS.id).some((c) => c.text === 'Slow')).toBe(false)
      other = await leave('Quick')
    })
    const slow = await leave('Slow')
    expect(slow.at).toBeGreaterThan(other!.at)
    expect(mocks.saveComment).toHaveBeenLastCalledWith(slow)
    expect(actions.getComments(CANVAS.id).map((c) => c.text)).toEqual(['Slow', 'Quick'])
  })

  it('its page is deleted: nobody hears of it, and its row goes', async () => {
    mocks.saveCommentNow.mockImplementationOnce(async () => {
      vi.spyOn(store, 'getCanvas').mockReturnValue({ ...CANVAS, pages: [{ id: 'p2', name: 'Page 2' }] })
    })
    const id = 'page-left-1'
    const made = await actions.addCanvasComment(CANVAS.id, { ...input, text: 'Late', id }, 'alice', 'alice')
    expect(made).toBeUndefined()
    expect(actions.findComment(id)).toBeUndefined()
    expect(mocks.forgetComment).toHaveBeenCalledWith(id)
  })

  it('somebody answers: the words stay, the comment too, and the row is as it was', async () => {
    const answer = async (to: ElementComment) => void actions.replyToComment(to.id, 'Agreed', 'bob', 'bob')
    const root = await leave('First')
    mocks.saveCommentNow.mockImplementationOnce(() => answer(root))
    expect(await saveWords(root, 'Second', undefined, 'alice')).toBe('answered')
    expect(actions.findComment(root.id)?.text).toBe('First')
    expect(mocks.saveCommentNow).toHaveBeenLastCalledWith(root)
    const other = await leave('Third')
    mocks.deleteCommentNow.mockImplementationOnce(() => answer(other))
    expect(await remove(other, 'alice')).toBe('answered')
    expect(actions.findComment(other.id)).toBe(other)
    expect(mocks.saveCommentNow).toHaveBeenLastCalledWith(other)
  })
})

describe('in the database', () => {
  const settle = () => vi.waitFor(() => real.persist!.flush(() => undefined))

  async function ready() {
    vi.useRealTimers()
    const { db } = await import('../server/db/index.ts')
    const schema = await import('../server/db/schema.ts')
    const { migrate } = await import('drizzle-orm/pglite/migrator')
    await migrate(db as unknown as Parameters<typeof migrate>[0], { migrationsFolder: 'server/db/migrations' })
    await db
      .insert(schema.canvases)
      .values({ id: CANVAS.id, name: CANVAS.name, pages: PAGES, createdAt: 1, updatedAt: 1 })
      .onConflictDoNothing()
    mocks.saveComment.mockImplementation(real.persist!.saveComment)
    return { db, schema }
  }
  async function restart() {
    await settle()
    const data = await real.persist!.hydrate()
    actions.hydrateLogs(data)
  }

  it('keeps who was told and what waits, so that a restart forgets nobody and tells nobody twice', async () => {
    await ready()
    const heard: string[] = []
    const quiet = events.onCanvasEvent((_id, event) => void ('comment' in event && heard.push(event.type)))
    const input = { pageId: 'p1', x: 1, y: 2, unfinished: { picked: [] } }
    const { id: waiting } = (await actions.addCanvasComment(
      CANVAS.id,
      { ...input, text: '@ux and @bob' },
      'alice',
      'alice',
    ))!
    const { id: told } = (await actions.addCanvasComment(CANVAS.id, { ...input, text: '@bob' }, 'alice', 'alice'))!
    await finishWords(told)
    actions.writeWords(actions.findComment(told)!, 'nobody')
    await finishWords(told)
    await vi.waitFor(() => expect(sentTo()).toEqual(['bob@example.com']))
    await restart()
    expect(actions.findComment(waiting)).toMatchObject({ text: '@ux and @bob' })
    expect(actions.isUnfinished(waiting)).toBe(true)
    expect(mocks.tasks.spent).toBe(0)

    await finishWords(waiting)
    actions.writeWords(actions.findComment(told)!, '@bob again')
    await finishWords(told)
    await vi.waitFor(() => expect(sentTo()).toEqual(['bob@example.com', 'bob@example.com']))
    await restart()
    await Promise.all([finishWords(waiting), finishWords(told)])
    expect(actions.findComment(waiting)).toMatchObject({ forAgent: true, targetAgent: 'UX Lead' })
    expect(mocks.tasks.spent).toBe(1)
    expect(sentTo()).toHaveLength(2)
    expect(heard).toEqual(['comment.created', 'comment.created'])
    quiet()
  }, 30_000)

  it('writes over nobody’s comment, in memory or not, with two requests at once', async () => {
    const { db, schema } = await ready()
    const theirs = { id: 'theirs-01', canvasId: 'other', snippet: '', fromName: 'Bob', fromUserId: 'bob', at: 1 }
    /* solved: an open one is always in memory */
    await db.insert(schema.comments).values({ ...theirs, text: 'Mine', resolvedAt: 2 })
    expect(actions.findComment(theirs.id)).toBeUndefined()
    const make = vi.fn(async () => ({ made: true }))
    const as = (userId: string, canvasId: string = CANVAS.id) =>
      once(theirs.id, { canvasId, userId, drawn: false }, make)
    expect(await Promise.all([as('alice'), as('alice'), as('bob'), as('alice', 'other')])).toEqual(
      Array(4).fill({ refused: 'taken' }),
    )
    expect(make).not.toHaveBeenCalled()
    expect(await as('bob', 'other')).toMatchObject({ again: { text: 'Mine' } })
    /* the row landed and the answer of the database did not: nobody was told, so it is made again */
    await db.update(schema.comments).set({ resolvedAt: null })
    expect(await as('bob', 'other')).toEqual({ made: true })

    /* and the write itself is a second lock */
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const comment = { id: theirs.id, snippet: '', from: 'x', text: 'Taken over', at: 2 }
    await real.persist!.saveCommentNow({ ...comment, canvasId: 'other', fromUserId: 'alice' })
    await real.persist!.saveCommentNow({ ...comment, canvasId: CANVAS.id, fromUserId: 'bob' })
    await real.persist!.saveCommentNow({ ...comment, canvasId: 'other' })
    expect(error).toHaveBeenCalledTimes(3)
    error.mockRestore()
    const text = async () => (await real.persist!.readComment(theirs.id))?.text
    expect(await text()).toBe('Mine')
    await real.persist!.saveCommentNow({ ...comment, canvasId: 'other', fromUserId: 'bob' })
    expect(await text()).toBe('Taken over')
  }, 30_000)
})

describe('a deletion undone in the database', () => {
  it('leaves the comment there, however fast', async () => {
    vi.useRealTimers()
    const { db } = await import('../server/db/index.ts')
    const { migrate } = await import('drizzle-orm/pglite/migrator')
    await migrate(db as unknown as Parameters<typeof migrate>[0], { migrationsFolder: 'server/db/migrations' })
    const written = { id: 'undone-01', canvasId: CANVAS.id, snippet: '', from: 'alice', fromUserId: 'alice', at: 3 }
    real.persist!.saveComment({ ...written, text: 'Back' })
    real.persist!.deleteComment({ ...written, text: 'Back' })
    real.persist!.saveComment({ ...written, text: 'Back' })
    await real.persist!.flush(() => undefined)
    await vi.waitFor(async () => expect((await real.persist!.readComment(written.id))?.text).toBe('Back'))
  }, 30_000)
})

describe('recipientsFor', () => {
  it('is empty when nobody but the author is attached to the canvas', async () => {
    mocks.workspaceMembers.mockReturnValue([])
    const lonely: Canvas = { ...CANVAS, memberIds: [], workspaceId: undefined }
    const root = await comment('Note to self', 'alice')
    expect(notify.recipientsFor(lonely, root, 'user')).toEqual([])
  })
})
