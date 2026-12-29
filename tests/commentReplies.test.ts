import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { main } from '../cli/src/main.ts'
import { fakeIo, sandbox } from '../cli/test/helpers.ts'
import { Client, startServer, until, type Server } from './harness.ts'
import { editFrame, RUN_ENV, RunBoard } from './runRig.ts'
import { solvesComments, StubModel, type StubReply } from './stubModel.ts'
import type { ElementComment, Frame } from '../shared/types.ts'

/* Replies are persisted and broadcast like any comment; the unit tests only
   care about how a thread is shaped, so both sides are stubbed. */
vi.mock('../server/db/persist.ts', () => ({
  saveFrame: () => {},
  saveFrameNow: async () => {},
  saveCanvas: () => {},
  saveTask: () => {},
  saveFeedback: () => {},
  saveComment: () => {},
  saveCommentNow: async () => {},
  saveActivity: () => {},
  saveDecision: () => {},
  saveProposal: () => {},
}))

const actions = await import('../server/actions.ts')
const { store } = await import('../server/store.ts')
const { DEFAULT_ROLE_ID, roleName } = await import('../shared/agents.ts')

const AGENT = roleName(DEFAULT_ROLE_ID)
const CANVAS = 'canvas-1'
const FRAME: Frame = {
  id: 'f1',
  canvasId: CANVAS,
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

beforeEach(() => {
  actions.wire(
    () => {},
    () => {},
  )
  actions.hydrateLogs({
    tasks: new Map(),
    feedback: new Map(),
    comments: new Map([[CANVAS, []]]),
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
})

async function root() {
  return (await actions.addElementComment(
    FRAME.id,
    { selector: 'h1', snippet: '<h1>Hi</h1>', text: 'Too small' },
    'alice',
  ))!
}

/** An answer that waits for an agent by itself, as before DIA-144. */
function waitsByItself(parent: ElementComment): ElementComment {
  const reply = actions.replyToComment(parent.id, `@${DEFAULT_ROLE_ID} bigger`, 'alice', 'alice')!
  return Object.assign(reply, { forAgent: true, targetAgent: AGENT })
}

describe('replying to a comment', () => {
  it('threads the reply under the root and inherits its element', async () => {
    const parent = await root()
    const reply = actions.replyToComment(parent.id, 'Agreed', 'bob')!
    expect(reply.parentId).toBe(parent.id)
    expect(reply.elementId).toBe(parent.elementId)
    expect(reply.snippet).toBe(parent.snippet)
    expect(actions.commentThread(reply).map((c) => c.text)).toEqual(['Too small', 'Agreed'])
  })

  it('gives every message a distinct timestamp so order survives a reload', async () => {
    const parent = await root()
    const first = actions.replyToComment(parent.id, 'one', 'bob')!
    const second = actions.replyToComment(parent.id, 'two', 'carol')!
    expect(first.at).toBeGreaterThan(parent.at)
    expect(second.at).toBeGreaterThan(first.at)
  })

  it('re-roots a reply to a reply, keeping threads one level deep', async () => {
    const parent = await root()
    const first = actions.replyToComment(parent.id, 'Agreed', 'bob')!
    const second = actions.replyToComment(first.id, 'Same', 'carol')!
    expect(second.parentId).toBe(parent.id)
    expect(actions.commentThread(parent).map((c) => c.from)).toEqual(['alice', 'bob', 'carol'])
  })

  it('reports whether a thread can take a reply before anything is metered', async () => {
    const parent = await root()
    const reply = actions.replyToComment(parent.id, 'Agreed', 'bob')!
    expect(actions.openThread(reply.id)?.root.id).toBe(parent.id)
    actions.resolveComment(parent.id, 'alice')
    expect(actions.openThread(reply.id)).toBeUndefined()
    expect(actions.openThread('missing')).toBeUndefined()
  })

  it('refuses replies on a resolved thread or with empty text', async () => {
    const parent = await root()
    expect(actions.replyToComment(parent.id, '   ', 'bob')).toBeUndefined()
    actions.resolveComment(parent.id, 'alice')
    expect(actions.replyToComment(parent.id, 'Late', 'bob')).toBeUndefined()
    expect(actions.replyToComment('missing', 'Hello', 'bob')).toBeUndefined()
  })

  it('resolving the root closes every open reply so none stays queued for an agent', async () => {
    const parent = await root()
    const reply = waitsByItself(parent)
    actions.resolveComment(parent.id, 'alice')
    expect(actions.findComment(reply.id)?.resolvedAt).toBeDefined()
    expect(actions.takeAgentCommentsFor(CANVAS, AGENT, 'alice')).toEqual([])
  })

  it('resolving a reply leaves the thread open', async () => {
    const parent = await root()
    const reply = actions.replyToComment(parent.id, 'Bigger', 'alice', 'alice')!
    actions.resolveComment(reply.id, AGENT)
    expect(actions.findComment(parent.id)?.resolvedAt).toBeUndefined()
  })
})

/* A name in an answer, on the REAL server: Diazo works on a stub model, the outside agents
   call over MCP, and `diazo wait` is the command itself. Each step by itself, and the races,
   are in tests/nameAsks.test.ts. */
describe('a name in an answer, over the real server', () => {
  let server: Server
  let stub: StubModel
  let maya: Client
  let noe: Client
  let secret: string
  let board: RunBoard
  let hero: Frame

  beforeAll(async () => {
    stub = await StubModel.start()
    server = await startServer(RUN_ENV)
    maya = await new Client(server).signUp('reply-maya@test.dev', 'Maya')
    noe = await new Client(server).signUp('reply-noe@test.dev', 'Noé')
    await stub.connect(noe)
    secret = ((await (await maya.post('/api/agent-keys', { name: 'Agents' })).json()) as { secret: string }).secret
  }, 70_000)
  afterAll(async () => {
    server?.stop()
    await stub?.stop()
  })
  beforeEach(async () => {
    board = await RunBoard.open(maya, 'Names')
    await maya.patch(`/api/canvases/${board.canvasId}`, { linkAccess: 'edit' })
    hero = await board.addFrame('Hero')
    stub.turns.length = 0
  })

  /** One call of an outside agent, on Maya's key: whether it failed, and every text it got. */
  async function call(agent: string, name: string, args: Record<string, unknown> = {}) {
    const res = await maya.req('/mcp', {
      method: 'POST',
      headers: { Accept: 'application/json, text/event-stream', Authorization: `Bearer ${secret}` },
      body: JSON.stringify({
        ...{ jsonrpc: '2.0', id: 1, method: 'tools/call' },
        params: { name, arguments: { canvas_id: board.canvasId, agent_name: agent, ...args } },
      }),
    })
    const body = await res.text()
    const sent = body.startsWith('{') ? body : body.slice(body.indexOf('{'), body.lastIndexOf('}') + 1)
    const { result } = JSON.parse(sent) as { result: { isError?: boolean; content: { text?: string }[] } }
    return { isError: !!result.isError, said: result.content.map((part) => part.text ?? '').join('\n') }
  }
  const comes = (...agents: string[]) =>
    Promise.all(agents.map((agent) => call(agent, 'set_status', { status: 'Looking' })))
  const onHero = async (text: string, by = maya) =>
    (await (
      await by.post(`/api/frames/${hero.id}/comments`, { selector: 'h1', x: 5, y: 5, text })
    ).json()) as ElementComment
  const answer = async (to: ElementComment, text: string, by: Client) => {
    const res = await by.post(`/api/comments/${to.id}/replies`, { text })
    expect(res.status).toBe(200)
    return (await res.json()) as ElementComment
  }
  const thread = async (to: ElementComment) => {
    const { said } = await call('Reader', 'get_comments')
    const all = JSON.parse(said.slice(0, said.lastIndexOf(']') + 1)) as ElementComment[]
    return all
      .filter((c) => c.id === to.id || c.parentId === to.id)
      .sort((a, b) => a.at - b.at)
      .map((c) => `${c.from}: ${c.text}`)
  }
  const takes = async (agent: string, review_id: string) =>
    expect((await call(agent, 'get_review', { review_id, claim: true })).isError).toBe(false)
  /** `diazo wait`, that looks once. */
  async function waits(box: ReturnType<typeof sandbox>, ...flags: string[]) {
    const { io, out } = fakeIo()
    const environment = box.environment({ DOOP_URL: server.base, DOOP_AGENT_KEY: secret })
    const code = await main(['wait', '--canvas', board.canvasId, '--timeout', '1', '--interval', '1', ...flags], {
      environment,
      io,
    })
    return { code, said: out.join('\n') }
  }

  it('gives the comment to Diazo, for whoever answers, up to the comment solved', async () => {
    const root = await onHero('Too small')
    stub.says((turn) =>
      turn.since.length
        ? { text: 'All done.' }
        : {
            calls: [
              editFrame(hero.id, '<h1>', '<h1 id="big">'),
              ...(solvesComments(turn, { said: 'Hero is bigger now.' }).calls ?? []),
            ],
          },
    )
    const said = await answer(root, '@diazo make it bigger', noe)
    expect(said).toMatchObject({ parentId: root.id, targetAgent: 'Diazo' })
    const solved = await until(async () => {
      const now = await board.commentNow(root.id)
      return now?.resolvedAt && now
    }, 'the comment to be solved')
    expect(solved.resolvedBy).toBe('Diazo')
    expect(await thread(root)).toEqual(['Maya: Too small', 'Noé: @diazo make it bigger', 'Diazo: Hero is bigger now.'])
    /* it knew the whole thread */
    expect(stub.turns[0]!.kickoff).toContain('Too small')
    expect(stub.turns[0]!.kickoff).toContain('make it bigger')
    expect((await board.runs()).filter((run) => run.kind !== 'external')).toMatchObject([{ owner: { name: 'Noé' } }])
  })

  it('gives it to an outside agent, which hears it once, by its next call and by `diazo wait`', async () => {
    await comes('Claude Code')
    const root = await onHero('Too small')
    const box = sandbox()
    try {
      await answer(root, '@claude code make it bigger', noe)
      const now = await board.commentNow(root.id)
      expect(now).toMatchObject({ forAgent: true, targetAgent: 'Claude Code' })
      const heard = await waits(box, '--agent', 'claude code')
      expect(heard.said).toContain(`review ${now!.reviewId} from Noé for Claude Code`)
      expect((await waits(box, '--agent', 'Codex')).said).toBe('')
      const [first, again] = [await call('Claude Code', 'get_canvas'), await call('Claude Code', 'get_canvas')]
      expect(first.said).toContain('ASKED OF YOU: “Noé” asks you to do 1 comment on “Hero”')
      expect(again.said).not.toContain('ASKED OF YOU')
      await takes('Claude Code', now!.reviewId!)
      expect((await waits(box, '--agent', 'Claude Code')).said).toBe('')
    } finally {
      box.cleanup()
    }
    expect((await call('Claude Code', 'resolve_comment', { comment_id: root.id })).isError).toBe(false)
    expect(await board.commentNow(root.id)).toMatchObject({ resolvedBy: 'Claude Code' })
    expect(stub.turns).toHaveLength(0)
  })

  it('is a word from an agent that names another one', async () => {
    await comes('Claude Code', 'Codex')
    const root = await onHero('Too small')
    const said = await call('Codex', 'reply_to_comment', { comment_id: root.id, text: '@Claude Code has it' })
    expect(said.isError).toBe(false)
    expect(await board.commentNow(root.id)).not.toHaveProperty('forAgent')
    expect((await call('Claude Code', 'get_canvas')).said).not.toContain('ASKED OF YOU')
  })

  it('takes a comment from Diazo in the middle of its run, which leaves it alone and keeps what it drew', async () => {
    await comes('Claude Code')
    const root = await onHero('Too small')
    let goOn: (reply: StubReply) => void = () => {}
    stub.says((turn) =>
      turn.since.length
        ? new Promise<StubReply>((done) => (goOn = done))
        : { calls: [editFrame(hero.id, '<h1>', '<h1 id="big">')] },
    )
    await answer(root, '@diazo make it bigger', noe)
    await until(() => stub.turns.length === 2, 'Diazo to have drawn')
    await answer(root, '@Claude Code take it from here', noe)
    /* it still tries to answer and to solve, then ends with words */
    stub.says((turn) =>
      turn.since.length > 3
        ? { text: 'Hero is bigger now.' }
        : { calls: [{ name: 'resolve_comment', args: { comment_id: root.id } }] },
    )
    goOn({ calls: [{ name: 'reply_to_comment', args: { comment_id: root.id, text: 'On it.' } }] })
    await until(
      async () => (await board.runs()).every((run) => run.kind === 'external' || !!run.endedAt),
      'the run to end',
    )
    expect(await thread(root)).toEqual([
      'Maya: Too small',
      'Noé: @diazo make it bigger',
      'Noé: @Claude Code take it from here',
    ])
    const now = await board.commentNow(root.id)
    expect(now).toMatchObject({ forAgent: true, targetAgent: 'Claude Code' })
    for (const key of ['resolvedAt', 'failedAt', 'claimedBy']) expect(now).not.toHaveProperty(key)
    expect((await board.frame(hero.id))?.html).toContain('id="big"')
    expect((await call('Claude Code', 'get_canvas')).said).toContain('ASKED OF YOU')
  })

  it('takes a comment from an outside agent, which hears it at its next call and cannot solve it any more', async () => {
    await comes('Claude Code', 'Codex')
    const root = await onHero('Too small')
    await answer(root, '@Claude Code yours', noe)
    await takes('Claude Code', (await board.commentNow(root.id))!.reviewId!)
    await answer(root, '@Codex yours rather', maya)
    const refused = await call('Claude Code', 'resolve_comment', { comment_id: root.id })
    expect(refused.isError).toBe(true)
    expect(refused.said).toContain('NOT YOURS ANY MORE: “Maya” gave comment')
    expect((await call('Claude Code', 'get_canvas')).said).not.toContain('NOT YOURS')
    expect(await board.commentNow(root.id)).toMatchObject({ targetAgent: 'Codex' })
    expect((await board.commentNow(root.id))!.resolvedAt).toBeUndefined()
  })
})
