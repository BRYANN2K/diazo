import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { sql } from 'drizzle-orm'
import type { drizzle as pgliteDrizzle } from 'drizzle-orm/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as actions from '../server/actions.ts'
import { db } from '../server/db/index.ts'
import { buildMcpServer } from '../server/mcp.ts'
import { createRenderJob } from '../server/motionJobs.ts'
import { store } from '../server/store.ts'
import { canvasPages } from '../shared/pages.ts'
import type { EffectInstance, MotionKeyframe, MotionTrack } from '../shared/motion.ts'
import type { Canvas } from '../shared/types.ts'

/* check_scene's `candidate_stack`: an agent tries a list of effects before it
   saves it. Both tools are called as an agent calls them, over MCP, on a real
   database, so "saves nothing" is read from every table and from the room. */

vi.mock('../server/db/index.ts', async () => {
  const { PGlite } = await import('@electric-sql/pglite')
  const { drizzle } = await import('drizzle-orm/pglite')
  const schema = await import('../server/db/schema.ts')
  return { db: drizzle(new PGlite(), { schema }) }
})

const OWNER = 'owner-1'
type Effects = Record<string, unknown>[]
interface Candidate {
  track_id: string
  would_save: boolean
  refusals: { index?: number; effect_id?: string; error: string }[]
  cost: number
  film_cost: number
  cost_cap: number
  over_budget: boolean
  note: string
}

const room: string[] = []
let client: Client
let canvas: Canvas
let pageId: string

beforeAll(async () => {
  const { migrate } = await import('drizzle-orm/pglite/migrator')
  await migrate(db as unknown as ReturnType<typeof pgliteDrizzle>, { migrationsFolder: 'server/db/migrations' })
  await db.execute(
    sql`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at) VALUES (${OWNER}, 'Maya', 'maya@example.com', true, now(), now())`,
  )
  actions.wire(
    (_canvasId, message) => void room.push(message.type),
    () => {},
  )
  const server = buildMcpServer('Maya', OWNER)
  client = new Client({ name: 'candidate-stack-test', version: '1.0.0' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(b)
  await client.connect(a)
}, 30_000)

afterAll(() => client.close())

const ZOOM: MotionKeyframe[] = [
  { id: 'k1', property: 'zoom', t: 0, value: 1, easing: { type: 'linear' } },
  { id: 'k2', property: 'zoom', t: 4, value: 2, easing: { type: 'linear' } },
]

/** The film, with this list on its camera. */
function film(effects: EffectInstance[], more: MotionTrack[] = [], keyframes = ZOOM) {
  const tracks: MotionTrack[] = [{ id: 'cam', kind: 'camera', keyframes, effects }, ...more]
  actions.setComposition(
    canvas.id,
    { duration: 6, fps: 30, width: 1920, height: 1080, tracks },
    pageId,
    actions.resolveActor({ name: 'Maya', kind: 'user' }),
  )
}

beforeEach(() => {
  canvas = store.createCanvas('Film', OWNER)
  pageId = canvasPages(canvas)[0]!.id
  film([])
})

const saved = () => store.getComposition(canvas.id, pageId)!
const stack = () => saved().tracks[0]!.effects!

async function call(name: string, args: Record<string, unknown>) {
  const result = await client.callTool({
    name,
    arguments: { canvas_id: canvas.id, page_id: pageId, agent_name: 'Claude', ...args },
  })
  const text = (result.content as { text: string }[]).map((block) => block.text).join('\n')
  return { refused: result.isError === true, text }
}

const check = (args: Record<string, unknown> = {}) => call('check_scene', { pixels: false, ...args })
const tried = async (effects: Effects, track_id = 'cam') => {
  const answer = await check({ candidate_stack: { track_id, effects } })
  expect(answer.refused, answer.text).toBe(false)
  const { candidate } = JSON.parse(answer.text) as { candidate: Candidate }
  expect(candidate, 'the check answers about the list').toBeDefined()
  return candidate
}
/** What the save says: its refusal, or null when it takes the list. */
const save = async (effects: Effects, track_id = 'cam') => {
  const answer = await call('set_effects', { track_id, effects })
  return answer.refused ? answer.text.replace(/^Error: /, '') : null
}

const blur = (id: string, more: object = {}) => ({ id, fx: 'gaussian-blur', params: {}, ...more })

describe('what the check says is what the save says', () => {
  /* every place where a list is refused: the list itself, an effect, one of
     its settings, and the shape of the film it would make */
  const REFUSED: [string, Effects, string][] = [
    ['an unknown effect', [{ id: 'a', fx: 'sparkle' }], 'no effect sparkle — list_motion_effects names the registry'],
    ['a setting out of range', [blur('a', { params: { radius: 900 } })], 'gaussian-blur.radius must be in [0, 200]'],
    ['a setting it does not have', [blur('a', { params: { size: 1 } })], 'gaussian-blur: unknown param size'],
    ['a number in words', [blur('a', { params: { radius: 'big' } })], 'gaussian-blur.radius must be a number'],
    ['a colour that is none', [{ id: 'a', fx: 'glow', params: { tint: 'red' } }], 'glow.tint must be a #rrggbb color'],
    ['a switch that is none', [{ id: 'a', fx: 'noise', params: { mono: 1 } }], 'noise.mono must be a boolean'],
    [
      'a choice it does not offer',
      [{ id: 'a', fx: 'radial-blur', params: { mode: 'warp' } }],
      'radial-blur.mode must be one of zoom, spin',
    ],
    [
      'a point off the picture',
      [{ id: 'a', fx: 'radial-blur', params: { center: '2,0' } }],
      'radial-blur.center must be a point, [u, v] or "u,v", each in [0, 1]',
    ],
    [
      'a point of three numbers',
      [{ id: 'a', fx: 'radial-blur', params: { center: [0.5, 0.5, 0.5] } }],
      'radial-blur.center must be a point, [u, v] or "u,v", each in [0, 1]',
    ],
    ['an effect without fx', [{ id: 'a' }], 'each effect needs id and fx'],
    ['an effect without id', [{ fx: 'invert' }], 'each effect needs id and fx'],
    ['the same id twice', [blur('a'), blur('a')], 'duplicate effect id a'],
    ['an id with a space', [blur('a b')], 'effect.id must be a 1-100 char id'],
    ['a blend', [blur('a', { blend: 'add' })], 'effect blend is not drawn yet — leave blend unset'],
    [
      'an empty blend',
      [blur('a', { blend: null })],
      'effect.blend must be one of normal, multiply, screen, overlay, soft-light, hard-light, add, difference',
    ],
    ['a mix over 1', [blur('a', { mix: 5 })], 'effect.mix must be in [0, 1]'],
    ['a seed under 0', [blur('a', { seed: -1 })], 'effect.seed must be a non-negative integer'],
    ['on or off in words', [blur('a', { enabled: 'yes' })], 'effect.enabled must be a boolean'],
    [
      'twenty-one effects',
      Array.from({ length: 21 }, (_, i) => blur(`g${i}`)),
      'effects must be an array of at most 20',
    ],
  ]

  it.each(REFUSED)('%s', async (_what, effects, why) => {
    const candidate = await tried(effects)
    expect(candidate.would_save).toBe(false)
    expect(candidate.refusals[0]!.error).toBe(why)
    expect(candidate.note).toContain('set_effects would refuse this list')
    expect(await save(effects)).toBe(why)
    expect(stack()).toEqual([])
    /* add_effect takes one effect, by the same rules */
    const [first] = effects
    if (effects.length === 1 && first?.fx && first.id && Object.keys(first).every((k) => /^(id|fx|params)$/.test(k))) {
      const added = await call('add_effect', { track_id: 'cam', ...first })
      expect(added).toEqual({ refused: true, text: `Error: ${why}` })
    }
  })

  it('a track that draws no effect, and a track that is not there', async () => {
    film([], [{ id: 'title', kind: 'element', frameId: 'f1', elementId: 'title' }])
    for (const [track, why] of [
      ['title', 'effects only draw on camera and adjustment tracks — element track title would never render'],
      ['nowhere', 'no track nowhere'],
    ] as const) {
      const candidate = await tried([blur('a')], track)
      expect(candidate).toMatchObject({ would_save: false, refusals: [{ error: why }] })
      expect(await save([blur('a')], track)).toBe(why)
    }
  })

  it('a setting that update_effect refuses', async () => {
    film([{ id: 'a', fx: 'gaussian-blur', params: { radius: 4 } }])
    const params = { radius: 900 }
    const update = await call('update_effect', { track_id: 'cam', effect_id: 'a', params })
    expect(update.text).toBe(`Error: ${(await tried([blur('a', { params })])).refusals[0]!.error}`)
  })

  it('a list that both refuse before they read it', async () => {
    const list = { track_id: 'cam', effects: ['blur'] }
    expect((await check({ candidate_stack: list })).refused).toBe(true)
    expect((await call('set_effects', list)).refused).toBe(true)
  })

  it('names everything that is wrong at once, in the order of the list', async () => {
    const candidate = await tried([
      { id: 'a', fx: 'sparkle' },
      blur('b', { params: { radius: 900, size: 1 }, mix: 5 }),
      blur('c'),
      { id: 'd', fx: 'glitter' },
    ])
    expect(candidate.refusals).toEqual([
      { index: 0, effect_id: 'a', error: 'no effect sparkle — list_motion_effects names the registry' },
      { index: 1, effect_id: 'b', error: 'gaussian-blur.radius must be in [0, 200]' },
      { index: 1, effect_id: 'b', error: 'gaussian-blur: unknown param size' },
      { index: 1, effect_id: 'b', error: 'effect.mix must be in [0, 1]' },
      { index: 3, effect_id: 'd', error: 'no effect glitter — list_motion_effects names the registry' },
    ])
    /* two blurs at 4 points; what does not exist has no price */
    expect(candidate).toMatchObject({ cost: 8, film_cost: 8 })
    expect(candidate.note).toContain('The cost leaves out the unknown effects.')
  })

  it('takes what the save takes: an empty list, and one with every field', async () => {
    const list = [blur('a', { params: { radius: 4 }, enabled: false, seed: 3, mix: 0.5 }), { id: 'b', fx: 'invert' }]
    for (const effects of [list, []]) {
      expect(await tried(effects)).toMatchObject({ would_save: true, refusals: [] })
      expect(await save(effects)).toBeNull()
      expect(stack().map((e) => e.id)).toEqual(effects.map((e) => e.id))
    }
  })
})

describe('the cost', () => {
  const render = () =>
    createRenderJob({
      composition: saved(),
      format: 'webm',
      target: 'server',
      by: { id: OWNER, name: 'Maya' },
      range: { start: 0, end: 4 },
    })

  it('lets a list through that only the render refuses, and says so', async () => {
    /* 4 points of a look, then nine blurs: 40 of 36 */
    film([], [{ id: 'look', kind: 'adjustment', effects: [{ id: 'x', fx: 'gaussian-blur', params: {} }], clips: [] }])
    const nine = Array.from({ length: 9 }, (_, i) => blur(`g${i}`))
    const candidate = await tried(nine)
    expect(candidate).toMatchObject({
      would_save: true,
      refusals: [],
      cost: 36,
      film_cost: 40,
      cost_cap: 36,
      over_budget: true,
    })
    expect(candidate.note).toBe(
      'set_effects would take this list. A server render would refuse the film: its effects would cost 40 points, over the limit of 36. Trim or merge effects. Nothing is saved.',
    )
    expect(await save(nine)).toBeNull()
    const refused = render()
    expect(refused.ok ? 'taken' : refused.error).toContain('costs 40, over the 36-point render cap')
  })

  it('counts at the limit, and leaves out an effect that is off, also when the list does not say so', async () => {
    film([{ id: 'off', fx: 'gaussian-blur', params: {}, enabled: false }])
    const list = [blur('off'), ...Array.from({ length: 9 }, (_, i) => blur(`g${i}`))]
    const candidate = await tried(list)
    expect(candidate).toMatchObject({ film_cost: 36, over_budget: false })
    expect(candidate.note).toContain('would cost 36 of the 36 points a server render takes')
    expect(await save(list)).toBeNull()
    expect(render().ok).toBe(true)
  })
})

describe('an effect of another type under an id that exists', () => {
  it('is the new type, in its place, with nothing of the old settings', async () => {
    const lanes: MotionKeyframe[] = [
      { id: 'r', property: 'fx:lens.radius', t: 1, value: 50, easing: { type: 'linear' } },
      { id: 'a', property: 'fx:lens.angle', t: 1, value: 90, easing: { type: 'linear' } },
    ]
    film(
      [
        { id: 'first', fx: 'invert', params: { amount: 1 } },
        { id: 'lens', fx: 'directional-blur', params: { radius: 80, angle: 45 }, enabled: false, seed: 7, mix: 0.4 },
        { id: 'last', fx: 'posterize', params: { levels: 4 } },
      ],
      [],
      lanes,
    )
    const list = [
      { id: 'last', fx: 'posterize', params: { levels: 4 } },
      { id: 'lens', fx: 'gaussian-blur' },
      { id: 'first', fx: 'invert' },
    ]
    const candidate = await tried(list)
    expect(candidate.would_save).toBe(true)
    expect(candidate.note).toContain(
      'lens would change from directional-blur to gaussian-blur. Its keyframes stay, on radius, angle.',
    )
    expect(stack()[1]).toMatchObject({ id: 'lens', fx: 'directional-blur' })

    expect(await save(list)).toBeNull()
    expect(stack().map((e) => [e.id, e.fx])).toEqual([
      ['last', 'posterize'],
      ['lens', 'gaussian-blur'],
      ['first', 'invert'],
    ])
    /* on or off, seed and mix belong to the id, as when the type stays */
    expect(stack()[1]).toEqual({
      id: 'lens',
      fx: 'gaussian-blur',
      params: { radius: 12 },
      enabled: false,
      seed: 7,
      mix: 0.4,
    })
    expect(saved().tracks[0]!.keyframes).toEqual(lanes)
  })

  it('also when the new type has settings that the old one lacks, and in a full list', async () => {
    const full = Array.from({ length: 20 }, (_, i) => ({ id: `g${i}`, fx: 'invert', params: {} }))
    film(full)
    const list = full.map((e) => (e.id === 'g7' ? { id: 'g7', fx: 'vignette', params: { amount: 0.3 } } : e))
    expect((await tried(list)).would_save).toBe(true)
    expect(await save(list)).toBeNull()
    expect(stack()).toHaveLength(20)
    expect(stack()[7]).toMatchObject({ id: 'g7', fx: 'vignette', params: { amount: 0.3 } })
  })
})

describe('a check', () => {
  /** Every row of every table. */
  async function database() {
    const { rows } = (await db.execute(
      sql`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1`,
    )) as unknown as { rows: { name: string }[] }
    const all: Record<string, unknown> = {}
    for (const { name } of rows) {
      const table = await db.execute(sql.raw(`SELECT to_jsonb(t)::text AS row FROM "${name}" t ORDER BY 1`))
      all[name] = (table as unknown as { rows: unknown[] }).rows
    }
    return all
  }

  it('writes nothing: not a row, not a word to the room', async () => {
    film([{ id: 'a', fx: 'invert', params: {} }])
    await check()
    await vi.waitFor(async () => expect((await database()).composition_versions).not.toEqual([]))
    const before = await database()
    const film0 = structuredClone(saved())
    expect(JSON.stringify(before.compositions)).toContain('invert')
    room.length = 0

    await tried([blur('b')])
    await tried([{ id: 'a', fx: 'gaussian-blur' }])
    await tried([{ id: 'a', fx: 'sparkle' }])
    await new Promise((done) => setTimeout(done, 100))
    expect(room).toEqual([])
    expect(saved()).toEqual(film0)
    expect(await database()).toEqual(before)

    /* the same reading sees a save */
    await save([blur('b')])
    expect(room).toContain('composition')
    await vi.waitFor(async () => {
      const after = await database()
      expect(after.compositions).not.toEqual(before.compositions)
      expect(after.composition_versions).not.toEqual(before.composition_versions)
    })
  })

  it('says the same as before without a list, to the character', async () => {
    const effects: EffectInstance[] = [
      { id: 'soft', fx: 'gaussian-blur', params: { radius: 4 } },
      { id: 'edge', fx: 'vignette', params: {}, enabled: false },
    ]
    const lost: MotionKeyframe = { id: 'k3', property: 'fx:gone.radius', t: 1, value: 2, easing: { type: 'linear' } }
    film(effects, [], [...ZOOM, lost])
    const answer = await check()
    /* read on the version before this parameter */
    const before = {
      ok: true,
      page_id: pageId,
      composition_id: saved().id,
      lint: {
        errors: 1,
        warnings: 1,
        text: '1 error(s), 1 warning(s) — the page is not fully seek-safe',
        issues: [
          {
            rule: 'MO-11',
            severity: 'error',
            message: 'camera keyframe k3 uses a non-camera property "fx:gone.radius"',
          },
          {
            rule: 'MO-13',
            severity: 'warning',
            message: 'keyframe k3 targets fx:gone but no effect gone is on track cam',
          },
        ],
      },
      pacing: {
        shots: 3,
        shot_seconds: {
          min: 1,
          max: 3,
          mean: 2,
          variance: 0.6666666666666666,
        },
        dead_beats: [
          {
            t: 1,
            duration: 3,
          },
          {
            t: 4,
            duration: 2,
          },
        ],
      },
      safe_zones: {
        available: false,
        reason: 'no renderer on this instance',
      },
      legibility: {
        available: false,
        reason: 'no renderer on this instance',
      },
      effects: {
        per_track: [
          {
            track_id: 'cam',
            kind: 'camera',
            effects: ['gaussian-blur', 'vignette'],
            cost: 4,
          },
        ],
        total_cost: 4,
        cost_cap: 36,
        over_budget: false,
        unsupported: [],
        not_drawn: [],
      },
    }
    expect(answer).toEqual({ refused: false, text: JSON.stringify(before, null, 2) })
  })
})
