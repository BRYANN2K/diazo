import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { withoutSetBy } from '../shared/sliders.ts'
import type { Actor, FrameVersion } from '../shared/types.ts'

const versions = vi.hoisted(() => new Map<string, unknown>())
vi.mock('../server/db/persist.ts', () => ({
  saveCanvas: () => {},
  saveCanvasCopy: async () => {},
  saveFrame: () => {},
  saveActivity: () => {},
  saveTask: () => {},
  saveComponent: () => {},
  deleteComponent: () => {},
  deleteFrame: () => {},
  saveFrameVersion: (version: { id: string }) => void versions.set(version.id, version),
  getFrameVersion: async (_frameId: string, id: string) => versions.get(id),
}))

const actions = await import('../server/actions.ts')
const { buildMcpServer } = await import('../server/mcp.ts')
const { execTool } = await import('../server/resident.ts')
const { store } = await import('../server/store.ts')

/**
 * Who left the value of a slider, as the server writes it: `data-left` and `data-by` for a value
 * that an agent adds or changes, and the three as they were for a value that stays. Through every
 * tool that writes a frame, over MCP and for Diazo's agent, and whatever ends a drawing in pieces.
 * What becomes of a value that a person set and an agent would change is in `sliderGuard.test.ts`.
 */

const OWNER = 'owner-1'
const ana: Actor = { name: 'Ana', kind: 'user', color: '#2743ee' }
const water = (value: number, attrs = '') =>
  `<style data-doop-slider="Water" data-min="0" data-max="100" data-step="1"${attrs}>:root{--water:${value}}</style>`
const page = (head: string, body = '<h1>Lake</h1>') =>
  `<!doctype html><html><head>${head}</head><body>${body}<p>Boats leave at ten from the old pier.</p></body></html>`
/** Where Noé has set the water to 60, and the agent had left 40. */
const SET = ' data-left="40" data-by="Claude Code" data-set-by="noe-id"'
/** Where the water is still as Claude Code left it. */
const LEFT = ' data-left="60" data-by="Claude Code"'
/** What an agent has no business to write. */
const FALSE = ' data-left="99" data-by="Nobody" data-set-by="ghost-id"'

let client: Client
let canvasId: string

beforeEach(async () => {
  const server = buildMcpServer('Owner', OWNER)
  client = new Client({ name: 'slider-stamps', version: '1.0.0' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(b)
  await client.connect(a)
  canvasId = store.createCanvas('Lake', OWNER).id
})
afterEach(() => client.close())

async function mcp(name: string, args: Record<string, unknown>, agent_name = 'Codex') {
  const response = (await client.callTool({ name, arguments: { agent_name, ...args } })) as {
    content: { text?: string }[]
    isError?: boolean
  }
  expect(response.isError, response.content[0]?.text).toBeFalsy()
  return response.content.map((block) => block.text ?? '')
}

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
async function resident(calls: [string, Record<string, unknown>][], name = 'Diazo') {
  const state = run()
  const actor = actions.resolveActor({ name, kind: 'agent' })
  let said = ''
  for (const [tool, input] of calls) {
    const result = await execTool({ type: 'tool_use', id: 't1', name: tool, input }, canvasId, actor, state)
    expect(result.is_error, String(result.content)).toBeFalsy()
    said = String(result.content)
  }
  return said
}

/** A frame that a person left with this HTML, in the store as it is. */
const saved = (html: string) => actions.createFrame(canvasId, { name: 'Lake', html }, ana)!.id
const htmlOf = (frameId: string) => store.getFrame(frameId)!.html
/** The same as an agent reads it, which is what it copies to edit. */
const readOf = (frameId: string) => withoutSetBy(htmlOf(frameId))
/** The tag of the water, without what makes it a slider: who left it and who set it. */
const stampsOf = (html: string) => /data-step="1"([^>]*)>:root\{--water:(\d+)/.exec(html)?.slice(1)
const newest = () => store.getCanvas(canvasId)!.frames.at(-1)!.id

/** Each tool that writes the whole of a frame that is there, or a part of it. */
const WRITERS: [string, (frameId: string, html: string) => Promise<unknown>, string][] = [
  ['set_frame_html', (frame_id, html) => mcp('set_frame_html', { frame_id, html }), 'Codex'],
  [
    'edit_frame_html',
    (frame_id, html) => mcp('edit_frame_html', { frame_id, old_str: headIn(readOf(frame_id)), new_str: headIn(html) }),
    'Codex',
  ],
  [
    'append_frame_html',
    async (frame_id, html) => {
      const middle = html.indexOf('</head>')
      await mcp('append_frame_html', { frame_id, html_chunk: html.slice(0, middle), start: true })
      await mcp('append_frame_html', { frame_id, html_chunk: html.slice(middle), done: true })
    },
    'Codex',
  ],
  ['set_frame_html, Diazo', (frame_id, html) => resident([['set_frame_html', { frame_id, html }]]), 'Diazo'],
  [
    'edit_frame_html, Diazo',
    (frame_id, html) =>
      resident([['edit_frame_html', { frame_id, find: headIn(readOf(frame_id)), replace: headIn(html) }]]),
    'Diazo',
  ],
  [
    'commit_frame_rewrite, Diazo',
    (frame_id, html) =>
      resident([
        ['begin_frame_rewrite', { frame_id }],
        ['append_frame_rewrite', { frame_id, chunk: html }],
        ['commit_frame_rewrite', { frame_id }],
      ]),
    'Diazo',
  ],
]
const headIn = (html: string) => html.slice(html.indexOf('<head>'), html.indexOf('</head>'))

describe('an agent writes a frame', () => {
  it.each(WRITERS)('%s: a new value is the agent’s, whatever it wrote in the three', async (_, write, by) => {
    const frameId = saved(page(water(60, LEFT)))
    await write(frameId, page(water(75, FALSE)))
    expect(stampsOf(htmlOf(frameId))).toEqual([` data-left="75" data-by="${by}"`, '75'])
  })

  it.each(WRITERS)('%s: a value that stays keeps the three, whatever the agent wrote in them', async (_, write) => {
    for (const attrs of [FALSE, '']) {
      const frameId = saved(page(water(60, SET)))
      await write(frameId, page(water(60, attrs), '<h1>Winter lake</h1>'))
      expect(stampsOf(htmlOf(frameId))?.[1]).toBe('60')
      for (const kept of SET.trim().split(/ (?=data)/)) expect(htmlOf(frameId)).toContain(kept)
      expect(htmlOf(frameId)).not.toMatch(/Nobody|ghost-id|"99"/)
    }
  })

  it.each(WRITERS)('%s: a slider that is added is the agent’s', async (_, write, by) => {
    const frameId = saved(page('<title>Lake</title>'))
    await write(frameId, page(`<title>Lake</title>${water(20)}`))
    expect(stampsOf(htmlOf(frameId))).toEqual([` data-left="20" data-by="${by}"`, '20'])
  })

  it('create_frame, over MCP and for Diazo', async () => {
    await mcp('create_frame', { canvas_id: canvasId, name: 'A', html: page(water(20, FALSE)) })
    expect(stampsOf(htmlOf(newest()))).toEqual([' data-left="20" data-by="Codex"', '20'])
    await resident([['create_frame', { name: 'B', width: 800, height: 600, html: page(water(30)) }]])
    expect(stampsOf(htmlOf(newest()))).toEqual([' data-left="30" data-by="Diazo"', '30'])
  })

  it('a value that nobody had signed stays unsigned while it stays the same, and 60.0 is 60', async () => {
    const frameId = saved(page(water(60)))
    await mcp('set_frame_html', { frame_id: frameId, html: page(water(60, FALSE).replace(':60}', ':60.0}')) })
    expect(htmlOf(frameId)).toContain('data-step="1">:root{--water:60.0}')
  })

  it('one of the three written twice does not bring the second to life', async () => {
    const frameId = saved(page(water(60, LEFT)))
    await mcp('set_frame_html', { frame_id: frameId, html: page(water(75, `${FALSE}${FALSE}`)) })
    expect(stampsOf(htmlOf(frameId))).toEqual([' data-left="75" data-by="Codex"', '75'])
  })

  it('a slider that changes kind and holds another value is the agent’s', async () => {
    const frameId = saved(page(water(60, LEFT)))
    const season = '<style data-doop-slider="Water" data-kind="switch" data-set-by="noe-id">:root{--water:on}</style>'
    await mcp('set_frame_html', { frame_id: frameId, html: page(season) })
    expect(htmlOf(frameId)).toContain('data-kind="switch" data-left="on" data-by="Codex">')
  })
})

describe('the name of the agent', () => {
  const evil = '"><script>'
  it.each(WRITERS.filter(([name]) => !name.includes('Diazo')).map(([name]) => name))(
    '%s writes "><script> as text',
    async (name) => {
      const frame_id = saved(page(water(60, LEFT)))
      const html = page(water(75))
      if (name === 'set_frame_html') await mcp(name, { frame_id, html }, evil)
      if (name === 'edit_frame_html') await mcp(name, { frame_id, old_str: '--water:60', new_str: '--water:75' }, evil)
      if (name === 'append_frame_html') await mcp(name, { frame_id, html_chunk: html, start: true, done: true }, evil)
      expect(stampsOf(htmlOf(frame_id)) ?? htmlOf(frame_id)).toEqual([
        ' data-left="75" data-by="&quot;&gt;&lt;script&gt;"',
        '75',
      ])
      expect(htmlOf(frame_id)).not.toContain('<script>')
    },
  )

  it('create_frame, and each tool of Diazo’s agent, write it as text too', async () => {
    const signed = 'data-by="&quot;&gt;&lt;script&gt;"'
    await mcp('create_frame', { canvas_id: canvasId, name: 'A', html: page(water(20)) }, evil)
    expect(htmlOf(newest())).toContain(signed)
    const frame_id = newest()
    await resident([['edit_frame_html', { frame_id, find: '--water:20', replace: '--water:21' }]], evil)
    await resident([['set_frame_html', { frame_id, html: page(water(22)) }]], evil)
    await resident([['create_frame', { name: 'B', width: 800, height: 600, html: page(water(30)) }]], evil)
    for (const id of [frame_id, newest()]) {
      expect(htmlOf(id)).toContain(signed)
      expect(htmlOf(id)).not.toContain('<script>')
    }
  })

  it.each([
    ['at 60 characters', 'n'.repeat(80), 'n'.repeat(60)],
    ['after an entity, whole', `${'n'.repeat(59)}&&`, `${'n'.repeat(59)}&amp;`],
    ['before a character that does not fit whole', `${'n'.repeat(58)}👩‍🚀!`, 'n'.repeat(58)],
    ['on one line', 'Claude\r\nCode\u0000', 'Claude Code'],
  ])('is cut %s', async (_, name, written) => {
    await mcp('create_frame', { canvas_id: canvasId, name: 'A', html: page(water(20)) }, name)
    expect(/data-by="([^"]*)"/.exec(htmlOf(newest()))?.[1]).toBe(written)
  })
})

describe('a drawing that comes in pieces', () => {
  const append = (frame_id: string, html_chunk: string, more: object = {}, agent = 'Codex') =>
    mcp('append_frame_html', { frame_id, html_chunk, ...more }, agent)
  const begin = (frameId: string) => append(frameId, '<!doctype html><html><head><title>L</title>', { start: true })
  const kept = [SET, '60']
  const idle = () => actions.expireIdleStreams(Date.now() + 60_000)

  /* four ends, each with the value that Noé had set, then with a new one */
  const ENDS: [string, (frameId: string, slider: string) => Promise<unknown>, string][] = [
    ['its last piece', (id, slider) => append(id, `${slider}</head><body>x</body></html>`, { done: true }), 'Codex'],
    [
      'an agent that goes quiet',
      async (id, slider) => {
        await append(id, slider)
        idle()
      },
      'Codex',
    ],
    ['a set_frame_html', (id, slider) => mcp('set_frame_html', { frame_id: id, html: page(slider) }, 'Other'), 'Other'],
    ['another stream', (id, slider) => append(id, page(slider), { start: true, done: true }, 'Other'), 'Other'],
  ]
  it.each(ENDS)('%s: the same value keeps who had set it', async (_, end) => {
    const frameId = saved(page(water(60, SET)))
    await begin(frameId)
    expect(htmlOf(frameId)).not.toContain('--water')
    await end(frameId, water(60, FALSE))
    expect(stampsOf(htmlOf(frameId))?.[1]).toBe('60')
    for (const stamp of SET.trim().split(/ (?=data)/)) expect(htmlOf(frameId)).toContain(stamp)
    expect(htmlOf(frameId)).not.toMatch(/Nobody|ghost-id|"99"/)
  })
  it.each(ENDS)('%s: a new value takes it off', async (_, end, by) => {
    const frameId = saved(page(water(60, LEFT)))
    await begin(frameId)
    await end(frameId, water(75, FALSE))
    expect(stampsOf(htmlOf(frameId))).toEqual([` data-left="75" data-by="${by}"`, '75'])
  })

  it('goes on after a long silence as the same drawing, and a move of the frame ends that', async () => {
    const frameId = saved(page(water(60, SET)))
    await begin(frameId)
    idle()
    await append(frameId, `${water(60)}</head><body>x</body></html>`, { done: true })
    expect(stampsOf(htmlOf(frameId))).toEqual(kept)

    const other = saved(page(water(60, SET)))
    await begin(other)
    idle()
    actions.updateFrame(other, { html: page('') }, ana)
    await append(other, water(60), { done: true })
    expect(stampsOf(htmlOf(other))).toEqual([' data-left="60" data-by="Codex"', '60'])
  })

  it('is forgotten an hour after it went quiet, or once the frame has changed', async () => {
    const start = Date.now()
    const agents = [' data-left="60" data-by="Codex"', '60']
    const left = saved(page(water(60, LEFT)))
    await begin(left)
    actions.expireIdleStreams(start + 60_000)
    actions.expireIdleStreams(start + 60_000 + 59 * 60_000)
    const late = saved(page(water(60, LEFT)))
    await begin(late)
    actions.expireIdleStreams(start + 60_000 + 61 * 60_000)
    await append(left, water(60), { done: true })
    expect(stampsOf(htmlOf(left))).toEqual(agents)
    await append(late, water(60), { done: true })
    expect(stampsOf(htmlOf(late))).toEqual([LEFT, '60'])

    /* the frame is moved, the next look forgets it: its old time put back does not bring it back */
    const moved = saved(page(water(60, LEFT)))
    await begin(moved)
    idle()
    const { updatedAt } = store.getFrame(moved)!
    store.getFrame(moved)!.updatedAt = updatedAt + 1
    idle()
    store.getFrame(moved)!.updatedAt = updatedAt
    await append(moved, water(60), { done: true })
    expect(stampsOf(htmlOf(moved))).toEqual(agents)
  })

  /* a drawing that was cut by a silence and begun again is held against the last one that was finished */
  const AGAIN: [string, (frameId: string, html: string) => Promise<string[]>][] = [
    ['start and done at once', (id, html) => append(id, html, { start: true, done: true }, 'Other')],
    [
      'start, then the rest',
      async (id, html) => {
        await begin(id)
        return append(id, html.slice(html.indexOf('</title>')), { done: true })
      },
    ],
    ['set_frame_html', (id, html) => mcp('set_frame_html', { frame_id: id, html }, 'Other')],
  ]
  const whole = (head: string) => page(`<title>L</title>${head}`)

  it.each(AGAIN)('cut, then begun again with %s: who had set the value and the mark stay', async (_, again) => {
    const frameId = saved(page(water(60, SET)))
    await begin(frameId)
    idle()
    await again(frameId, whole(water(60, FALSE)))
    for (const stamp of SET.trim().split(/ (?=data)/)) expect(htmlOf(frameId)).toContain(stamp)
    expect(htmlOf(frameId)).not.toMatch(/Nobody|ghost-id|"99"/)
  })

  it.each(AGAIN)('cut in a new frame, then begun again with %s: it is still new', async (_, again) => {
    const frameId = saved('')
    await begin(frameId)
    idle()
    const said = await again(frameId, whole(''))
    expect(said.join('\n')).toContain('this new frame has none')
  })

  it('what an agent left in a piece stays its own when another one ends the drawing', async () => {
    const frameId = saved('')
    await append(frameId, `<!doctype html><html><head>${water(75)}`, { start: true })
    await append(frameId, '</head><body>x</body></html>', { done: true }, 'Other')
    expect(stampsOf(htmlOf(frameId))).toEqual([' data-left="75" data-by="Codex"', '75'])
  })

  it('a person who takes over in the middle stamps nothing', async () => {
    const frameId = saved(page(water(60, SET)))
    await begin(frameId)
    actions.updateFrame(frameId, { html: page(water(80, FALSE)) }, ana)
    expect(stampsOf(htmlOf(frameId))).toEqual([FALSE, '80'])
  })
})

describe('what stamps nothing', () => {
  it('a person who pastes, saves or sends pieces', () => {
    const frameId = saved(page(water(60)))
    expect(stampsOf(htmlOf(frameId))).toEqual(['', '60'])
    actions.updateFrame(frameId, { html: page(water(70, SET)) }, ana)
    expect(stampsOf(htmlOf(frameId))).toEqual([SET, '70'])
    actions.appendFrameHtml(frameId, page(water(80)), ana, { start: true, done: true })
    expect(stampsOf(htmlOf(frameId))).toEqual(['', '80'])
  })

  it('an older version that an agent puts back, in a frame that is there or not', async () => {
    const frameId = saved(page(water(60, SET)))
    actions.updateFrame(frameId, { html: page('') }, ana)
    const old = [...versions.values()].find((v) => (v as FrameVersion).frameId === frameId) as FrameVersion
    await mcp('restore_frame_version', { frame_id: frameId, version_id: old.id })
    expect(stampsOf(htmlOf(frameId))).toEqual([SET, '60'])

    const { name, pageId, x, y, width, height } = store.getFrame(frameId)!
    actions.deleteFrame(frameId, ana, { keepHistory: true })
    const agent = actions.resolveActor({ name: 'Codex', kind: 'agent' })
    const removed = { name, pageId, x, y, width, height, versionId: old.id }
    await actions.bringBackFrame(frameId, old.id, removed as never, agent)
    expect(stampsOf(htmlOf(frameId))).toEqual([SET, '60'])
  })

  it('a canvas that an agent copies', async () => {
    const frameId = saved(page(water(60, SET)))
    const [said] = await mcp('duplicate_canvas', { canvas_id: canvasId })
    const copy = store.getCanvas((JSON.parse(said!) as { id: string }).id)!
    expect(copy.frames[0]!.id).not.toBe(frameId)
    expect(stampsOf(copy.frames[0]!.html)).toEqual([SET, '60'])
  })

  it('a component that an agent changes, in the frames that use it', async () => {
    const [made] = await mcp('create_component', {
      canvas_id: canvasId,
      name: 'Badge',
      html: '<b class="badge">New</b>',
      css: '.badge{color:red}',
    })
    expect(made).toContain('Badge')
    const frameId = saved(page(water(60, SET), '<doop-use component="Badge"></doop-use>'))
    await mcp('update_component', { canvas_id: canvasId, component: 'Badge', css: '.badge{color:blue}' })
    expect(htmlOf(frameId)).toContain('color:blue')
    expect(stampsOf(htmlOf(frameId))).toEqual([SET, '60'])
  })
})
