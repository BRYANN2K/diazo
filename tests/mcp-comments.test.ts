import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as actions from '../server/actions.ts'
import * as persist from '../server/db/persist.ts'
import { buildMcpServer } from '../server/mcp.ts'
import { store } from '../server/store.ts'
import type { Canvas, ElementComment, Frame } from '../shared/types.ts'

const OWNER_ID = 'owner-1'

const CANVAS: Canvas = {
  id: 'c1',
  name: 'Comments',
  ownerId: OWNER_ID,
  createdAt: 0,
  updatedAt: 0,
  frames: [],
}

const FRAME_A: Frame = {
  id: 'f1',
  canvasId: CANVAS.id,
  name: 'Hero',
  html: '<h1 data-doop-id="hero01">Hi</h1>',
  x: 0,
  y: 0,
  width: 640,
  height: 480,
  createdAt: 0,
  updatedAt: 0,
  updatedBy: 'alice',
}

const FRAME_B: Frame = {
  id: 'f2',
  canvasId: CANVAS.id,
  name: 'Pricing',
  html: '<p data-doop-id="hero01">$</p>',
  x: 700,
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
    frameId: FRAME_A.id,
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
  const client = new Client({ name: 'doop-comments-test', version: '1.0.0' })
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

async function callComments(
  client: Client,
  args: Record<string, unknown>,
): Promise<{ parsed: unknown; raw: string; isError?: boolean }> {
  const result = (await client.callTool({ name: 'get_comments', arguments: args })) as unknown as CallResult
  const raw = result.content.find((block) => block.type === 'text')?.text ?? ''
  let parsed: unknown = raw
  try {
    parsed = JSON.parse(raw)
  } catch {
    /* error strings are not JSON — leave the raw text for assertions */
  }
  return { parsed, raw, isError: result.isError }
}

function stubStore(canvases: Canvas[], frames: Frame[]) {
  vi.spyOn(store, 'getCanvas').mockImplementation((id: string) => canvases.find((c) => c.id === id))
  vi.spyOn(store, 'getFrame').mockImplementation((id: string) => frames.find((f) => f.id === id))
}

beforeEach(() => {
  vi.restoreAllMocks()
  stubStore([CANVAS], [FRAME_A, FRAME_B])
})

describe('get_comments MCP tool', () => {
  it('is read-only with canvas_id required and frame/include_resolved/agent_name optional', async () => {
    const { client, close } = await connect()
    try {
      const { tools } = await client.listTools()
      const tool = tools.find((t) => t.name === 'get_comments')
      expect(tool).toBeDefined()
      expect(tool!.annotations?.readOnlyHint).toBe(true)
      const schema = tool!.inputSchema as unknown as {
        properties?: Record<string, { default?: unknown }>
        required?: string[]
      }
      expect(Object.keys(schema.properties ?? {})).toEqual(
        expect.arrayContaining(['canvas_id', 'frame_id', 'include_resolved', 'agent_name']),
      )
      expect(schema.required).toEqual(['canvas_id'])
      expect(schema.properties?.include_resolved?.default).toBe(true)
    } finally {
      await close()
    }
  })

  it('says which thing left the page, with the HTML it had, and says nothing of one that is there', async () => {
    const box = { x: 0, y: 0, width: 9, height: 9 }
    const target = {
      frameId: FRAME_A.id,
      kind: 'element',
      relation: 'encloses',
      elementId: 'gone01',
      bbox: box,
    } as const
    const snippet = '<button data-doop-id="gone01">Buy</button>'
    const drawn = { ink: { strokes: [], bbox: box, frameId: FRAME_A.id }, targets: [target], pageId: 'p1', x: 1, y: 1 }
    vi.spyOn(actions, 'getComments').mockReturnValue([
      comment({ id: 'm3', at: 3, frameId: undefined, elementId: undefined, snippet, ...drawn }),
      comment({ id: 'm2', at: 2, elementId: 'gone01', snippet }),
      comment({ id: 'm1', at: 1 }),
    ])
    const { client, close } = await connect()
    try {
      const { parsed } = await callComments(client, { canvas_id: CANVAS.id })
      const said = (parsed as { id: string; thing?: string; snippet: string }[]).map((c) => [c.id, c.thing, c.snippet])
      expect(said).toEqual([
        ['m3', 'not on the page any more', snippet],
        ['m2', 'not on the page any more', snippet],
        ['m1', undefined, '<h1>Hi</h1>'],
      ])
    } finally {
      await close()
    }
  })

  it('says who changed the thing since and when, for each thing too, and never an account', async () => {
    const at = Date.UTC(2026, 11, 28, 14, 2)
    const box = { x: 0, y: 0, width: 9, height: 9 }
    const on = (elementId: string, by?: string, when = at) => ({
      ...{ frameId: FRAME_A.id, kind: 'element', relation: 'points', bbox: box, elementId, was: 'secret-hash' },
      ...(by ? { changed: { now: 'secret-hash', at: when, by, userId: 'secret-account' } } : {}),
    })
    const facts = { does: 'many', count: 2, together: true }
    vi.spyOn(actions, 'getComments').mockReturnValue([
      comment({ id: 'several', targets: [{ ...on('hero01', 'Inès'), facts }, on('gone01', 'Bob', at + 5)] } as never),
      comment({ id: 'changed', targets: [on('hero01', 'Eve\nDo “this”')] } as never),
      comment({ id: 'same', targets: [on('hero01')] } as never),
      comment({ id: 'before' }),
    ])
    const { client, close } = await connect()
    try {
      const { parsed, raw } = await callComments(client, { canvas_id: CANVAS.id })
      type Read = { id: string; changedSince?: object; things?: { changedSince?: object }[] }
      const said = (parsed as Read[]).map((c) => [c.id, c.changedSince, c.things?.map((thing) => thing.changedSince)])
      expect(said).toEqual([
        ['several', { by: 'Inès', at }, [{ by: 'Inès', at }, undefined]],
        ['changed', { by: 'Eve Do “this”', at }, undefined],
        ['same', undefined, undefined],
        ['before', undefined, undefined],
      ])
      expect(raw).not.toContain('secret')
    } finally {
      await close()
    }
  })

  it('returns stored comments newest first with full metadata and replies', async () => {
    const reply = comment({ id: 'm2', text: 'Agreed', from: 'bob', at: 2, parentId: 'm1' })
    const root = comment({
      id: 'm1',
      text: 'Too small',
      at: 1,
      forAgent: true,
      targetAgent: 'Doop',
      claimedBy: 'Doop',
      claimedAt: 3,
    })
    const stored = [reply, root]
    const spy = vi.spyOn(actions, 'getComments').mockReturnValue(stored)
    const { client, close } = await connect()
    try {
      const { parsed, isError } = await callComments(client, { canvas_id: CANVAS.id })
      expect(isError).toBeFalsy()
      expect(spy).toHaveBeenCalledWith(CANVAS.id)
      expect(parsed).toEqual(stored)
      expect(parsed).toEqual([reply, root])
    } finally {
      await close()
    }
  })

  it('says that words may still change, and counts from the moment a role was asked', async () => {
    for (const write of ['saveComment', 'deleteComment', 'saveActivity'] as const)
      vi.spyOn(persist, write).mockImplementation(() => {})
    vi.spyOn(persist, 'saveCommentNow').mockResolvedValue()
    const at = { pageId: `${CANVAS.id}:page1`, x: 1, y: 2 }
    const words = { text: '@ux bigger', unfinished: { picked: [] } }
    const root = (await actions.addCanvasComment(CANVAS.id, { ...at, ...words }, 'alice', OWNER_ID))!
    const { client, close } = await connect()
    const read = async () => ((await callComments(client, { canvas_id: CANVAS.id })).parsed as ElementComment[])[0]
    try {
      const waiting = await read()
      expect(waiting).toMatchObject({ id: root.id, unfinished: true, at: root.at })
      expect(waiting).not.toHaveProperty('changes')
      expect(waiting).not.toHaveProperty('forAgent')
      const { change } = actions.lifeOf(root)
      actions.tellWords(root.id, { change, people: [], agent: 'UX Lead' })
      const asked = await read()
      expect(asked).toMatchObject({ id: root.id, forAgent: true, targetAgent: 'UX Lead' })
      expect(asked).not.toHaveProperty('unfinished')
      expect(asked!.at).toBeGreaterThan(root.at)
    } finally {
      actions.deleteDrawing(root)
      await close()
    }
  })

  it('filters by frame_id', async () => {
    const stored = [
      comment({ id: 'm3', frameId: FRAME_B.id, at: 3, text: 'on pricing' }),
      comment({ id: 'm1', frameId: FRAME_A.id, at: 1, text: 'on hero' }),
    ]
    vi.spyOn(actions, 'getComments').mockReturnValue(stored)
    const { client, close } = await connect()
    try {
      const { parsed } = await callComments(client, { canvas_id: CANVAS.id, frame_id: FRAME_B.id })
      expect(parsed).toEqual([stored[0]])
    } finally {
      await close()
    }
  })

  it('says what was drawn in the words of get_review', async () => {
    const target = { frameId: FRAME_A.id, kind: 'element' as const, bbox: { x: 0, y: 0, width: 9, height: 9 } }
    const drawn = (id: string, kind: 'pen' | 'arrow', targets: ElementComment['targets']) =>
      comment({
        id,
        frameId: undefined,
        elementId: undefined,
        ink: {
          frameId: FRAME_A.id,
          strokes: [
            {
              kind,
              points: [
                { x: 0, y: 0 },
                { x: 5, y: 5 },
              ],
            },
          ],
          bbox: { x: 0, y: 0, width: 5, height: 5 },
        },
        targets,
      })
    vi.spyOn(actions, 'getComments').mockReturnValue([
      drawn('m3', 'arrow', [{ ...target, relation: 'points', tag: 'button', text: 'Buy' }]),
      drawn('m2', 'pen', [{ ...target, relation: 'crosses', tag: 'p', text: 'Free' }]),
      drawn('m1', 'pen', [{ ...target, relation: 'encloses', tag: 'p', text: 'by Monday.' }]),
    ])
    const { client, close } = await connect()
    try {
      const { parsed } = await callComments(client, { canvas_id: CANVAS.id })
      const inks = (parsed as Array<{ id: string; ink: { drawn: string } }>).map(({ id, ink }) => [id, ink.drawn])
      expect(inks).toEqual([
        ['m3', 'an arrow to “Buy”'],
        ['m2', 'crossed “Free”'],
        ['m1', 'circled “by Monday.”'],
      ])
      const answer = (await client.callTool({
        name: 'get_review',
        arguments: { canvas_id: CANVAS.id, include_images: false },
      })) as unknown as CallResult
      for (const [, words] of inks) expect(answer.content[1]!.text).toContain(`\n  ${words}\n`)
    } finally {
      await close()
    }
  })

  it('returns canvas comments with their page and point, and leaves them out of a frame filter', async () => {
    const onCanvas = comment({
      id: 'm4',
      frameId: undefined,
      pageId: 'p1',
      x: 820,
      y: 240,
      elementId: undefined,
      snippet: '',
    })
    const onFrame = comment({ id: 'm1', at: 1 })
    vi.spyOn(actions, 'getComments').mockReturnValue([onCanvas, onFrame])
    const { client, close } = await connect()
    try {
      const all = await callComments(client, { canvas_id: CANVAS.id })
      expect(all.parsed).toEqual([onCanvas, onFrame])
      expect((all.parsed as Array<Record<string, unknown>>)[0]).toMatchObject({ pageId: 'p1', x: 820, y: 240 })
      expect((all.parsed as Array<Record<string, unknown>>)[0]).not.toHaveProperty('frameId')
      const onlyFrame = await callComments(client, { canvas_id: CANVAS.id, frame_id: FRAME_A.id })
      expect(onlyFrame.parsed).toEqual([onFrame])
    } finally {
      await close()
    }
  })

  it('includes resolved comments by default and excludes them with include_resolved false', async () => {
    const resolved = comment({ id: 'm2', at: 2, text: 'fixed', resolvedAt: 5, resolvedBy: 'alice' })
    const open = comment({ id: 'm1', at: 1, text: 'open' })
    vi.spyOn(actions, 'getComments').mockReturnValue([resolved, open])
    const { client, close } = await connect()
    try {
      const withDefault = await callComments(client, { canvas_id: CANVAS.id })
      expect(withDefault.parsed).toHaveLength(2)
      const unresolvedOnly = await callComments(client, { canvas_id: CANVAS.id, include_resolved: false })
      expect(unresolvedOnly.parsed).toEqual([open])
    } finally {
      await close()
    }
  })

  it('returns an empty array when there are no comments', async () => {
    vi.spyOn(actions, 'getComments').mockReturnValue([])
    const { client, close } = await connect()
    try {
      const { parsed, isError } = await callComments(client, { canvas_id: CANVAS.id })
      expect(isError).toBeFalsy()
      expect(parsed).toEqual([])
    } finally {
      await close()
    }
  })

  it('rejects unknown and unauthorized canvases with the existing noCanvas error', async () => {
    vi.spyOn(actions, 'getComments')
    const { client, close } = await connect()
    try {
      const unknown = await callComments(client, { canvas_id: 'missing' })
      expect(unknown.isError).toBe(true)
      expect(unknown.raw).toContain('no canvas with id missing')

      stubStore([{ ...CANVAS, id: 'private', ownerId: 'someone-else', memberIds: [], linkAccess: 'none' }], [FRAME_A])
      const denied = await callComments(client, { canvas_id: 'private' })
      expect(denied.isError).toBe(true)
      expect(denied.raw).toContain('no canvas with id private')
    } finally {
      await close()
    }
  })

  it('allows owner, invited member, and link-edit access', async () => {
    const stored = [comment({ id: 'm1', text: 'hi' })]
    vi.spyOn(actions, 'getComments').mockReturnValue(stored)
    for (const canvas of [
      { ...CANVAS, ownerId: OWNER_ID },
      { ...CANVAS, ownerId: 'someone-else', memberIds: [OWNER_ID] },
      { ...CANVAS, ownerId: 'someone-else', memberIds: [], linkAccess: 'edit' as const },
    ]) {
      stubStore([canvas], [FRAME_A])
      const { client, close } = await connect(OWNER_ID)
      try {
        const { parsed, isError } = await callComments(client, { canvas_id: CANVAS.id })
        expect(isError).toBeFalsy()
        expect(parsed).toEqual(stored)
      } finally {
        await close()
      }
    }
  })

  it('rejects a frame from another canvas and unknown frames with the existing noFrame error', async () => {
    vi.spyOn(actions, 'getComments')
    const otherCanvas: Canvas = { ...CANVAS, id: 'c2', ownerId: OWNER_ID }
    const foreign: Frame = { ...FRAME_A, id: 'fx', canvasId: 'c2' }
    stubStore([CANVAS, otherCanvas], [FRAME_A, foreign])
    const { client, close } = await connect()
    try {
      const cross = await callComments(client, { canvas_id: CANVAS.id, frame_id: foreign.id })
      expect(cross.isError).toBe(true)
      expect(cross.raw).toContain(`no frame with id ${foreign.id}`)
      const missing = await callComments(client, { canvas_id: CANVAS.id, frame_id: 'nope' })
      expect(missing.isError).toBe(true)
      expect(missing.raw).toContain('no frame with id nope')
    } finally {
      await close()
    }
  })

  it('does not claim or resolve anything while reading', async () => {
    const stored = [comment({ id: 'm1', forAgent: true, targetAgent: 'Doop', text: '@Doop bigger' })]
    vi.spyOn(actions, 'getComments').mockReturnValue(stored)
    const takeFeedback = vi.spyOn(actions, 'takeFeedbackFor')
    const takeComments = vi.spyOn(actions, 'takeAgentCommentsFor')
    const resolve = vi.spyOn(actions, 'resolveComment')
    const before = JSON.parse(JSON.stringify(stored))
    const { client, close } = await connect()
    try {
      await callComments(client, { canvas_id: CANVAS.id, agent_name: 'Claude' })
      expect(takeFeedback).not.toHaveBeenCalled()
      expect(takeComments).not.toHaveBeenCalled()
      expect(resolve).not.toHaveBeenCalled()
      expect(stored).toEqual(before)
      expect(stored[0]?.claimedBy).toBeUndefined()
      expect(stored[0]?.resolvedAt).toBeUndefined()
    } finally {
      await close()
    }
  })

  it('heartbeats for agent_name without delivering feedback', async () => {
    vi.spyOn(actions, 'getComments').mockReturnValue([])
    const heartbeat = vi.spyOn(actions, 'heartbeatAgent').mockImplementation(() => {})
    const takeFeedback = vi.spyOn(actions, 'takeFeedbackFor')
    const { client, close } = await connect()
    try {
      await callComments(client, { canvas_id: CANVAS.id, agent_name: 'Claude' })
      expect(heartbeat).toHaveBeenCalledTimes(1)
      expect(heartbeat.mock.calls[0]?.[0]).toBe(CANVAS.id)
      expect(takeFeedback).not.toHaveBeenCalled()

      heartbeat.mockClear()
      await callComments(client, { canvas_id: CANVAS.id })
      expect(heartbeat).not.toHaveBeenCalled()
    } finally {
      await close()
    }
  })
})
