import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as actions from '../server/actions.ts'
import * as allowance from '../server/allowance.ts'
import { createComponentFromHtml } from '../server/componentActions.ts'
import * as commentWords from '../server/commentWords.ts'
import { onCanvasEvent, type CanvasEvent } from '../server/events.ts'
import { takeIdea } from '../server/ideaChoice.ts'
import { MAX_IDEA_CHARS } from '../server/ideas.ts'
import { canvasImageHtml } from '../shared/canvasImage.ts'
import { imageRegionTarget } from '../shared/reviewInk.ts'
import { buildMcpServer } from '../server/mcp.ts'
import * as runs from '../server/runs.ts'
import { store } from '../server/store.ts'
import { agentsWords, isSolvedByAgent, MAX_DONE } from '../shared/solved.ts'
import type { MarkTarget } from '../shared/reviewInk.ts'
import type { Canvas, ElementComment, Frame } from '../shared/types.ts'

/* One file, two levels of isolation. The contract/guard/meter tests spy the
 * action seams so they can force branches; the real-state tests below let the
 * action layer run and mock only persistence, so they can read the stored
 * comment/activity/decision logs back. */
vi.mock('../server/db/persist.ts', () => ({
  saveFrame: () => {},
  saveFrameNow: async () => {},
  saveCanvas: () => {},
  saveTask: () => {},
  saveFeedback: () => {},
  saveComment: () => {},
  saveCommentNow: async () => {},
  saveAsk: async () => [],
  saveReview: () => {},
  forgetAsk: () => {},
  commentStored: async () => {},
  saveActivity: () => {},
  saveDecision: () => {},
  saveProposal: () => {},
  saveComponent: () => {},
  saveFrameVersion: () => {},
  frameIdIsTaken: async () => false,
}))
vi.mock('../server/resident.ts', () => ({ onFeedback: () => {} }))
vi.mock('../server/distill.ts', () => ({ onDecision: () => {} }))

const OWNER_ID = 'owner-1'

const CANVAS: Canvas = {
  id: 'c1',
  name: 'Comments',
  ownerId: OWNER_ID,
  createdAt: 0,
  updatedAt: 0,
  frames: [],
}

const FRAME: Frame = {
  id: 'f1',
  canvasId: CANVAS.id,
  name: 'Hero',
  html: '<h1>Hi</h1>',
  x: 0,
  y: 0,
  width: 640,
  height: 480,
  createdAt: 0,
  updatedAt: 0,
  updatedBy: 'alice',
}

function comment(overrides: Partial<ElementComment> & { id: string }): ElementComment {
  return {
    canvasId: CANVAS.id,
    frameId: FRAME.id,
    elementId: 'hero01',
    snippet: '<h1>Hi</h1>',
    from: 'alice',
    text: 'note',
    at: 1,
    ...overrides,
  }
}

interface CallResult {
  content: Array<{ type: string; text?: string }>
  isError?: boolean
}

async function connect(ownerId: string | undefined = OWNER_ID) {
  const server = buildMcpServer('Test Owner', ownerId)
  const client = new Client({ name: 'doop-comment-write-test', version: '1.0.0' })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  return {
    client,
    close: async () => {
      await client.close()
      await server.close()
    },
  }
}

async function call(
  client: Client,
  name: string,
  args: Record<string, unknown>,
): Promise<{ parsed: unknown; raw: string; isError?: boolean }> {
  const result = (await client.callTool({ name, arguments: args })) as unknown as CallResult
  const raw = result.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text ?? '')
    .join('\n')
  let parsed: unknown = raw
  try {
    parsed = JSON.parse(raw)
  } catch {
    /* error strings and multi-block results are not JSON — keep the raw text */
  }
  return { parsed, raw, isError: result.isError }
}

function stubCanvas(canvas: Canvas) {
  vi.spyOn(store, 'getCanvas').mockImplementation((id: string) => (id === canvas.id ? canvas : undefined))
}

function gate(overrides: Record<string, unknown> = {}): Awaited<ReturnType<typeof allowance.consumeResidentTask>> {
  return {
    ok: true,
    used: 1,
    limit: 5,
    connected: false,
    byoModel: false,
    onOwnAccount: false,
    ...overrides,
  }
}

async function seedRoot(text: string) {
  const root = await actions.addElementComment(FRAME.id, { selector: 'h1', snippet: '<h1>Hi</h1>', text }, 'alice')
  if (!root) throw new Error('failed to seed a root comment')
  return root
}

beforeEach(() => {
  vi.restoreAllMocks()
  stubCanvas(CANVAS)
  /* writes always announce presence — keep it off the presence map */
  vi.spyOn(actions, 'heartbeatAgent').mockImplementation(() => {})
})

describe('element-comment write MCP tools', () => {
  it('registers reply_to_comment and resolve_comment as mutating tools', async () => {
    const { client, close } = await connect()
    try {
      const { tools } = await client.listTools()
      const reply = tools.find((t) => t.name === 'reply_to_comment')
      const resolve = tools.find((t) => t.name === 'resolve_comment')
      expect(reply).toBeDefined()
      expect(resolve).toBeDefined()
      expect(reply!.annotations?.readOnlyHint).not.toBe(true)
      expect(resolve!.annotations?.readOnlyHint).not.toBe(true)

      const replySchema = reply!.inputSchema as { required?: string[] }
      expect(new Set(replySchema.required)).toEqual(new Set(['canvas_id', 'comment_id', 'text', 'agent_name']))
      const resolveSchema = resolve!.inputSchema as { required?: string[] }
      expect(new Set(resolveSchema.required)).toEqual(new Set(['canvas_id', 'comment_id', 'agent_name']))
    } finally {
      await close()
    }
  })

  it('replies in a thread, attributes it to the agent, and announces presence', async () => {
    const root = comment({ id: 'm1' })
    const reply = comment({ id: 'm2', parentId: 'm1', from: 'Claude', text: 'Done' })
    vi.spyOn(actions, 'findComment').mockReturnValue(root)
    vi.spyOn(actions, 'openThread').mockReturnValue({ root, frame: FRAME })
    const replySpy = vi.spyOn(actions, 'replyToComment').mockReturnValue(reply)
    const heartbeat = vi.spyOn(actions, 'heartbeatAgent').mockImplementation(() => {})
    const { client, close } = await connect()
    try {
      const { parsed, isError } = await call(client, 'reply_to_comment', {
        canvas_id: CANVAS.id,
        comment_id: 'm1',
        text: '  Done  ',
        agent_name: 'Claude',
      })
      expect(isError).toBeFalsy()
      expect(parsed).toEqual(reply)
      /* the 4th arg is who pays, the 5th the actor kind: an agent reply must not log as a human;
         the 6th is the people the text @mentions (none here) */
      expect(replySpy).toHaveBeenCalledWith(
        'm1',
        'Done',
        'Claude',
        OWNER_ID,
        'agent',
        { ids: [], agents: [] },
        undefined,
      )
      expect(heartbeat).toHaveBeenCalledTimes(1)
    } finally {
      await close()
    }
  })

  it('bills a reply on a shared canvas to the collaborator who sent it, not the canvas owner', async () => {
    stubCanvas({ ...CANVAS, ownerId: 'someone-else', memberIds: ['mate-1'] })
    const root = comment({ id: 'm1' })
    vi.spyOn(actions, 'findComment').mockReturnValue(root)
    vi.spyOn(actions, 'openThread').mockReturnValue({ root, frame: FRAME })
    const replySpy = vi
      .spyOn(actions, 'replyToComment')
      .mockReturnValue(comment({ id: 'm2', parentId: 'm1', from: 'Claude', text: '@Doop tighten this' }))
    vi.spyOn(allowance, 'consumeResidentTask').mockResolvedValue(gate())
    const { client, close } = await connect('mate-1')
    try {
      const { isError } = await call(client, 'reply_to_comment', {
        canvas_id: CANVAS.id,
        comment_id: 'm1',
        text: '@Doop tighten this',
        agent_name: 'Claude',
      })
      expect(isError).toBeFalsy()
      expect(replySpy).toHaveBeenCalledWith(
        'm1',
        '@Doop tighten this',
        'Claude',
        'mate-1',
        'agent',
        expect.objectContaining({ ids: [] }),
        'Diazo',
      )
    } finally {
      await close()
    }
  })

  it('rejects empty text and resolved threads', async () => {
    vi.spyOn(actions, 'findComment').mockReturnValue(comment({ id: 'm1' }))
    const openThread = vi.spyOn(actions, 'openThread').mockReturnValue(undefined)
    const replySpy = vi.spyOn(actions, 'replyToComment')
    const { client, close } = await connect()
    try {
      const blank = await call(client, 'reply_to_comment', {
        canvas_id: CANVAS.id,
        comment_id: 'm1',
        text: '   ',
        agent_name: 'Claude',
      })
      expect(blank.isError).toBe(true)
      expect(blank.raw).toContain('thread resolved or empty text')

      const closed = await call(client, 'reply_to_comment', {
        canvas_id: CANVAS.id,
        comment_id: 'm1',
        text: 'hi',
        agent_name: 'Claude',
      })
      expect(closed.isError).toBe(true)
      expect(closed.raw).toContain('thread resolved or empty text')
      expect(openThread).toHaveBeenCalled()
      expect(replySpy).not.toHaveBeenCalled()
    } finally {
      await close()
    }
  })

  it('does not spend the resident meter on a plain reply', async () => {
    const root = comment({ id: 'm1' })
    vi.spyOn(actions, 'findComment').mockReturnValue(root)
    vi.spyOn(actions, 'openThread').mockReturnValue({ root, frame: FRAME })
    vi.spyOn(actions, 'replyToComment').mockReturnValue(comment({ id: 'm2', parentId: 'm1' }))
    const consume = vi.spyOn(allowance, 'consumeResidentTask')
    const { client, close } = await connect()
    try {
      const { isError } = await call(client, 'reply_to_comment', {
        canvas_id: CANVAS.id,
        comment_id: 'm1',
        text: 'nice work',
        agent_name: 'Claude',
      })
      expect(isError).toBeFalsy()
      expect(consume).not.toHaveBeenCalled()
    } finally {
      await close()
    }
  })

  it('meters an @mention of a resident role and refunds when the thread closes mid-write', async () => {
    const root = comment({ id: 'm1' })
    vi.spyOn(actions, 'findComment').mockReturnValue(root)
    vi.spyOn(actions, 'openThread').mockReturnValue({ root, frame: FRAME })
    const consume = vi.spyOn(allowance, 'consumeResidentTask').mockResolvedValue(gate())
    const refund = vi.spyOn(allowance, 'giveBackResidentTask').mockResolvedValue(undefined)
    const replySpy = vi.spyOn(actions, 'replyToComment').mockReturnValue(comment({ id: 'm2', parentId: 'm1' }))
    const { client, close } = await connect()
    try {
      const ok = await call(client, 'reply_to_comment', {
        canvas_id: CANVAS.id,
        comment_id: 'm1',
        text: '@Doop please tighten the hero',
        agent_name: 'Claude',
      })
      expect(ok.isError).toBeFalsy()
      expect(consume).toHaveBeenCalledTimes(1)
      expect(consume).toHaveBeenCalledWith(OWNER_ID)
      expect(refund).not.toHaveBeenCalled()

      consume.mockClear()
      refund.mockClear()
      replySpy.mockReturnValue(undefined)
      const failed = await call(client, 'reply_to_comment', {
        canvas_id: CANVAS.id,
        comment_id: 'm1',
        text: '@Doop again',
        agent_name: 'Claude',
      })
      expect(failed.isError).toBe(true)
      expect(refund).toHaveBeenCalledTimes(1)
      expect(refund).toHaveBeenCalledWith(OWNER_ID)
    } finally {
      await close()
    }
  })

  it('refuses a metered reply once the resident allowance is spent', async () => {
    const root = comment({ id: 'm1' })
    vi.spyOn(actions, 'findComment').mockReturnValue(root)
    vi.spyOn(actions, 'openThread').mockReturnValue({ root, frame: FRAME })
    const replySpy = vi.spyOn(actions, 'replyToComment')
    vi.spyOn(allowance, 'consumeResidentTask').mockResolvedValue(gate({ ok: false, used: 5, limit: 5 }))
    const { client, close } = await connect()
    try {
      const { raw, isError } = await call(client, 'reply_to_comment', {
        canvas_id: CANVAS.id,
        comment_id: 'm1',
        text: '@Doop help',
        agent_name: 'Claude',
      })
      expect(isError).toBe(true)
      expect(raw).toContain('resident task limit reached')
      expect(replySpy).not.toHaveBeenCalled()
    } finally {
      await close()
    }
  })

  it('rejects unknown/foreign comments and inaccessible canvases on reply', async () => {
    const find = vi.spyOn(actions, 'findComment').mockReturnValue(undefined)
    const replySpy = vi.spyOn(actions, 'replyToComment')
    const { client, close } = await connect()
    try {
      const unknown = await call(client, 'reply_to_comment', {
        canvas_id: CANVAS.id,
        comment_id: 'nope',
        text: 'hi',
        agent_name: 'Claude',
      })
      expect(unknown.isError).toBe(true)
      expect(unknown.raw).toContain('no comment with id nope')

      find.mockReturnValue(comment({ id: 'm9', canvasId: 'c2' }))
      const foreign = await call(client, 'reply_to_comment', {
        canvas_id: CANVAS.id,
        comment_id: 'm9',
        text: 'hi',
        agent_name: 'Claude',
      })
      expect(foreign.isError).toBe(true)
      expect(foreign.raw).toContain('no comment with id m9')

      stubCanvas({ ...CANVAS, ownerId: 'someone-else' })
      const denied = await call(client, 'reply_to_comment', {
        canvas_id: CANVAS.id,
        comment_id: 'm1',
        text: 'hi',
        agent_name: 'Claude',
      })
      expect(denied.isError).toBe(true)
      expect(denied.raw).toContain('no canvas')
      expect(replySpy).not.toHaveBeenCalled()
    } finally {
      await close()
    }
  })

  it('resolves a thread and reports the already-resolved state', async () => {
    const root = comment({ id: 'm1' })
    const find = vi.spyOn(actions, 'findComment').mockReturnValue(root)
    const resolvedAt = Date.UTC(2026, 0, 1)
    const resolveSpy = vi
      .spyOn(actions, 'resolveComment')
      .mockReturnValue({ ...root, resolvedBy: 'Claude', resolvedAt })
    const { client, close } = await connect()
    try {
      const { parsed, isError } = await call(client, 'resolve_comment', {
        canvas_id: CANVAS.id,
        comment_id: 'm1',
        agent_name: 'Claude',
      })
      expect(isError).toBeFalsy()
      expect(parsed).toMatchObject({ ok: true, id: 'm1', alreadyResolved: false, resolvedBy: 'Claude' })
      /* the third argument credits a status move the resolve makes: the agent's owner, through the agent */
      expect(resolveSpy).toHaveBeenCalledWith('m1', 'Claude', {
        user: { id: 'owner-1', name: 'Test Owner' },
        agent: expect.objectContaining({ kind: 'agent', name: 'Claude' }),
      })

      find.mockReturnValue({ ...root, resolvedAt, resolvedBy: 'alice' })
      const again = await call(client, 'resolve_comment', {
        canvas_id: CANVAS.id,
        comment_id: 'm1',
        agent_name: 'Claude',
      })
      expect(again.parsed).toMatchObject({ ok: true, alreadyResolved: true })
    } finally {
      await close()
    }
  })

  it('allows link-edit access and rejects unknown comments on resolve', async () => {
    stubCanvas({ ...CANVAS, ownerId: 'someone-else', memberIds: [], linkAccess: 'edit' })
    const root = comment({ id: 'm1' })
    const find = vi.spyOn(actions, 'findComment').mockReturnValue(root)
    vi.spyOn(actions, 'resolveComment').mockReturnValue({ ...root, resolvedBy: 'Claude', resolvedAt: 1 })
    const { client, close } = await connect()
    try {
      const allowed = await call(client, 'resolve_comment', {
        canvas_id: CANVAS.id,
        comment_id: 'm1',
        agent_name: 'Claude',
      })
      expect(allowed.isError).toBeFalsy()

      find.mockReturnValue(undefined)
      const unknown = await call(client, 'resolve_comment', {
        canvas_id: CANVAS.id,
        comment_id: 'nope',
        agent_name: 'Claude',
      })
      expect(unknown.isError).toBe(true)
      expect(unknown.raw).toContain('no comment with id nope')
    } finally {
      await close()
    }
  })

  it('delivers pending human feedback alongside the reply', async () => {
    const root = comment({ id: 'm1' })
    vi.spyOn(actions, 'findComment').mockReturnValue(root)
    vi.spyOn(actions, 'openThread').mockReturnValue({ root, frame: FRAME })
    vi.spyOn(actions, 'replyToComment').mockReturnValue(comment({ id: 'm2', parentId: 'm1' }))
    vi.spyOn(actions, 'takeFeedbackFor').mockReturnValue([
      {
        id: 'fb1',
        taskId: 't1',
        canvasId: CANVAS.id,
        agentName: 'Claude',
        from: 'alice',
        text: 'make the accent warmer',
        at: 1,
      },
    ])
    vi.spyOn(actions, 'getTasks').mockReturnValue([])
    const { client, close } = await connect()
    try {
      const { raw } = await call(client, 'reply_to_comment', {
        canvas_id: CANVAS.id,
        comment_id: 'm1',
        text: 'done',
        agent_name: 'Claude',
      })
      expect(raw).toContain('HUMAN FEEDBACK')
      expect(raw).toContain('make the accent warmer')
    } finally {
      await close()
    }
  })
})

describe('MCP comment write tools over real action state', () => {
  beforeEach(() => {
    actions.wire(
      () => {},
      () => {},
    )
    actions.hydrateLogs({
      tasks: new Map(),
      feedback: new Map(),
      comments: new Map([[CANVAS.id, []]]),
      activity: new Map([[CANVAS.id, []]]),
      decisions: new Map([[CANVAS.id, []]]),
      proposals: new Map(),
    })
    vi.spyOn(store, 'getFrame').mockImplementation((id: string) => (id === FRAME.id ? FRAME : undefined))
    /* a comment stamps its element's id into the frame: apply it to the fixture */
    vi.spyOn(store, 'updateFrame').mockImplementation((id, patch) => {
      const f = store.getFrame(id)
      return f ? Object.assign(f, patch) : undefined
    })
  })

  it('stores an agent reply and logs it as an agent action', async () => {
    const root = await seedRoot('Too small')
    const { client, close } = await connect()
    try {
      const { parsed, isError } = await call(client, 'reply_to_comment', {
        canvas_id: CANVAS.id,
        comment_id: root.id,
        text: 'Done — bumped to 48px',
        agent_name: 'Claude',
      })
      expect(isError).toBeFalsy()
      expect(parsed).toMatchObject({ from: 'Claude', parentId: root.id, text: 'Done — bumped to 48px' })

      const comments = actions.getComments(CANVAS.id)
      expect(comments).toHaveLength(2)
      expect(comments[0]).toMatchObject({ from: 'Claude', parentId: root.id })

      const newest = actions.getActivity(CANVAS.id)[0]!
      expect(newest).toMatchObject({ actorName: 'Claude', actorKind: 'agent' })
      expect(newest.message).toContain('replied to a comment')
    } finally {
      await close()
    }
  })

  it('captures exactly one decision when a thread is resolved twice', async () => {
    const root = await seedRoot('@Doop make it 48px')
    expect(root.forAgent).toBe(true)
    const { client, close } = await connect()
    try {
      const first = await call(client, 'resolve_comment', {
        canvas_id: CANVAS.id,
        comment_id: root.id,
        agent_name: 'Claude',
      })
      expect(first.isError).toBeFalsy()
      expect(first.parsed).toMatchObject({ ok: true, id: root.id, alreadyResolved: false, resolvedBy: 'Claude' })

      const decisions = actions.getDecisions(CANVAS.id)
      expect(decisions).toHaveLength(1)
      expect(decisions[0]).toMatchObject({
        text: '@Doop make it 48px',
        source: 'comment',
        from: 'alice',
        agentName: 'Claude',
      })
      const resolvedAt = actions.findComment(root.id)?.resolvedAt
      expect(resolvedAt).toBeDefined()

      const second = await call(client, 'resolve_comment', {
        canvas_id: CANVAS.id,
        comment_id: root.id,
        agent_name: 'Claude',
      })
      expect(second.parsed).toMatchObject({ ok: true, alreadyResolved: true })
      expect(actions.getDecisions(CANVAS.id)).toHaveLength(1)
      expect(actions.findComment(root.id)?.resolvedAt).toBe(resolvedAt)
    } finally {
      await close()
    }
  })

  it('records no decision for a plain human thread that a person solves', async () => {
    const root = await seedRoot('Nit: align the icon')
    actions.resolveComment(root.id, 'alice', { user: { id: OWNER_ID, name: 'alice' } })
    expect(actions.findComment(root.id)!.resolvedAt).toEqual(expect.any(Number))
    expect(actions.getDecisions(CANVAS.id)).toEqual([])
  })

  it('records the same decision for a plain note that an agent solves at once, as after a claim', async () => {
    const [claimed, atOnce] = [await seedRoot('Align the icon'), await seedRoot('Align the icon')]
    actions.takeInHand(CANVAS.id, [claimed], { name: 'Claude', account: OWNER_ID }, 'Test Owner')
    const { client, close } = await connect()
    const solve = (id: string) =>
      call(client, 'resolve_comment', { canvas_id: CANVAS.id, comment_id: id, agent_name: 'Claude' })
    const kept = () => actions.getDecisions(CANVAS.id).map(({ id: _id, at: _at, ...decision }) => decision)
    const askedBy = (id: string) =>
      actions.getReviews(CANVAS.id).find((r) => r.id === actions.findComment(id)!.reviewId)?.authorUserId
    try {
      await solve(claimed.id)
      const [afterClaim] = kept()
      await solve(atOnce.id)
      await solve(atOnce.id)
      expect(kept()).toEqual([afterClaim, afterClaim])
      expect(afterClaim).toMatchObject({ text: 'Align the icon', from: 'alice', agentName: 'Claude' })
      expect([askedBy(claimed.id), askedBy(atOnce.id)]).toEqual([OWNER_ID, OWNER_ID])
    } finally {
      await close()
    }
  })

  describe('a question that the agent asks about a comment', () => {
    const WORDS = 'Only this title, or all four?'
    beforeEach(() => {
      runs._resetRuns()
      runs.runDeps.saveRun = async () => {}
      runs.runDeps.saveEvent = async () => {}
    })

    async function tool(name: string, args: Record<string, unknown>, agent_name = 'Claude') {
      const { client, close } = await connect()
      try {
        return await call(client, name, { canvas_id: CANVAS.id, agent_name, ...args })
      } finally {
        await close()
      }
    }
    const asks = (id: string, choices: string[]) => tool('reply_to_comment', { comment_id: id, text: WORDS, choices })
    const take = (ids: string[], agent_name = 'Claude') =>
      tool('get_review', { claim: true, comment_ids: ids, include_images: false }, agent_name)
    const root = (id: string) => actions.findComment(id)!
    const thread = (id: string) => actions.commentThread(root(id))
    const runOf = (id: string) => runs.runOfAsk(root(id).reviewId!)!
    /** Comments that the agent took, as one ask. */
    async function taken(...texts: string[]) {
      const made: ElementComment[] = []
      for (const text of texts) made.push(await seedRoot(text))
      await take(made.map((c) => c.id))
      for (const c of made) expect(root(c.id).claimedBy).toBe('Claude')
      return made.map((c) => c.id) as [string, ...string[]]
    }

    it.each([
      ['no answer to press', []],
      ['two answers', ['Only this', 'Both']],
      ['four answers, one of 40 letters', ['One', 'Two', 'Three', 'a'.repeat(40)]],
    ])('is posted with %s, and nobody is on the comment', async (_what, choices) => {
      const [id] = await taken('Make the title softer')
      expect((await asks(id, choices)).isError).toBeFalsy()
      expect(thread(id).at(-1)).toMatchObject({ from: 'Claude', text: WORDS, question: { kind: 'words', choices } })
      expect(root(id)).toMatchObject({ targetAgent: 'Claude', questionId: thread(id).at(-1)!.id })
      expect([root(id).claimedBy, root(id).forAgent, root(id).failedAt]).toEqual([undefined, undefined, undefined])
      expect(runOf(id).state).toBe('needs_input')
    })

    it.each([
      ['one answer', ['Both'], '2 to 4'],
      ['five answers', ['1', '2', '3', '4', '5'], '2 to 4'],
      ['41 letters', ['Both', 'a'.repeat(41)], '40 characters'],
      ['an empty one', ['Both', ' '], 'empty'],
      ['the same one twice', ['Both', 'both'], 'same'],
      ['two lines', ['Both', 'One\nTwo'], 'one line'],
      ['a name to call', ['Both', '@Diazo'], '@'],
      ['a tag', ['Both', '<b>'], '<'],
    ])('is refused with %s, says why, and nothing changes', async (_what, choices, why) => {
      const [id] = await taken('Make the title softer')
      const { raw, isError } = await asks(id, choices)
      expect(isError).toBe(true)
      expect(raw).toContain(why)
      expect(raw).toContain('Nothing was posted')
      expect(thread(id)).toHaveLength(1)
      expect(root(id).claimedBy).toBe('Claude')
    })

    it('leaves a comment that no agent takes or solves, the one that asked included', async () => {
      const [id] = await taken('Make the title softer')
      await asks(id, ['Only this', 'Both'])
      for (const name of ['Claude', 'Codex']) {
        await take([id], name)
        expect(root(id).claimedBy).toBeUndefined()
        for (const more of [{}, { not_done: 'No.' }])
          expect((await tool('resolve_comment', { comment_id: id, ...more }, name)).isError).toBe(true)
      }
      expect((await asks(id, [])).raw).toContain('A question waits already')
      expect(root(id).resolvedAt).toBeUndefined()
      expect(thread(id)).toHaveLength(2)
    })

    it('lets the agent go on, and says "needs you" once only questions are left, for as long as it takes', async () => {
      const [first, second] = (await taken('Make the title softer', 'Less air')) as [string, string]
      await asks(first, ['Only this', 'Both'])
      expect(runOf(first).state).toBe('running')
      expect(root(second).claimedBy).toBe('Claude')
      await tool('reply_to_comment', { comment_id: second, text: 'The air is 12px.' })
      await tool('resolve_comment', { comment_id: second })
      expect(runOf(first).state).toBe('needs_input')
      expect(runOf(first).asked!.comments.find((c) => c.id === first)).toMatchObject({ is: 'next', asks: true })

      /* more than the ten minutes of a silent claim: nothing is given up, nothing goes back */
      actions.releaseIdleClaims(Date.now() + 11 * 60_000)
      expect(runOf(first).state).toBe('needs_input')
      expect(root(first).questionId).toBeDefined()
      const [other] = await taken('Rounder corners')
      expect(root(other).claimedBy).toBe('Claude')
    })

    it('counts past a question in the middle: done, asked about, being done', async () => {
      const [first, second, third] = (await taken('A softer title', 'Less air', 'Rounder')) as [string, string, string]
      await tool('resolve_comment', { comment_id: first })
      await asks(second, [])
      const stands = new Map(runOf(second).asked!.comments.map((c) => [c.id, [c.is, c.asks ?? false]]))
      expect([first, second, third].map((id) => stands.get(id))).toEqual([
        ['done', false],
        ['next', true],
        ['on', false],
      ])
      expect(runOf(second).state).toBe('running')
    })

    it('gives the answer back to the agent that asked, with what one could choose', async () => {
      const [id] = await taken('Make the title softer')
      await asks(id, ['Only this', 'Both'])
      const question = thread(id).at(-1)!
      const by = { id: OWNER_ID, name: 'alice' }
      const answered = await commentWords.answer({
        canvas: CANVAS,
        to: root(id),
        text: 'Both',
        by,
        question: question.id,
      })
      expect(answered.reply).toMatchObject({ text: 'Both', from: 'alice' })
      expect(root(id)).toMatchObject({ forAgent: true, targetAgent: 'Claude' })
      expect(question.question!.ended).toEqual({ answer: answered.reply!.id })
      const read = await tool('get_review', { review_id: root(id).reviewId, include_images: false })
      for (const words of [WORDS, 'Only this', 'Both']) expect(read.raw).toContain(words)
      await take([id])
      expect(root(id).claimedBy).toBe('Claude')
      expect(runOf(id).state).toBe('running')
    })

    it('goes to the emails and the webhooks as one reply, and so does its answer, never twice', async () => {
      const [id] = await taken('Make the title softer')
      const sent: CanvasEvent[] = []
      const stop = onCanvasEvent((_canvas, event) => sent.push(event))
      try {
        await asks(id, ['Only this', 'Both'])
        const question = thread(id).at(-1)!
        expect(sent.map((e) => e.type)).toEqual(['comment.replied'])
        const press = () =>
          commentWords.answer({
            canvas: CANVAS,
            to: root(id),
            text: 'Both',
            by: { id: OWNER_ID, name: 'alice' },
            question: question.id,
          })
        await press()
        await press()
        expect(sent.map((e) => e.type)).toEqual(['comment.replied', 'comment.replied'])
      } finally {
        stop()
      }
    })
  })

  it('records nothing for one answer that asked nobody, solved alone', async () => {
    const root = await seedRoot('Align the icon')
    const answer = actions.replyToComment(root.id, 'Which one?', 'alice')!
    const { client, close } = await connect()
    try {
      const args = { canvas_id: CANVAS.id, comment_id: answer.id, agent_name: 'Claude', done: 'Aligned it.' }
      expect((await call(client, 'resolve_comment', args)).isError).toBeFalsy()
    } finally {
      await close()
    }
    expect(actions.getDecisions(CANVAS.id)).toEqual([])
    expect(actions.findComment(root.id)).not.toHaveProperty('claimedBy')
    expect(actions.commentThread(actions.findComment(root.id)!)).toHaveLength(2)
  })

  describe('what the agent says it did', () => {
    const SAID = 'Made the title bigger.'
    const solves = async (id: string, done?: string) => {
      const { client, close } = await connect()
      try {
        const args = { canvas_id: CANVAS.id, comment_id: id, agent_name: 'Claude' }
        return await call(client, 'resolve_comment', done === undefined ? args : { ...args, done })
      } finally {
        await close()
      }
    }
    const thread = (id: string) => actions.commentThread(actions.findComment(id)!).map((c) => `${c.from}: ${c.text}`)
    const words = (id: string) => agentsWords(actions.findComment(id)!, actions.getComments(CANVAS.id))

    it('is written as its answer, then the comment is solved: both told once, however often it is called', async () => {
      const root = await seedRoot('Too small')
      const events: string[] = []
      const stop = onCanvasEvent((_canvasId, event) => events.push(event.type))
      try {
        const { parsed, isError } = await solves(root.id, `  ${SAID} `)
        expect(isError).toBeFalsy()
        expect(parsed).toMatchObject({ ok: true, alreadyResolved: false, answerId: expect.any(String) })
        expect((await solves(root.id, SAID)).parsed).toMatchObject({ ok: true, alreadyResolved: true })
      } finally {
        stop()
      }
      expect(thread(root.id)).toEqual(['alice: Too small', `Claude: ${SAID}`])
      const [first, answer] = actions.commentThread(actions.findComment(root.id)!)
      expect(answer!.resolvedAt).toBe(first!.resolvedAt)
      expect(events.filter((type) => type === 'comment.replied')).toHaveLength(1)
      expect(events.filter((type) => type === 'comment.resolved')).toHaveLength(1)
    })

    it('takes a comment that no agent had, so the canvas knows who did it and for whom', async () => {
      const root = await seedRoot('Too small')
      await solves(root.id, SAID)
      const solved = actions.findComment(root.id)!
      expect(solved).toMatchObject({ claimedBy: 'Claude', targetAgent: 'Claude', resolvedBy: 'Claude' })
      expect(isSolvedByAgent(solved)).toBe(true)
      const ask = actions.getReviews(CANVAS.id).find((r) => r.id === solved.reviewId)
      expect(ask).toMatchObject({ authorUserId: OWNER_ID, status: 'done' })
    })

    it('takes it beside the one it has in hand', async () => {
      const [first, second] = [await seedRoot('One'), await seedRoot('Two')]
      actions.takeInHand(CANVAS.id, [first], { name: 'Claude', account: OWNER_ID }, 'Test Owner')
      await solves(second.id, SAID)
      const solved = actions.findComment(second.id)!
      expect(isSolvedByAgent(solved)).toBe(true)
      expect(solved.reviewId).not.toBe(actions.findComment(first.id)!.reviewId)
      expect(actions.findComment(first.id)!.resolvedAt).toBeUndefined()
    })

    it('stands for its last answer when it sends none, and says nothing when it said nothing', async () => {
      const [answered, silent] = [await seedRoot('Too small'), await seedRoot('Too dark')]
      const { client, close } = await connect()
      try {
        const args = { canvas_id: CANVAS.id, comment_id: answered.id, agent_name: 'Claude', text: 'Bumped to 48px' }
        await call(client, 'reply_to_comment', args)
      } finally {
        await close()
      }
      await solves(answered.id)
      await solves(silent.id)
      expect(words(answered.id)).toBe('Bumped to 48px')
      expect(words(silent.id)).toBeUndefined()
      expect(thread(silent.id)).toEqual(['alice: Too dark'])
    })

    it('is not said twice when it is what the agent has just answered', async () => {
      const root = await seedRoot('Too small')
      const { client, close } = await connect()
      try {
        const args = { canvas_id: CANVAS.id, comment_id: root.id, agent_name: 'Claude', text: SAID }
        await call(client, 'reply_to_comment', args)
      } finally {
        await close()
      }
      await solves(root.id, SAID)
      expect(thread(root.id)).toHaveLength(2)
    })

    it(`is cut at ${MAX_DONE} letters, and the comment is solved`, async () => {
      const root = await seedRoot('Too small')
      expect((await solves(root.id, '🙂a'.repeat(MAX_DONE))).isError).toBeFalsy()
      const said = words(root.id)!
      expect(Array.from(said)).toHaveLength(MAX_DONE)
      expect(said.endsWith('…')).toBe(true)
    })

    it.each([' ', '.'])('is nothing as %j, and the comment is solved', async (done) => {
      const root = await seedRoot('Too small')
      expect((await solves(root.id, done)).isError).toBeFalsy()
      expect(thread(root.id)).toHaveLength(1)
      expect(actions.findComment(root.id)!.resolvedAt).toEqual(expect.any(Number))
    })

    it('solves nothing when it cannot be written in the thread', async () => {
      const root = await seedRoot('Too small')
      vi.spyOn(store, 'getFrame').mockReturnValue(undefined)
      const { isError, raw } = await solves(root.id, SAID)
      expect(isError).toBe(true)
      expect(raw).toContain('nothing was changed')
      expect(actions.findComment(root.id)!.resolvedAt).toBeUndefined()
      expect(actions.findComment(root.id)!.claimedBy).toBeUndefined()
      expect(thread(root.id)).toHaveLength(1)
    })
  })

  describe('a comment that the agent did not do', () => {
    const REASON = 'The photo is not on this canvas.'
    const ends = async (id: string, not_done: string, agent_name = 'Claude', owner = OWNER_ID) => {
      const { client, close } = await connect(owner)
      try {
        return await call(client, 'resolve_comment', { canvas_id: CANVAS.id, comment_id: id, not_done, agent_name })
      } finally {
        await close()
      }
    }
    const thread = (id: string) => actions.commentThread(actions.findComment(id)!).map((c) => `${c.from}: ${c.text}`)
    async function taken() {
      const root = await seedRoot('Use the photo of the shop')
      expect(actions.takeComments([root], { name: 'Claude', account: OWNER_ID })).toHaveLength(1)
      return root
    }

    it('stays open, with the reason as an answer of the agent, said once', async () => {
      const root = await taken()
      const { parsed, isError } = await ends(root.id, `  ${REASON} `)
      expect(isError).toBeFalsy()
      expect(parsed).toMatchObject({ ok: true, id: root.id, notDone: true, answerId: expect.any(String) })
      expect(thread(root.id)).toEqual(['alice: Use the photo of the shop', `Claude: ${REASON}`])
      expect(actions.findComment(root.id)).toMatchObject({ claimedBy: 'Claude', failedAt: expect.any(Number) })
      expect(actions.findComment(root.id)!.resolvedAt).toBeUndefined()
      expect(actions.getDecisions(CANVAS.id)).toEqual([])

      expect((await ends(root.id, 'Again')).parsed).toMatchObject({ ok: true, alreadyNotDone: true })
      expect(thread(root.id)).toHaveLength(2)
    })

    it.each([
      ['nothing', '', 'not_done is the reason'],
      ['one space', ' ', 'not_done is the reason'],
      ['a dot', '.', 'not_done is the reason'],
      ['ten thousand letters', 'a'.repeat(10_000), '1000 at most'],
    ])('is refused with %s for a reason, and nothing changes', async (_what, reason, says) => {
      const root = await taken()
      const { raw, isError } = await ends(root.id, reason)
      expect(isError).toBe(true)
      expect(raw).toContain(says)
      expect(thread(root.id)).toHaveLength(1)
      expect(actions.findComment(root.id)!.failedAt).toBeUndefined()
    })

    it('is refused to an agent that does not have it, which reads who has', async () => {
      const root = await taken()
      expect((await ends(root.id, REASON, 'Codex')).raw).toBe('Error: “Claude” has this comment. Leave it.')
      stubCanvas({ ...CANVAS, linkAccess: 'edit' })
      expect((await ends(root.id, REASON, 'Claude', 'owner-2')).raw).toBe(
        'Error: An agent of your name, which works for another account, has this comment. Leave it.',
      )
      const free = await seedRoot('Nobody took this one')
      expect((await ends(free.id, REASON)).raw).toContain('Take it first')
      actions.resolveComment(root.id, 'alice')
      expect((await ends(root.id, REASON)).raw).toContain('solved already')
      expect([thread(root.id), thread(free.id)].map((t) => t.length)).toEqual([1, 1])
    })
  })
})

describe('two ideas for the thing of a comment', () => {
  const BIG = '<h1 style="font-size:64px">Tea</h1>'
  const SMALL = '<h1 style="font-size:24px">Tea</h1>'
  const WORDS = 'A is loud, B is quiet.'
  const PAGE =
    '<!doctype html><html><head></head><body><h1>Tea</h1><img src="/a.png" alt=""><p>Open all day</p></body></html>'
  const alice = { id: OWNER_ID, name: 'alice' }
  let canvas: Canvas
  let frame: Frame

  beforeEach(() => {
    vi.restoreAllMocks()
    runs._resetRuns()
    runs.runDeps.saveRun = async () => {}
    runs.runDeps.saveEvent = async () => {}
    canvas = store.createCanvas('Ideas', OWNER_ID)
    const person = actions.resolveActor({ name: 'alice', kind: 'user' })
    frame = actions.createFrame(canvas.id, { name: 'Home', html: PAGE }, person)!
  })

  const html = () => store.getFrame(frame.id)!.html
  const root = (id: string) => actions.findComment(id)!
  const thread = (id: string) => actions.commentThread(root(id))
  async function tool(name: string, args: Record<string, unknown>) {
    const { client, close } = await connect()
    try {
      return await call(client, name, { canvas_id: canvas.id, agent_name: 'Claude', ...args })
    } finally {
      await close()
    }
  }
  async function taken(anchor: { selector?: string; targets?: ElementComment['targets'] } = { selector: 'body > h1' }) {
    const made = await actions.addElementComment(frame.id, { ...anchor, text: 'Show me two ideas' }, 'alice', OWNER_ID)
    await tool('get_review', { claim: true, comment_ids: [made!.id], include_images: false })
    expect(root(made!.id).claimedBy).toBe('Claude')
    return made!.id
  }
  const gives = (id: string, ideas: string[], more = {}) =>
    tool('reply_to_comment', { comment_id: id, text: WORDS, ideas, ...more })

  it('are kept in the thread with the id of the thing, and neither the page nor anybody is on it', async () => {
    const id = await taken()
    const before = html()
    expect((await gives(id, [BIG, SMALL])).isError).toBeFalsy()
    expect(html()).toBe(before)
    const answer = thread(id).at(-1)!
    const { elementId } = root(id)
    expect(elementId).toBeTruthy()
    expect(answer).toMatchObject({ from: 'Claude', text: WORDS, question: { kind: 'ideas', place: elementId } })
    const { ideas } = answer.question as { ideas: { html: string }[] }
    expect(ideas.map((idea) => idea.html)).toEqual(
      [BIG, SMALL].map((one) => one.replace('>Tea', ` data-doop-id="${elementId}">Tea`)),
    )
    expect(root(id)).toMatchObject({ targetAgent: 'Claude', questionId: answer.id })
    expect(root(id).claimedBy).toBeUndefined()
    expect(runs.runOfAsk(root(id).reviewId!)!.state).toBe('needs_input')
    /* an agent that reads the thread has the code of both */
    const read = await tool('get_review', { comment_ids: [id], include_images: false })
    for (const size of ['64px', '24px']) expect(read.raw).toContain(size)
  })

  it.each([
    ['one', [BIG], 'no more and no fewer'],
    ['three', [BIG, SMALL, '<h1>Coffee</h1>'], 'no more and no fewer'],
    ['none', [], 'no more and no fewer'],
    ['two elements in one', [BIG, SMALL + SMALL], 'Idea B: it is one element'],
    ['words beside the element', [`Loud ${BIG}`, SMALL], 'Idea A: it is one element'],
    ['nothing but words', ['Loud', SMALL], 'Idea A: it is one element'],
    ['a style sheet', [BIG, '<div><style>h1{}</style></div>'], 'no <style>'],
    ['a script', ['<div><p><script>1</script></p></div>', SMALL], 'no <script>'],
    ['a link to a sheet', [BIG, '<div><link rel="stylesheet" href="/a.css"></div>'], 'no <link>'],
    ['a script in a template', [BIG, '<div><template><script>1</script></template></div>'], 'no <script>'],
    ['too many characters', [BIG, `<p>${'a'.repeat(MAX_IDEA_CHARS)}</p>`], `${MAX_IDEA_CHARS} at most`],
    ['the same twice', [BIG, BIG.replace('<h1', '<h1 data-doop-id="another"')], 'the same'],
  ])('are refused with %s: it says why, and nothing changes', async (_what, ideas, why) => {
    const id = await taken()
    const before = html()
    const { raw, isError } = await gives(id, ideas)
    expect([isError, thread(id).length, root(id).claimedBy, html()]).toEqual([true, 1, 'Claude', before])
    expect(raw).toContain(why)
    expect(raw).toContain('Nothing was posted')
  })

  it('are refused beside words to press', async () => {
    const id = await taken()
    expect((await gives(id, [BIG, SMALL], { choices: ['One', 'Two'] })).raw).toContain('not both')
    expect(thread(id)).toHaveLength(1)
  })

  const thing = (selector: string, facts?: object) =>
    ({
      ...{
        frameId: frame.id,
        kind: 'element',
        relation: 'points',
        selector,
        bbox: { x: 0, y: 0, width: 9, height: 9 },
      },
      ...(facts ? { facts } : {}),
    }) as MarkTarget
  const TOGETHER = { does: 'many', count: 2, together: true }
  it.each([
    ['several things', () => ({ targets: [thing('body > h1', TOGETHER), thing('body > p')] }), 'several things'],
    ['a whole frame', () => ({ selector: 'body' }), 'whole frame'],
  ])('are refused for %s, and the agent is told to say them in words', async (_what, anchor, why) => {
    const id = await taken(anchor() as Parameters<typeof taken>[0])
    const { raw, isError } = await gives(id, [BIG, SMALL])
    expect(isError).toBe(true)
    expect(raw).toContain(why)
    expect(raw).toContain('Say your ideas in words')
    expect(thread(id)).toHaveLength(1)
  })

  /** A drawing on an image pasted on the canvas: it is about the part that the ink covers. */
  async function drawnOn(image: Frame) {
    const points = [20, 80].map((x) => ({ x, y: 40 }))
    const bbox = { x: 20, y: 40, width: 60, height: 1 }
    const ink = { strokes: [{ kind: 'pen' as const, points }], bbox, frameId: image.id, frameVersion: image.updatedAt }
    const targets = [imageRegionTarget(image.id, ink.strokes, image)!]
    const made = await actions.addDrawnComment(canvas.id, { ink, targets, refs: [] }, 'alice', OWNER_ID)
    expect(made!.targets).toMatchObject([{ kind: 'image-region' }])
    return made
  }
  const clickedOn = (selector: string) => (image: Frame) =>
    actions.addElementComment(image.id, { selector, text: 'Show me two ideas' }, 'alice', OWNER_ID)
  it.each([
    ['clicked', clickedOn('body > img')],
    ['taken whole', clickedOn('body')],
    ['drawn on', drawnOn],
  ])('are refused for an image pasted on the canvas, %s', async (_how, comments) => {
    const person = actions.resolveActor({ name: 'alice', kind: 'user' })
    frame = actions.createFrame(canvas.id, { name: 'Shot', html: canvasImageHtml('/a.png', 'Shot') }, person)!
    const { id } = (await comments(frame))!
    await tool('get_review', { claim: true, comment_ids: [id], include_images: false })
    const before = html()
    const { raw, isError } = await gives(id, [BIG, SMALL])
    expect([isError, thread(id).length, root(id).claimedBy, html()]).toEqual([true, 1, 'Claude', before])
    expect(raw).toContain('This comment is on an image, and an idea is for one thing of a page. Nothing was posted.')
    expect(raw).toContain('Say your ideas in words')
  })

  it('are taken for an image in a page, which is one thing of it', async () => {
    const id = await taken({ selector: 'body > img' })
    const given = await gives(id, ['<img src="/b.png" alt="">', '<img src="/c.png" alt="">'])
    expect(given.isError, given.raw).toBeFalsy()
    expect(thread(id).at(-1)!.question).toMatchObject({ kind: 'ideas' })
  })

  it('are refused for a comment on the canvas, in words too', async () => {
    const pageId = store.getCanvas(canvas.id)!.pages![0]!.id
    const made = await actions.addCanvasComment(canvas.id, { pageId, x: 5, y: 5, text: 'Ideas?' }, 'alice', OWNER_ID)
    await tool('get_review', { claim: true, comment_ids: [made!.id], include_images: false })
    expect((await gives(made!.id, [BIG, SMALL])).raw).toMatch(/on the canvas.*Say your ideas in words/)
  })

  it('write a component another way without changing it: only the instance has what one takes', async () => {
    const person = actions.resolveActor({ name: 'alice', kind: 'user' })
    const cta = createComponentFromHtml(canvas.id, { name: 'Cta', html: '<button class="cta">Buy</button>' }, person)
    const two = '<doop-use component="Cta"></doop-use>'
    actions.updateFrame(frame.id, { html: PAGE.replace('<h1>Tea</h1>', two + two) }, person)
    const id = await taken({ selector: 'body > button:nth-of-type(1)' })
    const component = () => JSON.stringify(store.getCanvas(canvas.id)!.components!.find((c) => c.id === cta.id))
    const [was, page] = [component(), html()]
    const given = await gives(id, [
      '<div style="padding:8px"><doop-use component="Cta"></doop-use></div>',
      '<a href="/buy">Buy now</a>',
    ])
    expect(given.isError, given.raw).toBeFalsy()
    expect([component(), html()]).toEqual([was, page])
    const { question } = thread(id).at(-1)! as { question: { ideas: { look?: { html: string } }[] } }
    expect(question.ideas[0]!.look!.html).toContain('<button')
    expect(question.ideas[1]!.look).toBeUndefined()

    const taking = await takeIdea({ commentId: id, question: thread(id).at(-1)!.id, name: 'B', by: alice })
    expect(taking).toMatchObject({ solved: { id, resolvedBy: 'Claude' } })
    expect(component()).toBe(was)
    expect(html().match(/<button/g)).toHaveLength(1)
    expect(html()).toContain('Buy now</a>')
  })

  it('the guide and the tool say that a person asked for them first', async () => {
    const { client, close } = await connect()
    try {
      const { tools } = await client.listTools()
      const { ideas } = tools.find((t) => t.name === 'reply_to_comment')!.inputSchema.properties as {
        ideas: { description: string }
      }
      expect(ideas.description).toMatch(/Only when a person asked for ideas, or for a choice.*never on your own/)
      expect((await call(client, 'get_guide', { topic: 'diazo-instructions' })).raw).toMatch(/two ideas/i)
    } finally {
      await close()
    }
  })
})
