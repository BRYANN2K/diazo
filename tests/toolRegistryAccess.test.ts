import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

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
  saveToken: () => {},
  deleteToken: () => {},
}))

const actions = await import('../server/actions.ts')
const { store } = await import('../server/store.ts')
const { buildMcpServer } = await import('../server/mcp.ts')
const { execTool } = await import('../server/resident.ts')
const { SHARED_TOOLS } = await import('../server/tools/registry.ts')
const { failure, isFailure } = await import('../server/tools/reply.ts')
const { DEFAULT_ROLE_ID, roleName } = await import('../shared/agents.ts')
type ToolContext = import('../server/tools/types.ts').ToolContext

/* A shared tool keeps the access it had on both callers (server/tools/):
   over MCP each tool asks for its own role on the canvas, so a view-only
   account cannot write; in a resident run every tool stays on the run's
   canvas. */

const OWNER = 'owner-1'
const VISITOR = 'visitor-1'

let canvasId: string
let frameId: string
let commentId: string

beforeEach(async () => {
  actions.wire(
    () => {},
    () => {},
  )
  const canvas = store.createCanvas('Shared', OWNER)
  canvas.linkAccess = 'view'
  canvasId = canvas.id
  const frame = actions.createFrame(
    canvasId,
    { name: 'Hero', html: '<html><body><h1>Hi</h1></body></html>', width: 400, height: 300 },
    actions.resolveActor({ name: 'Owner', kind: 'user' }),
  )
  if (!frame) throw new Error('no frame')
  frameId = frame.id
  const comment = await actions.addElementComment(frameId, { text: 'Bigger title' }, 'Owner', OWNER)
  if (!comment) throw new Error('no comment')
  commentId = comment.id
})

async function visitor() {
  const server = buildMcpServer('Visitor', VISITOR)
  const client = new Client({ name: 'registry-access-test', version: '1.0.0' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(b)
  await client.connect(a)
  return {
    call: async (name: string, args: Record<string, unknown>) => {
      const result = await client.callTool({ name, arguments: { agent_name: 'Visitor Agent', ...args } })
      const [first] = result.content as Array<{ type: string; text?: string }>
      return { isError: result.isError === true, text: first?.text ?? '' }
    },
    close: async () => {
      await client.close()
      await server.close()
    },
  }
}

describe('over MCP, a view-only account', () => {
  it('cannot call a registry tool that writes', async () => {
    const mcp = await visitor()
    try {
      const writes: Array<[string, Record<string, unknown>]> = [
        ['set_status', { canvas_id: canvasId, status: 'Sneaking in' }],
        ['create_frame', { canvas_id: canvasId, name: 'New', html: '<p>x</p>' }],
        ['set_frame_html', { frame_id: frameId, html: '<p>x</p>' }],
        ['edit_frame_html', { frame_id: frameId, old_str: 'Hi', new_str: 'Ho' }],
        ['update_frame', { frame_id: frameId, name: 'Renamed' }],
        ['create_tokens', { canvas_id: canvasId, tokens: [{ name: '--ink', type: 'color', value: '#000' }] }],
        ['update_canvas', { canvas_id: canvasId, name: 'Renamed' }],
        ['set_direction', { canvas_id: canvasId, page_id: 'page1', direction: null }],
        ['reply_to_comment', { canvas_id: canvasId, comment_id: commentId, text: 'Done' }],
        ['resolve_comment', { canvas_id: canvasId, comment_id: commentId }],
      ]
      for (const [name, args] of writes) {
        const result = await mcp.call(name, args)
        expect(result.isError, name).toBe(true)
        expect(result.text, name).toMatch(/accessible to this account/)
      }
      expect(store.getFrame(frameId)?.name).toBe('Hero')
      expect(store.getCanvas(canvasId)?.name).toBe('Shared')
      expect(store.getTokens(canvasId)).toEqual([])
    } finally {
      await mcp.close()
    }
  })

  it('can still call the ones that read', async () => {
    const mcp = await visitor()
    try {
      expect((await mcp.call('get_tokens', { canvas_id: canvasId })).isError).toBe(false)
      expect((await mcp.call('get_prototype', { canvas_id: canvasId })).isError).toBe(false)
    } finally {
      await mcp.close()
    }
  })
})

describe('every registry tool that needs more than view', () => {
  /** A caller that refuses the canvas and the frame, and fails the test if a tool goes further. */
  const refusing: ToolContext = {
    surface: 'mcp',
    actor: () => {
      throw new Error('acted before the access check')
    },
    canvas: () => failure('denied'),
    frame: () => failure('denied'),
    noCanvas: () => failure('gone'),
    noFrame: () => failure('gone'),
    arrive: () => {
      throw new Error('arrived before the access check')
    },
    allow: () => {
      throw new Error('metered before the access check')
    },
    statusChanged: () => {
      throw new Error('wrote before the access check')
    },
    notes: {
      feedback: () => {},
      feedbackNotice: () => {},
      status: () => {},
      guidelines: () => {},
      preview: (reply) => reply,
    },
  }

  it('asks the caller for its access before it does anything', async () => {
    const gated = SHARED_TOOLS.filter((tool) => tool.access !== 'view')
    expect(gated.length).toBeGreaterThan(0)
    for (const tool of gated) {
      const outcome = await tool.handler(refusing, {
        canvas_id: 'c',
        frame_id: 'f',
        agent_name: 'Visitor Agent',
      } as never)
      expect(isFailure(outcome) && outcome.error, tool.name).toBe('denied')
    }
  })
})

describe('in a resident run', () => {
  const actor = () => actions.resolveActor({ name: roleName(DEFAULT_ROLE_ID), kind: 'agent' })
  const run = () => ({
    mutatedFrames: new Set<string>(),
    sourceFrames: new Set<string>(),
    verificationFrames: new Set<string>(),
    verifiedFrames: new Set<string>(),
    rewriteDrafts: new Map<string, string>(),
    vision: false,
    imagesGenerated: 0,
    repliedThreads: new Set<string>(),
    awaitingThreads: new Set<string>(),
    tokenWrites: 0,
    arrangeWrites: 0,
  })
  const call = (name: string, input: unknown) => ({ type: 'tool_use' as const, id: 't1', name, input })

  it('keeps every tool on the run canvas', async () => {
    const other = store.createCanvas('Elsewhere', OWNER).id
    const runState = run()
    const edits: Array<[string, Record<string, unknown>]> = [
      ['edit_frame_html', { frame_id: frameId, find: 'Hi', replace: 'Ho' }],
      ['update_frame', { frame_id: frameId, name: 'Renamed' }],
      ['lint_frame', { frame_id: frameId }],
    ]
    for (const [name, input] of edits) {
      const result = await execTool(call(name, input), other, actor(), runState)
      expect(result.is_error, name).toBe(true)
      expect(result.content, name).toBe('frame not found on this canvas')
    }
    expect(store.getFrame(frameId)?.name).toBe('Hero')
    expect(runState.mutatedFrames.size).toBe(0)
  })

  it('reads another canvas only when the requester can open it', async () => {
    /* a private canvas: no share link, so only its owner can open it */
    const other = store.createCanvas('Private', OWNER).id
    const search = (payerId: string) =>
      execTool(call('find_in_canvas', { query: 'Hi', canvas_id: other }), canvasId, actor(), { ...run(), payerId })
    const stranger = await search('stranger-1')
    expect(stranger.is_error).toBe(true)
    expect(stranger.content).toBe(`canvas ${other} is not one the requester can read`)
    expect((await search(OWNER)).is_error).toBeUndefined()
  })
})
