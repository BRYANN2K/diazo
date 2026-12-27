import { readFileSync } from 'node:fs'
import type Anthropic from '@anthropic-ai/sdk'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../server/db/persist.ts', () => ({
  saveCanvas: () => {},
  saveFrame: () => {},
  saveFrameNow: async () => {},
  saveFrameVersion: () => {},
  saveActivity: () => {},
  saveTask: () => {},
  saveComposition: () => {},
  saveCompositionVersion: () => {},
}))

const actions = await import('../server/actions.ts')
const { store } = await import('../server/store.ts')
const { buildMcpServer } = await import('../server/mcp.ts')
const { execTool } = await import('../server/resident.ts')
const { canvasPages } = await import('../shared/pages.ts')

/* The settings of an effect, as an agent gives them: over MCP, and as Diazo's
   own agent does. Every tool that takes them takes the same ones. */

const OWNER = 'owner-1'
const LENS = { id: 'lens', fx: 'radial-blur', params: { center: '0.5,0.5', amount: 0.25, mode: 'zoom' } }

let client: Client
let canvasId: string
let pageId: string

beforeAll(async () => {
  actions.wire(
    () => {},
    () => {},
  )
  client = new Client({ name: 'effect-settings-test', version: '1.0.0' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await buildMcpServer('Maya', OWNER).connect(b)
  await client.connect(a)
})

afterAll(() => client.close())

const maya = () => actions.resolveActor({ name: 'Maya', kind: 'user' })
const film = (effects: (typeof LENS)[]) => ({
  duration: 6,
  fps: 30,
  width: 1920,
  height: 1080,
  tracks: [{ id: 'cam', kind: 'camera' as const, keyframes: [], effects }],
})

beforeEach(() => {
  const canvas = store.createCanvas('Film', OWNER)
  canvasId = canvas.id
  pageId = canvasPages(canvas)[0]!.id
  actions.setComposition(canvasId, film([LENS]), pageId, maya())
})

const saved = () => store.getComposition(canvasId, pageId)!
const stack = () => saved().tracks[0]!.effects!

type Call = (name: string, args: Record<string, unknown>) => Promise<{ refused: boolean; text: string }>

const overMcp: Call = async (name, args) => {
  const result = await client.callTool({
    name,
    arguments: { canvas_id: canvasId, page_id: pageId, agent_name: 'Claude', ...args },
  })
  const text = (result.content as { text: string }[]).map((block) => block.text).join('\n')
  return { refused: result.isError === true, text: text.replace(/^Error: /, '') }
}

const byDiazo: Call = async (name, args) => {
  const block: Anthropic.ToolUseBlockParam = {
    type: 'tool_use',
    id: 'call-1',
    name,
    input: { page_id: pageId, ...args },
  }
  const actor = actions.resolveActor({ name: 'Diazo', kind: 'agent' })
  const result = await execTool(block, canvasId, actor, {} as Parameters<typeof execTool>[3])
  return { refused: result.is_error === true, text: String(result.content) }
}

const op = (more: Record<string, unknown>) => ({ ops: [{ trackId: 'cam', ...more }] })

/** Each way to give an effect its settings, and the effect that then has them. */
const WAYS: [string, string, (center: unknown) => Record<string, unknown>, string][] = [
  ['add_effect', 'add_effect', (center) => ({ track_id: 'cam', id: 'new', fx: LENS.fx, params: { center } }), 'new'],
  ['update_effect', 'update_effect', (center) => ({ track_id: 'cam', effect_id: 'lens', params: { center } }), 'lens'],
  [
    'set_effects, an effect that is there',
    'set_effects',
    (center) => ({ track_id: 'cam', effects: [{ ...LENS, params: { center } }] }),
    'lens',
  ],
  [
    'set_effects, a new one',
    'set_effects',
    (center) => ({ track_id: 'cam', effects: [{ id: 'new', fx: LENS.fx, params: { center } }] }),
    'new',
  ],
  [
    'set_composition, a whole film',
    'set_composition',
    (center) => ({ composition: film([{ ...LENS, params: { center } as never }]) }),
    'lens',
  ],
  [
    'set_composition, the op add_effect',
    'set_composition',
    (center) => op({ op: 'add_effect', effect: { id: 'new', fx: LENS.fx, params: { center } } }),
    'new',
  ],
  [
    'set_composition, the op update_effect',
    'set_composition',
    (center) => op({ op: 'update_effect', effectId: 'lens', params: { center } }),
    'lens',
  ],
]

const WRONG: [string, unknown][] = [
  ['three numbers', [0.1, 0.2, 0.3]],
  ['one number', [0.5]],
  ['a pair out of its ends', [2, 0]],
  ['a text out of its ends', '2,0'],
  ['a word', 'middle'],
  ['a comma alone', ','],
  ['a comma and spaces', ' , '],
  ['no second number', '0.5,'],
  ['no first number', ',0.5'],
  ['a pair of texts', ['0.5', '0.5']],
  ['nothing', null],
]
const FX_REFUSED =
  'update_effect does not change fx, and nothing of this call was saved. To change the type, give set_effects the whole list with the new fx under the same id. To change the rest, call again without fx.'
const WHY = 'radial-blur.center must be a point, [u, v] or "u,v", each in [0, 1]'

describe.each([
  ['over MCP', overMcp],
  ['by the Diazo Agent', byDiazo],
])('the settings of an effect, %s', (_door, call) => {
  const tryList = async (center: unknown) => {
    const list = { track_id: 'cam', effects: [{ ...LENS, params: { center } }] }
    const answer = await call('check_scene', { pixels: false, candidate_stack: list })
    return (JSON.parse(answer.text) as { candidate: { would_save: boolean; refusals: { error: string }[] } }).candidate
  }

  it.each(WAYS)('%s takes a point as a pair, and keeps it as a text', async (_what, tool, args, id) => {
    for (const [center, kept] of [
      [[0.25, 0.75], '0.25,0.75'],
      [[0, 1], '0,1'],
      ['0.1,0.2', '0.1,0.2'],
    ] as const) {
      actions.setComposition(canvasId, film([LENS]), pageId, maya())
      const answer = await call(tool, args(center))
      expect(answer.refused, answer.text).toBe(false)
      expect(stack().find((e) => e.id === id)?.params.center).toBe(kept)
    }
  })

  it.each(WAYS)('%s refuses a wrong point, and says what is taken', async (_what, tool, args) => {
    const before = structuredClone(saved())
    for (const [what, center] of WRONG) {
      expect(await call(tool, args(center)), what).toEqual({ refused: true, text: WHY })
    }
    expect(saved()).toEqual(before)
  })

  it('candidate_stack says what set_effects says', async () => {
    expect(await tryList([0.25, 0.75])).toMatchObject({ would_save: true, refusals: [] })
    for (const [what, center] of WRONG) {
      expect(await tryList(center), what).toMatchObject({ would_save: false, refusals: [{ error: WHY }] })
    }
    expect(stack()).toEqual([LENS])
  })

  it('update_effect says that it does not change fx, and saves nothing of the call', async () => {
    const before = structuredClone(saved())
    const given = { track_id: 'cam', effect_id: 'lens', params: { amount: 0.9 }, enabled: false }
    for (const fx of ['glow', LENS.fx]) {
      expect(await call('update_effect', { ...given, fx })).toEqual({ refused: true, text: FX_REFUSED })
    }
    expect(saved()).toEqual(before)

    /* the two ways that it names */
    expect((await call('update_effect', given)).refused).toBe(false)
    expect(stack()[0]).toMatchObject({ fx: LENS.fx, params: { amount: 0.9 }, enabled: false })
    expect((await call('set_effects', { track_id: 'cam', effects: [{ id: 'lens', fx: 'glow' }] })).refused).toBe(false)
    expect(stack()[0]).toMatchObject({ id: 'lens', fx: 'glow' })
  })

  it('the op update_effect says the same about fx, and nothing of the ops is saved', async () => {
    const before = structuredClone(saved())
    const tune = { op: 'update_effect', trackId: 'cam', effectId: 'lens', params: { amount: 0.9 } }
    const longer = { op: 'set_meta', duration: 9 }
    for (const fx of ['glow', LENS.fx, null]) {
      expect(await call('set_composition', { ops: [longer, { ...tune, fx }] })).toEqual({
        refused: true,
        text: `op update_effect on lens: ${FX_REFUSED}`,
      })
    }
    expect(saved()).toEqual(before)

    expect((await call('set_composition', { ops: [longer, tune] })).refused).toBe(false)
    expect(saved().duration).toBe(9)
    expect(stack()[0]).toMatchObject({ fx: LENS.fx, params: { amount: 0.9 } })
  })
})

/* The tables of docs/motion-api.md, against what the tools answer. The names
   inside another name are not read. */
describe('the answers that docs/motion-api.md shows', () => {
  const doc = readFileSync(new URL('../docs/motion-api.md', import.meta.url), 'utf8')
  const rows = [...doc.matchAll(/^\| `(\w+)` +\|.*?[^\\]\| [^`|]*`\{ (.+?) \}`/gm)]
  const shown = new Map(rows.map((row) => [row[1]!, names(row[2]!)]))

  function names(shape: string): string[] {
    let flat = shape
    while (/[[{][^[\]{}]*[\]}]/.test(flat)) flat = flat.replace(/[[{][^[\]{}]*[\]}]/g, '')
    return flat.split(',').map((part) => part.split(':')[0]!.trim())
  }

  /** a library, a browser and the queue of renders: the check on a running demo reads these */
  const ELSEWHERE = ['insert_clip', 'get_scene_snapshot', 'render_composition']
  const CALLS: [string, () => Record<string, unknown>][] = [
    ['get_composition', () => ({})],
    ['set_composition', () => op({ op: 'update_effect', effectId: 'lens', mix: 0.5 })],
    ['lint_motion', () => ({})],
    ['export_composition', () => ({})],
    ['set_direction', () => ({ direction: { treatment: 'Calm' } })],
    ['get_direction', () => ({})],
    ['list_motion_presets', () => ({})],
    ['apply_camera_preset', () => ({ preset: 'push-in' })],
    ['apply_transition', () => ({ track_id: 'shots', clip_id: 'one', kind: 'cut' })],
    ['apply_text_animation', () => ({ frame_id: frameId, element_id: 'title', preset: 'rise-blur' })],
    ['check_scene', () => ({ pixels: false })],
    ['critique_scene', () => ({ pixels: false })],
    ['list_motion_effects', () => ({})],
    ['add_effect', () => ({ track_id: 'cam', fx: 'glow' })],
    ['update_effect', () => ({ track_id: 'cam', effect_id: 'lens', mix: 0.5 })],
    ['remove_effect', () => ({ track_id: 'cam', effect_id: 'lens' })],
    ['set_effects', () => ({ track_id: 'cam', effects: [LENS] })],
    ['apply_look', () => ({ look: 'noir' })],
    ['list_looks', () => ({})],
    ['set_motion_blur', () => ({ shutter: 180 })],
    ['animate_storyboard', () => ({})],
  ]
  let frameId: string

  beforeEach(() => {
    const html = '<body><h1 data-doop-id="title">Field notes</h1></body>'
    frameId = actions.createFrame(canvasId, { name: 'Shot', x: 0, y: 0, width: 1280, height: 720, html }, maya())!.id
    const clip = { id: 'one', start: 0, duration: 3, source: { type: 'frame' as const, frameId } }
    const shots = { id: 'shots', kind: 'clip' as const, clips: [clip] }
    actions.setComposition(canvasId, { ...film([LENS]), tracks: [...film([LENS]).tracks, shots] }, pageId, maya())
  })

  it('names every tool that the calls below play', () => {
    expect([...CALLS.map(([tool]) => tool), ...ELSEWHERE].sort()).toEqual([...shown.keys()].sort())
  })

  it.each(CALLS)('%s', async (tool, args) => {
    const common = { canvas_id: canvasId, page_id: pageId, agent_name: 'Claude' }
    const answer = await client.callTool({ name: tool, arguments: { ...common, ...args() } })
    /* a note about the status can come after the answer */
    const { text } = (answer.content as { text: string }[])[0]!
    expect(answer.isError, text).toBeFalsy()
    const given = Object.keys(JSON.parse(text) as object).filter((key) => key !== 'ok')
    const wanted = shown.get(tool)!
    expect(given.filter((key) => !wanted.includes(key) && !wanted.includes(`${key}?`))).toEqual([])
    expect(wanted.filter((name) => !name.endsWith('?') && !given.includes(name))).toEqual([])
  })
})
