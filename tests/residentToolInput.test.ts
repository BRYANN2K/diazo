import { beforeEach, describe, expect, it, vi } from 'vitest'

/* The Diazo Agent's calls to a tool that shares its zod shape with MCP (the
   component and design-library tools) reached the handler unchecked: a wrong
   type, a missing parameter or a value past its bound ran anyway. They are now
   checked against that shape before the handler runs, as over MCP. */
vi.mock('../server/db/persist.ts', () => ({
  saveFrame: () => {},
  saveFrameNow: async () => {},
  saveCanvas: () => {},
  saveTask: () => {},
  saveFeedback: () => {},
  saveComment: () => {},
  saveActivity: () => {},
  saveDecision: () => {},
  saveProposal: () => {},
  saveComponent: () => {},
}))

const actions = await import('../server/actions.ts')
const { store } = await import('../server/store.ts')
const { checkedInput, execTool } = await import('../server/resident.ts')
const { DEFAULT_ROLE_ID, roleName } = await import('../shared/agents.ts')

const actor = () => actions.resolveActor({ name: roleName(DEFAULT_ROLE_ID), kind: 'agent' })
const runState = () => ({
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
const html = '<!doctype html><html><body>hi</body></html>'

let canvasId: string

const run = (name: string, input: unknown) =>
  execTool({ type: 'tool_use', id: 't1', name, input }, canvasId, actor(), runState())
const components = () => store.getCanvas(canvasId)!.components ?? []

beforeEach(() => {
  actions.wire(
    () => {},
    () => {},
  )
  canvasId = store.createCanvas('checked calls', 'kevin').id
  actions.createFrame(canvasId, { name: 'Home', width: 390, height: 844, html, x: 0, y: 0 }, actor())
})

describe("the Diazo Agent's calls are checked against the shapes MCP registers", () => {
  it('refuses a call without a required parameter, naming it', async () => {
    const result = await run('get_component', {})
    expect(result.is_error).toBe(true)
    expect(String(result.content)).toContain('Invalid arguments for get_component: component')
  })

  it('refuses a wrong type and changes nothing', async () => {
    const result = await run('create_component', { name: 5, html: '<span>New</span>' })
    expect(result.is_error).toBe(true)
    expect(String(result.content)).toContain('Invalid arguments for create_component: name')
    expect(components()).toHaveLength(0)
  })

  it('refuses a value past its bound', async () => {
    const result = await run('find_component_candidates', { limit: 500 })
    expect(result.is_error).toBe(true)
    expect(String(result.content)).toContain('Invalid arguments for find_component_candidates: limit')
  })

  it('checks a design-library tool too', async () => {
    const result = await run('search_library', { query: 'otp', limit: 500 })
    expect(result.is_error).toBe(true)
    expect(String(result.content)).toContain('Invalid arguments for search_library: limit')
  })

  it('checks screenshot_component against its own shape', async () => {
    const result = await run('screenshot_component', { component: 7 })
    expect(result.is_error).toBe(true)
    expect(String(result.content)).toContain('Invalid arguments for screenshot_component: component')
  })

  it('takes null for an optional parameter as not given', async () => {
    const result = await run('create_component', { name: 'Badge', html: '<span>New</span>', description: null })
    expect(result.is_error).toBeUndefined()
    expect(components().map((def) => def.name)).toEqual(['Badge'])
  })

  it('leaves a tool with a hand-written schema to its handler', () => {
    const input = { status: 42, extra: true }
    expect(checkedInput('set_status', input)).toEqual({ ok: true, input })
  })

  it('keeps parameters the shape does not list', () => {
    expect(checkedInput('get_component', { component: 'Button', canvas_id: 'c1' })).toEqual({
      ok: true,
      input: { component: 'Button', canvas_id: 'c1' },
    })
  })
})
