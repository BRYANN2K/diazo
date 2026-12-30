import { readdirSync, readFileSync, statSync } from 'node:fs'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { guardSliders, type AgentWrite } from '../server/sliderGuard.ts'
import { MAX_SLIDERS, readSliders, slidersAdded, withoutSetBy, withoutSliderMarks } from '../shared/sliders.ts'
import type { Actor, FrameVersion } from '../shared/types.ts'

const versions = vi.hoisted(() => new Map<string, unknown>())
const activity = vi.hoisted(() => [] as unknown[])
vi.mock('../server/db/persist.ts', () => ({
  saveCanvas: () => {},
  saveCanvasCopy: async () => {},
  saveFrame: () => {},
  saveFrameNow: async () => {},
  saveReview: () => {},
  saveDecision: () => {},
  saveActivity: (line: unknown) => void activity.push(line),
  saveTask: () => {},
  saveComponent: () => {},
  saveToken: () => {},
  deleteComponent: () => {},
  deleteFrame: () => {},
  saveComment: () => {},
  saveCommentNow: async () => {},
  saveFrameVersion: (version: { id: string }) => void versions.set(version.id, version),
  getFrameVersion: async (_frameId: string, id: string) => versions.get(id),
}))
vi.mock('../server/canvasPeople.ts', async (original) => ({
  ...(await original<object>()),
  mentionablePeople: async () => [{ id: 'noe-id', name: 'Noé' }],
}))
const told = vi.hoisted(() => [] as unknown[])
vi.mock('../server/runs.ts', async (original) => ({
  ...(await original<object>()),
  slidersPut: (runId: string, put: object) => void told.push({ runId, ...put }),
}))
const events = vi.hoisted(() => [] as string[])
vi.mock('../server/events.ts', async (original) => ({
  ...(await original<object>()),
  emitCanvasEvent: (_canvas: string, event: { type: string }) => void events.push(event.type),
}))

const actions = await import('../server/actions.ts')
const { actingFor } = await import('../server/externalRuns.ts')
const { buildMcpServer } = await import('../server/mcp.ts')
const { execTool } = await import('../server/resident.ts')
const { takeIdea } = await import('../server/ideaChoice.ts')
const { answerTo } = await import('../server/sliderAnswers.ts')
const { store } = await import('../server/store.ts')

/**
 * A value that a person set stays, whatever an agent writes, through every way there is to write a frame. When
 * the agent has a reason, its question waits beside the value.
 */

const OWNER = 'owner-1'
const noe: Actor = { name: 'Noé', kind: 'user', color: '#2743ee' }
const ana: Actor = { name: 'Ana', kind: 'user', color: '#2743ee' }

const NUMBER = 'data-min="5" data-max="21" data-step="0.25" data-unit="time"'
interface Written {
  name?: string
  variable?: string
  shape?: string
  attrs?: string
}
const time = (
  value: string | number,
  { name = 'Time', variable = '--time', shape = NUMBER, attrs = '' }: Written = {},
) => `<style data-doop-slider="${name}" ${shape}${attrs}>:root{${variable}:${value}}</style>`
/** 18:45, set by Noé where Claude Code had left 13:00. */
const SET = ' data-left="13" data-by="Claude Code" data-set-by="noe-id"'
const why = (reason: string) => ` data-why="${reason}"`
const page = (head: string, body = '<i class="sun"></i>', css = '.sun{left:calc(var(--time) * 1px)}') =>
  `<!doctype html><html><head>${head}<style>${css}</style></head><body>${body}<p>Boats leave at ten from the old pier.</p></body></html>`
const MINE = page(time(18.75, { attrs: SET }))
const sliderOf = (html: string, variable = '--time') =>
  readSliders(html).sliders.find((slider) => slider.variable === variable)

describe('what the agent wrote, and what is kept', () => {
  const guard = (written: string, more: Partial<AgentWrite> = {}) =>
    guardSliders(written, { finished: MINE, now: MINE, agent: 'Codex', at: 1000, ...more })

  it('another value without a reason: the value stays, and nothing is asked', () => {
    const { html, held } = guard(page(time(16), '<b>Winter</b>'))
    expect(html).toBe(page(time(18.75, { attrs: SET }), '<b>Winter</b>'))
    expect(held).toMatchObject([
      { name: 'Time', shown: '18:45', setBy: 'noe-id', wish: { shown: '16:00', end: 'unasked' } },
    ])
  })

  it('another value with a reason: it waits beside the value, with the agent’s name', () => {
    const { html, held } = guard(page(time(16, { attrs: why('Winter looks better at 16:00.') })))
    expect(sliderOf(html)).toMatchObject({
      text: '18.75',
      left: '13',
      by: 'Claude Code',
      setBy: 'noe-id',
      ask: { text: '16', why: 'Winter looks better at 16:00.', by: 'Codex', at: 1000 },
    })
    expect(held[0]!.wish).toEqual({ shown: '16:00', end: 'waits' })
    expect(html).not.toContain('data-why')
  })

  it('the same value, written in another way: nothing was held back', () => {
    const { html, held } = guard(page(time('18.750')))
    expect(sliderOf(html)).toMatchObject({ text: '18.750', setBy: 'noe-id' })
    expect(held).toEqual([])
  })

  it('left out while the frame reads it: it is back, after the last <style>', () => {
    const { html, held } = guard(page(''))
    expect(sliderOf(html)).toMatchObject({ text: '18.75', left: '13', by: 'Claude Code', setBy: 'noe-id' })
    expect(html.lastIndexOf('<style')).toBe(html.indexOf('<style data-doop-slider'))
    expect(held).toMatchObject([{ back: 'left-out', variable: '--time' }])
  })

  it('left out where nothing reads it, or where the drawing has its value: it goes', () => {
    for (const css of ['.sun{left:18px}', '/* var(--time) */', ':root{--time:12}'])
      expect(guard(page('', '', css === '/* var(--time) */' ? '<!-- var(--time) -->' : css))).toMatchObject({
        held: [],
      })
    expect(guard(page('', '', '.sun{left:18px}')).html).toBe(page('', '', '.sun{left:18px}'))
  })

  it.each([
    ['another variable that reads it', '.a{left:var(--sky)} body{--sky:calc(var(--time) * 2)}'],
    ['a style() query', '@container style(--time: 16) { .a{color:red} }'],
  ])('left out while %s reads it: it is back', (_, css) => {
    expect(sliderOf(guard(page('', '', css)).html)?.text).toBe('18.75')
  })

  it('left out while a script reads it: it is back', () => {
    const script = `<script>getComputedStyle(document.documentElement).getPropertyValue('--time')</script>`
    expect(sliderOf(guard(page('', script, '')).html)?.text).toBe('18.75')
  })

  it.each([
    ['another name, the same variable', { name: 'Hour' }, '--time'],
    ['another variable, the same name', { variable: '--hour' }, '--hour'],
  ])('%s: it is the same slider', (_, written, variable) => {
    const { html, held } = guard(page(time(16, written)))
    expect(readSliders(html).sliders).toHaveLength(1)
    expect(sliderOf(html, variable)).toMatchObject({ text: '18.75', left: '13', setBy: 'noe-id' })
    expect(held).toHaveLength(1)
  })

  it('another name and another variable: a slider of the agent, and the first one is left out', () => {
    const { html } = guard(page(time(16, { name: 'Hour', variable: '--hour' })))
    expect(sliderOf(html, '--hour')).toMatchObject({ text: '16', by: 'Codex', setBy: null })
    expect(sliderOf(html)).toMatchObject({ text: '18.75', setBy: 'noe-id' })
  })

  it('two sliders whose variables were exchanged go by their names', () => {
    const water = (value: number, variable = '--water', attrs = '') => time(value, { name: 'Water', variable, attrs })
    const finished = page(time(18.75, { attrs: SET }) + water(9, '--water', SET))
    const { html } = guard(page(time(16, { variable: '--water' }) + water(6, '--time')), { finished, now: finished })
    expect(sliderOf(html, '--water')).toMatchObject({ name: 'Time', text: '18.75' })
    expect(sliderOf(html)).toMatchObject({ name: 'Water', text: '9' })
  })

  it('a slider of the agent that has the same name is not taken for it', () => {
    const others = time(7, { variable: '--dawn', attrs: ' data-left="7" data-by="Codex"' })
    const finished = page(time(18.75, { attrs: SET }) + others)
    const { html } = guard(page(time(7, { variable: '--dawn' })), { finished, now: finished })
    expect(sliderOf(html, '--dawn')).toMatchObject({ text: '7', setBy: null })
    expect(sliderOf(html)).toMatchObject({ text: '18.75', setBy: 'noe-id' })
  })

  it('another kind, which cannot hold the value: the whole slider stays as it was', () => {
    const { html, held } = guard(page(time('on', { shape: 'data-kind="switch"' })))
    expect(html).toBe(MINE)
    expect(held).toMatchObject([{ back: 'other-shape', wish: { shown: 'on', end: 'unfit' } }])
  })

  const season = (value: string, options: string, attrs = '') =>
    time(value, { name: 'Season', variable: '--time', shape: `data-kind="choice" data-options="${options}"`, attrs })

  it('options without the value: the slider stays whole. Options with it go in', () => {
    const finished = page(season('winter', 'Summer,Winter', ' data-set-by="noe-id"'))
    const more = { finished, now: finished }
    expect(guard(page(season('summer', 'Summer,Autumn', why('Warmer'))), more).html).toContain(
      'data-options="Summer,Winter"',
    )
    const wider = guard(page(season('autumn', 'Autumn,Winter', why('Warmer'))), more)
    expect(sliderOf(wider.html)).toMatchObject({
      options: ['Autumn', 'Winter'],
      text: 'winter',
      ask: { text: 'autumn' },
    })
  })

  it('new ends and a new step go in, and a number out of them keeps its value', () => {
    const { html, held } = guard(
      page(time(8, { shape: 'data-min="0" data-max="12" data-step="1"', attrs: why('Dawn') })),
    )
    expect(sliderOf(html)).toMatchObject({ min: 0, max: 12, step: 1, text: '18.75', left: '13', ask: { text: '8' } })
    expect(held).toHaveLength(1)
  })

  it('a wish out of the ends is no question, and the answer says so', () => {
    const { html, held } = guard(page(time(40, { attrs: why('Night') })))
    expect(sliderOf(html)?.ask).toBeUndefined()
    expect(held[0]!.wish).toEqual({ shown: '40:00', end: 'unfit' })
  })

  it('what the agent wrote in the marks of Diazo counts for nothing', () => {
    const lies =
      ' data-set-by="ghost" data-ask="6" data-ask-why="x" data-ask-by="Ghost" data-ask-at="5" data-refused="7"'
    const same = guard(page(time(18.75, { attrs: lies }))).html
    expect(sliderOf(same)).toEqual(sliderOf(MINE))
    expect(same).not.toMatch(/ghost|data-(?:ask|refused)/i)
    const added = guard(
      page(
        time(18.75) +
          time(3, { name: 'New', variable: '--new', shape: 'data-min="0" data-max="9" data-step="1"', attrs: lies }),
      ),
    )
    expect(added.html).toContain('data-step="1" data-left="3" data-by="Codex">:root{--new:3}')
    /* a second one of the same name does not come to life when the first one goes */
    expect(sliderOf(guard(page(time(16, { attrs: lies + lies }))).html)).toEqual(sliderOf(MINE))
  })

  it('a :root further down does not win: the slider goes after it', () => {
    const written = page(time(18.75), '', ':root{--time:16} .sun{left:var(--time)}')
    const { html, held } = guard(written)
    expect(html.indexOf('data-doop-slider')).toBeGreaterThan(html.indexOf(':root{--time:16}'))
    expect(held).toMatchObject([{ isOverRoot: true }])
  })

  it.each([
    ['on the element', page(time(18.75), '<i class="sun" style="--time: 16"></i>')],
    ['on body', page(time(18.75), '', 'body{--time:16} .sun{left:var(--time)}')],
    ['with !important', page(time(18.75), '', ':root{--time:16 !important} .sun{left:var(--time)}')],
  ])('a value set again %s hides it: the value stays, and the agent is told', (_, written) => {
    const { html, held } = guard(written)
    expect(sliderOf(html)).toMatchObject({ text: '18.75', setBy: 'noe-id' })
    expect(held).toMatchObject([{ isHidden: true }])
  })

  it('written twice: the last one is what the agent would like, and the value stays', () => {
    const { html } = guard(page(time(18.75) + time(16, { attrs: why('Dusk') })))
    expect(html.match(/--time:/g)).toHaveLength(1)
    expect(sliderOf(html)).toMatchObject({ text: '18.75', ask: { text: '16' } })
  })

  it('written broken: the slider is back in its place', () => {
    expect(guard(page('<style data-doop-slider="Time" data-min="5">:root{--time:16}</style>')).html).toBe(MINE)
  })

  it('goes out of an element that one may delete, and out of an SVG', () => {
    const inside = '<section><svg><style>.a{left:var(--time)}</style></svg><p>x</p></section>'
    const { html } = guard(`<!doctype html><html><head></head><body>${inside}</body></html>`)
    expect(html).toContain(`${inside}${time(18.75, { attrs: SET })}</body>`)
  })

  it('is the last of thirteen, so nobody has a row for it', () => {
    const twelve = Array.from({ length: 12 }, (_, at) => time(6, { name: `N${at}`, variable: `--n${at}` })).join('')
    expect(guard(page(twelve)).held).toMatchObject([{ hasNoRow: true }])
  })

  describe('the reason', () => {
    const asked = (reason: string) => sliderOf(guard(page(time(16, { attrs: why(reason) }))).html)?.ask?.why

    it.each([
      ['a </style>, a quote and a tag are text', '&lt;/style&gt;&lt;script&gt; &quot;x&quot;', '</style><script> "x"'],
      ['one line', 'One\nTwo\r\n  three', 'One Two three'],
      ['120 characters', 'x'.repeat(130), 'x'.repeat(120)],
      ['never an emoji cut in two', `${'x'.repeat(118)}👩‍🚀!`, 'x'.repeat(118)],
      ['nothing that turns the letters round', 'a\u202eb', 'ab'],
    ])('%s', (_, written, read) => expect(asked(written)).toBe(read))

    it('stays inside its tag', () => {
      const { html } = guard(page(time(16, { attrs: why('&lt;/style&gt;&lt;script&gt;alert(1)&lt;/script&gt;') })))
      expect(html).not.toMatch(/<script/)
      expect(html.match(/<\/style>/g)).toHaveLength(2)
    })

    it('empty is none', () => expect(asked('  ')).toBeUndefined())
  })

  describe('one question at a time', () => {
    const first = guard(page(time(16, { attrs: why('Dusk') }))).html
    const next = (written: string, more: Partial<AgentWrite> = {}) =>
      guard(written, { finished: first, now: first, at: 1000, ...more })

    it('the newest one waits, with a time of its own', () => {
      const { html } = next(page(time(8, { attrs: why('Dawn') })), { agent: 'Claude Code' })
      expect(sliderOf(html)?.ask).toEqual({ text: '8', why: 'Dawn', by: 'Claude Code', at: 1001 })
    })

    it('stays while an agent changes the rest, or asks the same again', () => {
      expect(sliderOf(next(page(time(18.75), '<b>Snow</b>')).html)?.ask).toMatchObject({ text: '16', at: 1000 })
      const same = next(page(time(16, { attrs: why('Dusk') })))
      expect(same.html).toBe(first)
      expect(same.held[0]!.wish?.end).toBe('waits')
    })

    it('a value that a person refused is not asked for again', () => {
      const refused = page(time(18.75, { attrs: `${SET} data-refused="16"` }))
      const again = guard(page(time(16, { attrs: why('Please') })), { finished: refused, now: refused })
      expect(again.html).toBe(refused)
      expect(again.held[0]!.wish).toEqual({ shown: '16:00', end: 'refused' })
      const other = guard(page(time(8, { attrs: why('Dawn') })), { finished: refused, now: refused })
      expect(sliderOf(other.html)?.ask?.text).toBe('8')
    })
  })
})

/* ---- through each way there is to write a frame ---- */

let client: Client
let canvasId: string

beforeEach(async () => {
  events.length = 0
  const server = buildMcpServer('Noé', OWNER)
  client = new Client({ name: 'slider-guard', version: '1.0.0' })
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
  const said = response.content.map((block) => block.text ?? '')
  expect(response.isError, said[0]).toBeFalsy()
  return said.join('\n')
}

async function resident(...calls: [string, Record<string, unknown>][]) {
  const state = {
    mutatedFrames: new Set<string>(),
    sourceFrames: new Set<string>(),
    verificationFrames: new Set<string>(),
    verifiedFrames: new Set<string>(),
    rewriteDrafts: new Map<string, string>(),
    vision: false,
    imagesGenerated: 0,
    repliedThreads: new Set<string>(),
    tokenWrites: 0,
    arrangeWrites: 0,
  }
  const actor = actions.resolveActor({ name: 'Diazo', kind: 'agent' })
  let said = ''
  for (const [tool, input] of calls) {
    const result = await execTool({ type: 'tool_use', id: 't1', name: tool, input }, canvasId, actor, state)
    said = typeof result.content === 'string' ? result.content : JSON.stringify(result.content)
    expect(result.is_error, said).toBeFalsy()
  }
  return said
}

/* what a person saved is in the store as it is */
const saved = (html = MINE) => actions.createFrame(canvasId, { name: 'Lake', html }, ana)!.id
const frameOf = (id: string) => store.getFrame(id)!
const htmlOf = (id: string) => frameOf(id).html
/** The same as an agent reads it, which is what it copies to edit. */
const readOf = (id: string) => withoutSetBy(htmlOf(id))
const headIn = (html: string) => html.slice(html.indexOf('<head>'), html.indexOf('</head>'))

type Write = (frameId: string, html: string) => Promise<string>
const inPieces: Write = async (frame_id, html) => {
  const middle = html.indexOf('</head>')
  const first = await mcp('append_frame_html', { frame_id, html_chunk: html.slice(0, middle), start: true })
  return first + (await mcp('append_frame_html', { frame_id, html_chunk: html.slice(middle), done: true }))
}
/** Each tool that writes the whole of a frame, or a part of it. */
const WRITERS: [string, Write][] = [
  ['set_frame_html', (frame_id, html) => mcp('set_frame_html', { frame_id, html })],
  [
    'edit_frame_html',
    (frame_id, html) => mcp('edit_frame_html', { frame_id, old_str: headIn(readOf(frame_id)), new_str: headIn(html) }),
  ],
  ['append_frame_html', inPieces],
  ['set_frame_html, Diazo', (frame_id, html) => resident(['set_frame_html', { frame_id, html }])],
  [
    'edit_frame_html, Diazo',
    (frame_id, html) =>
      resident(['edit_frame_html', { frame_id, find: headIn(readOf(frame_id)), replace: headIn(html) }]),
  ],
  [
    'commit_frame_rewrite, Diazo',
    (frame_id, html) =>
      resident(
        ['begin_frame_rewrite', { frame_id }],
        ['append_frame_rewrite', { frame_id, chunk: html }],
        ['commit_frame_rewrite', { frame_id }],
      ),
  ],
]

describe.each(WRITERS)('%s', (_, write) => {
  it('without a reason: the value stays, the rest goes in, and the answer says how to ask', async () => {
    const id = saved()
    const said = await write(id, page(time(16) + '<title>Winter</title>'))
    expect(sliderOf(htmlOf(id))).toMatchObject({ text: '18.75', left: '13', by: 'Claude Code', setBy: 'noe-id' })
    expect(htmlOf(id)).toContain('<title>Winter</title>')
    expect(sliderOf(htmlOf(id))?.ask).toBeUndefined()
    expect(said).toContain(
      'Time stays at 18:45, set by Noé. Your 16:00 did not go in: to ask for it, write it on the slider with data-why="your reason".',
    )
  })

  it('with a reason: the question waits, and the answer says so', async () => {
    const id = saved()
    const said = await write(id, page(time(16, { attrs: why('Winter looks better.') })))
    expect(sliderOf(htmlOf(id))).toMatchObject({ text: '18.75', ask: { text: '16', why: 'Winter looks better.' } })
    expect(said).toContain('Time stays at 18:45, set by Noé. Your 16:00 waits for an answer.')
    expect(said).not.toContain('noe-id')
  })

  it('left out: it is back, and the answer says how to take it out for good', async () => {
    const id = saved()
    const said = await write(id, page('<title>Winter</title>'))
    expect(sliderOf(htmlOf(id))).toMatchObject({ text: '18.75', setBy: 'noe-id' })
    expect(said).toContain('write its value where the frame reads it')
  })

  it('says nothing when nothing was held back', async () => {
    const id = saved()
    expect(await write(id, page(time(18.75) + '<title>Winter</title>'))).not.toMatch(/stays at|SLIDERS: Time/)
  })
})

describe('what the run is told that it added', () => {
  const added = (written: string, before = MINE) =>
    slidersAdded(before, guardSliders(written, { finished: before, now: before, agent: 'Codex', at: 1000 }).html)
  const more = (count: number) =>
    Array.from({ length: count }, (_, at) => time(9, { name: `S${at}`, variable: `--s${at}` })).join('')
  const birds = time(9, { name: 'Birds', variable: '--birds' })

  it.each([
    ['another value, which it did not get', time(16, { attrs: why('Dusk') })],
    ['another variable', time(18.75, { variable: '--hour' })],
    ['both', time(16, { variable: '--hour', attrs: why('Dusk') })],
    ['options that cannot hold it', time('dusk', { shape: 'data-kind="choice" data-options="Dusk,Dawn"' })],
    ['nothing, while the frame reads it', ''],
  ])('is the new slider, and not the one a person had set that it wrote with %s', (_what, written) => {
    expect(added(page(written))).toBeNull()
    expect(added(page(written + birds))).toEqual({ added: ['--birds'], skipped: [] })
  })

  it('is not that one either when it comes back past the twelfth', () => {
    const before = page(time(18.75, { attrs: SET }) + more(MAX_SLIDERS - 1))
    expect(added(page(more(MAX_SLIDERS - 1) + birds), before)).toEqual({ added: ['--birds'], skipped: [] })
  })

  it('is told for a drawing that nobody finished, once', () => {
    const id = saved()
    const codex = { ...actions.resolveActor({ name: 'Codex', kind: 'agent' }), runId: 'r1' }
    told.length = 0
    actions.appendFrameHtml(id, `<!doctype html><html><head>${time(18.75)}${birds}</head><body>`, codex, {
      start: true,
    })
    expect(told).toEqual([])
    actions.expireIdleStreams(Date.now() + 60_000)
    actions.expireIdleStreams(Date.now() + 60_000)
    expect(told).toEqual([{ runId: 'r1', frameId: id, added: ['--birds'], skipped: [] }])
  })
})

describe('a drawing that comes in pieces', () => {
  const START = '<!doctype html><html><head><title>L</title>'
  const append = (frame_id: string, html_chunk: string, more: object = {}, agent = 'Codex') =>
    mcp('append_frame_html', { frame_id, html_chunk, ...more }, agent)
  const goQuiet = () => actions.expireIdleStreams(Date.now() + 60_000)

  it('is compared with the frame from before it began', async () => {
    const id = saved()
    await append(id, START, { start: true })
    expect(sliderOf(htmlOf(id))).toBeUndefined()
    await append(id, time(16, { attrs: why('Dusk') }))
    expect(sliderOf(htmlOf(id))).toMatchObject({ text: '18.75', ask: { text: '16' } })
    await append(id, '<style>.sun{left:var(--time)}</style></head><body>x</body></html>', { done: true })
    expect(sliderOf(htmlOf(id))).toMatchObject({ text: '18.75', setBy: 'noe-id', ask: { text: '16' } })
  })

  it.each([
    ['set_frame_html', (id: string, html: string) => mcp('set_frame_html', { frame_id: id, html }, 'Other')],
    ['a stream', (id: string, html: string) => append(id, html, { start: true, done: true }, 'Other')],
  ])(
    'cut in the middle, it has its slider again; another agent that takes it up with %s keeps the value',
    async (_, take) => {
      const id = saved()
      await append(id, START, { start: true })
      goQuiet()
      expect(sliderOf(htmlOf(id))).toMatchObject({ text: '18.75', setBy: 'noe-id' })
      await take(id, page(time(16)))
      expect(sliderOf(htmlOf(id))).toMatchObject({ text: '18.75', left: '13', setBy: 'noe-id' })
    },
  )

  it('cut inside a tag, it goes on where it was', async () => {
    const id = saved()
    await append(id, `${START}<style>.sun{left:var(--ti`, { start: true })
    goQuiet()
    expect(sliderOf(htmlOf(id))?.text).toBe('18.75')
    await append(id, 'me)}</style></head><body>x</body></html>', { done: true })
    expect(htmlOf(id)).toContain('.sun{left:var(--time)}')
    expect(sliderOf(htmlOf(id))).toMatchObject({ text: '18.75', setBy: 'noe-id' })
  })

  it('stopped by set_frame_html in the middle, it keeps the value too', async () => {
    const id = saved()
    await append(id, START, { start: true })
    await mcp('set_frame_html', { frame_id: id, html: page(time(16)) }, 'Other')
    expect(sliderOf(htmlOf(id))).toMatchObject({ text: '18.75', setBy: 'noe-id' })
  })
})

describe('an older version', () => {
  /** A frame whose value of before was the agent's 16, and is Noé's 18:45 since. */
  async function moved() {
    const id = saved(page(time(16, { attrs: ' data-left="16" data-by="Codex"' }), '<b>Old</b>'))
    actions.updateFrame(id, { html: page(time(18.75, { attrs: SET }), '<b>New</b>') }, noe)
    const version = [...versions.values()].find((one) => (one as FrameVersion).frameId === id) as FrameVersion
    return { id, version_id: version.id }
  }

  it('that an agent puts back leaves the value', async () => {
    const { id, version_id } = await moved()
    const said = await mcp('restore_frame_version', { frame_id: id, version_id })
    expect(htmlOf(id)).toContain('<b>Old</b>')
    expect(sliderOf(htmlOf(id))).toMatchObject({ text: '18.75', setBy: 'noe-id' })
    expect(said).toContain('Time stays at 18:45, set by Noé.')
  })

  it('that a person puts back has the value it had', async () => {
    const { id, version_id } = await moved()
    await actions.restoreFrameVersion(id, version_id, noe)
    expect(sliderOf(htmlOf(id))).toMatchObject({ text: '16', by: 'Codex', setBy: null })
  })

  it('with an old question does not bring it back', async () => {
    const id = saved()
    await mcp('set_frame_html', { frame_id: id, html: page(time(16, { attrs: why('Dusk') })) })
    const withQuestion = htmlOf(id)
    actions.updateFrame(id, { html: page(time(9, { attrs: SET })) }, noe)
    versions.set('v', { id: 'v', frameId: id, canvasId, html: withQuestion, width: 800, height: 600, savedBy: 'x' })
    await actions.restoreFrameVersion(id, 'v', noe)
    expect(sliderOf(htmlOf(id))).toMatchObject({ text: '18.75' })
    expect(sliderOf(htmlOf(id))?.ask).toBeUndefined()
  })
})

describe('the idea of an agent that a person takes', () => {
  it('leaves the value, also when the slider is written inside the thing that goes away', async () => {
    const slider = time(18.75, { attrs: SET })
    const id = saved(page('', `<div>${slider}<i class="sun"></i></div>`))
    const comment = (await actions.addElementComment(id, { selector: 'body > div', text: 'Two ideas' }, 'Ana', OWNER))!
    await mcp('get_review', { canvas_id: canvasId, claim: true, comment_ids: [comment.id], include_images: false })
    const ideas = ['A', 'B'].map((name) => `<div><i class="sun">${name}</i></div>`)
    await mcp('reply_to_comment', { canvas_id: canvasId, comment_id: comment.id, text: 'A or B.', ideas })
    const question = actions.commentThread(actions.findComment(comment.id)!).at(-1)!.id
    const by = { id: OWNER, name: 'Ana' }
    expect(await takeIdea({ commentId: comment.id, question, name: 'A', by })).toHaveProperty('solved')
    expect(htmlOf(id)).toContain('<i class="sun">A</i>')
    expect(sliderOf(htmlOf(id))).toMatchObject({ text: '18.75', left: '13', by: 'Claude Code', setBy: 'noe-id' })
  })
})

/** Everything on the server that writes the HTML of a frame, by file: how many calls, and why the values are
 *  safe there. A new way in fails this test until it is in the list, and in one of the tests above. */
const WAYS: Record<string, [Record<string, number>, string]> = {
  'server/actions.ts': [
    { updateFrame: 15, applyFrameVersion: 1, createFrame: 3 },
    'the door itself, also for the idea that a person takes, and what never changes a value: components, tokens, fonts, ids, places',
  ],
  'server/tools/frames.ts': [{ createFrame: 2, updateFrame: 4, updateFrameMeta: 2 }, 'the door'],
  'server/mcp.ts': [{ createFrame: 1, appendFrameHtml: 1, restoreFrameVersion: 1 }, 'the door'],
  'server/resident.ts': [{ updateFrame: 1 }, 'the door'],
  'server/componentActions.ts': [{ updateFrame: 8, createFrame: 1 }, 'the door'],
  'server/motionProTools.ts': [{ updateFrame: 1 }, 'the door'],
  'server/librarySnapshot.ts': [{ annotateFrame: 1, updateFrame: 1 }, 'the door, and ids alone'],
  'server/libraryImport.ts': [{ createFrame: 1, annotateFrame: 1, updateFrame: 1, updateFrameMeta: 1 }, 'the door'],
  'server/built.ts': [{ updateFrame: 1, createFrame: 1 }, 'the door'],
  'server/githubRecon.ts': [{ createFrame: 1, updateFrame: 1 }, 'the door'],
  'server/duels.ts': [{ createFrame: 1, updateFrame: 2 }, 'the door'],
  'server/pageTools.ts': [{ updateFrame: 1 }, 'a place, a name or a size: no HTML'],
  'server/placeImage.ts': [{ createFrame: 1 }, 'a new frame'],
  'server/webpageImport.ts': [{ createFrame: 1 }, 'a new frame'],
  'server/libraryCurationApply.ts': [{ createFrame: 1 }, 'a copy in a new library'],
  'server/meta.ts': [{ createFrame: 1 }, 'a new frame'],
  'server/seed.ts': [{ createFrame: 2 }, 'a new canvas'],
  'server/demo.ts': [{ createFrame: 1, appendFrameHtml: 1 }, 'the door'],
  'server/ingest.ts': [{ updateFrame: 1, createFrame: 1 }, 'a person: their own site sends the page'],
  'server/runReplay.ts': [{ applyFrameVersion: 1 }, 'a person takes a run back'],
  'server/putBack.ts': [{ applyFrameVersion: 1 }, 'a person puts back the page a comment changed'],
  'server/index.ts': [
    { createFrame: 2, recreateFrame: 1, updateFrame: 1, appendFrameHtml: 1, restoreFrameVersion: 1, bringBackFrame: 1 },
    'a person',
  ],
  'server/store.ts': [{ createFrame: 1, updateFrame: 1 }, 'what the door writes to'],
}

it('is every way there is to write a frame', () => {
  const call =
    /(?<!function )(?<![\w'"`])(?:actions\.|store\.|this\.)?(createFrame|updateFrame|updateFrameMeta|appendFrameHtml|applyFrameVersion|restoreFrameVersion|annotateFrame|bringBackFrame|recreateFrame)\(/g
  const files = (folder: string): string[] =>
    readdirSync(folder).flatMap((name) => {
      const path = `${folder}/${name}`
      return statSync(path).isDirectory() ? files(path) : path.endsWith('.ts') ? [path] : []
    })
  const found = files('server').flatMap((path) => {
    const code = readFileSync(path, 'utf8')
      .replace(/\/\*[^]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '')
    const counts: Record<string, number> = {}
    for (const [, name] of code.matchAll(call)) counts[name!] = (counts[name!] ?? 0) + 1
    return Object.keys(counts).length ? [[path, counts] as const] : []
  })
  expect(Object.fromEntries(found)).toEqual(
    Object.fromEntries(Object.entries(WAYS).map(([path, [counts]]) => [path, counts])),
  )
})

describe('tools that write a frame through something else', () => {
  it('a component, a movement and a picture leave the value, and ask nothing', async () => {
    await mcp('create_component', {
      canvas_id: canvasId,
      name: 'Badge',
      html: '<b class="badge">New</b>',
      css: '.badge{color:red}',
    })
    const id = saved(page(time(18.75, { attrs: SET }), '<doop-use component="Badge"></doop-use>'))
    await mcp('update_component', { canvas_id: canvasId, component: 'Badge', css: '.badge{color:blue}' })
    expect(htmlOf(id)).toContain('color:blue')
    expect(sliderOf(htmlOf(id))).toMatchObject({ text: '18.75', left: '13', by: 'Claude Code', setBy: 'noe-id' })
  })

  it('a token of the canvas that has the variable of a slider left out does not win', async () => {
    store.setTokens(canvasId, [{ name: '--time', value: '7' }] as never, 'Noé' as never)
    const id = saved()
    await mcp('set_frame_html', { frame_id: id, html: page('') })
    expect(sliderOf(htmlOf(id))?.text).toBe('18.75')
    const at = htmlOf(id).indexOf('data-doop-slider="Time"')
    expect(at).toBeGreaterThan(htmlOf(id).lastIndexOf('--time:7'))
  })
})

describe('a question alone', () => {
  const ask = (id: string, value = 16) =>
    mcp('set_frame_html', { frame_id: id, html: page(time(value, { attrs: why('Dusk') })) })

  it('moves no approval, files no version, tells no webhook, and "changed by" stays', async () => {
    const id = saved()
    actions.setFrameApproval(id, true, { id: 'noe-id', name: 'Noé' })
    const [approval, count] = [{ ...frameOf(id).approval }, versions.size]
    const { updatedBy, updatedAt } = frameOf(id)
    const lines = activity.length
    events.length = 0
    await ask(id)
    expect(sliderOf(htmlOf(id))?.ask).toMatchObject({ text: '16' })
    expect(frameOf(id)).toMatchObject({ approval, updatedBy, updatedAt: updatedAt + 1 })
    expect([versions.size, events, activity.length]).toEqual([count, [], lines])
  })

  it('nor does a value held back without a reason', async () => {
    const id = saved()
    const { updatedAt, updatedBy, html } = frameOf(id)
    await mcp('set_frame_html', { frame_id: id, html: page(time(16)) })
    expect(frameOf(id)).toMatchObject({ updatedAt, updatedBy, html })
  })

  it('with a change beside it, the change counts as always', async () => {
    const id = saved()
    actions.setFrameApproval(id, true, { id: 'noe-id', name: 'Noé' })
    await mcp('set_frame_html', { frame_id: id, html: page(time(16, { attrs: why('Dusk') }), '<b>Snow</b>') })
    expect(frameOf(id).approval?.reopened).toBe(true)
    expect(events.filter((type) => type === 'frame.updated')).toHaveLength(1)
  })

  it('stays in its frame: a copy, a copied page and an export have none', async () => {
    const id = saved()
    await ask(id)
    expect(sliderOf(actions.createFrame(canvasId, { name: 'B', html: htmlOf(id) }, noe)!.html)?.ask).toBeUndefined()
    const said = await mcp('duplicate_canvas', { canvas_id: canvasId })
    const copy = store.getCanvas((JSON.parse(/^\{[^]*?^\}/m.exec(said)![0]) as { id: string }).id)!
    for (const frame of copy.frames) expect(sliderOf(frame.html)).toMatchObject({ text: '18.75', setBy: 'noe-id' })
    expect(JSON.stringify(copy.frames)).not.toContain('data-ask')
    expect(withoutSliderMarks(htmlOf(id))).toContain('<style>:root{--time:18.75}</style>')
    expect(withoutSliderMarks(htmlOf(id))).not.toMatch(/data-(?!doop)/)
  })

  it('is told to another agent, without the marks', async () => {
    const id = saved()
    await ask(id)
    const read = JSON.parse(await mcp('get_frame', { frame_id: id }, 'Claude Code')) as {
      html: string
      sliders: string[]
    }
    expect(read.sliders).toEqual([
      'Time 18:45, from 5:00 to 21:00, set by Noé, ask before you move it. Codex asks for 16:00, and waits for an answer',
    ])
    expect(read.html).not.toMatch(/data-ask|data-set-by/)
  })
})

describe('the code of a comment on the thing that a slider moves', () => {
  /** What `get_review` gives of the one comment of this canvas. */
  async function codeOf(html: string, elementId: string) {
    const id = saved(html)
    await actions.addElementComment(id, { x: 1, y: 1, elementId, text: 'Softer' }, 'Noé', 'noe-id')
    const said = await mcp('get_review', { canvas_id: canvasId, include_images: false })
    expect(said).not.toMatch(/noe-id|data-(?:set-by|ask|refused)/)
    return { id, said, code: /^```html\n([^]*?)\n```$/m.exec(said)![1]! }
  }

  it('goes back into the frame as it is, and the value that a person set stays', async () => {
    const sun = '<i class="sun" data-doop-id="sun001" data-doop-grip="--time"></i>'
    const { id, code } = await codeOf(page(time(18.75, { attrs: SET }), sun), 'sun001')
    expect(code).toBe(sun)
    const warmer = code.replace('class="sun"', 'class="sun warm"')
    await mcp('edit_frame_html', { frame_id: id, old_str: code, new_str: warmer })
    expect(htmlOf(id)).toContain('class="sun warm" data-doop-id="sun001" data-doop-grip="--time"')
    expect(sliderOf(htmlOf(id))).toMatchObject({ text: '18.75', left: '13', setBy: 'noe-id' })
  })

  it('has the slider without its marks when the slider is written in the thing, and after it', async () => {
    const sky = `<div data-doop-id="sky001">${time(18.75, { attrs: SET })}<i class="sun"></i></div>`
    const pier = '<p data-doop-id="pier01">The old pier</p>'
    const { id, code } = await codeOf(page('', sky + pier), 'sky001')
    expect(code).toBe(sky.replace(' data-set-by="noe-id"', ''))
    const written = code.replace('18.75', '16').replace('class="sun"', 'class="sun warm"')
    await mcp('edit_frame_html', { frame_id: id, old_str: code, new_str: written })
    expect(htmlOf(id)).toContain('class="sun warm"')
    expect(sliderOf(htmlOf(id))).toMatchObject({ text: '18.75', setBy: 'noe-id' })
    expect((await codeOf(page('', sky + pier), 'pier01')).said).toContain(pier)
  })
})

it('a frame that is deleted and brought back has its values, who set them and what is asked', async () => {
  const id = saved()
  await mcp('set_frame_html', { frame_id: id, html: page(time(16, { attrs: why('Dusk') })) })
  const { html, name, width, height } = frameOf(id)
  expect(sliderOf(html)).toMatchObject({ text: '18.75', left: '13', setBy: 'noe-id', ask: { text: '16' } })
  actions.deleteFrame(id, noe)
  expect(actions.createFrame(canvasId, { name, html, width, height }, noe, { id })?.id).toBe(id)
  expect(htmlOf(id)).toBe(html)
  /* a revert that is taken back puts an older version there, and no old question */
  actions.deleteFrame(id, noe)
  actions.createFrame(canvasId, { name, html, width, height }, noe, { id, copyOf: html })
  expect(sliderOf(htmlOf(id))).toMatchObject({ text: '18.75', setBy: 'noe-id' })
  expect(sliderOf(htmlOf(id))?.ask).toBeUndefined()
})

describe('the answer', () => {
  async function asked(value = 16) {
    const id = saved()
    actions.setFrameApproval(id, true, { id: 'noe-id', name: 'Noé' })
    await mcp('set_frame_html', { frame_id: id, html: page(time(value, { attrs: why('Dusk') })) })
    return { id, at: sliderOf(htmlOf(id))!.ask!.at }
  }
  const answer = (id: string, at: number, move: boolean, by = noe) =>
    actions.answerSlider(frameOf(id), { variable: '--time', asked: at, move }, by)

  it('"Move it": the value is the agent’s that asked', async () => {
    const { id, at } = await asked()
    events.length = 0
    expect(answer(id, at, true)).toHaveProperty('frame')
    expect(htmlOf(id)).toBe(page(time(16, { attrs: ' data-left="16" data-by="Codex"' })))
    expect(frameOf(id).approval?.reopened).toBe(true)
    expect(events).toEqual(['frame.updated'])
  })

  it('"Keep mine": nothing one sees changes, the approval stays, and it is not asked again', async () => {
    const { id, at } = await asked()
    const { approval, updatedBy } = frameOf(id)
    events.length = 0
    answer(id, at, false)
    expect(sliderOf(htmlOf(id))).toMatchObject({ text: '18.75', left: '13', setBy: 'noe-id', refused: '16' })
    expect(sliderOf(htmlOf(id))?.ask).toBeUndefined()
    expect(frameOf(id)).toMatchObject({ approval, updatedBy })
    expect(events).toEqual([])
    const said = await mcp('set_frame_html', { frame_id: id, html: page(time(16, { attrs: why('Please') })) })
    expect(said).toContain('Your 16:00 was asked for already, and the answer was no.')
    /* until somebody changes this slider */
    actions.updateFrame(id, { html: htmlOf(id).replace('--time:18.75', '--time:12') }, ana)
    await mcp('set_frame_html', { frame_id: id, html: page(time(16, { attrs: why('Please') })) })
    expect(sliderOf(htmlOf(id))).toMatchObject({ text: '12', ask: { text: '16' } })
  })

  it('of two at once the first counts, and the other one can read it', async () => {
    const { id, at } = await asked()
    answer(id, at, false, noe)
    const after = htmlOf(id)
    expect(answer(id, at, true, ana)).toEqual({ refusal: 'over' })
    expect(htmlOf(id)).toBe(after)
    expect(answerTo(id, '--time', at)).toEqual({ how: 'kept', name: 'Noé', shown: '18:45' })
  })

  it('to an older question changes nothing', async () => {
    const { id, at } = await asked()
    await mcp('set_frame_html', { frame_id: id, html: page(time(8, { attrs: why('Dawn') })) })
    expect(answer(id, at, true)).toEqual({ refusal: 'over' })
    expect(sliderOf(htmlOf(id))).toMatchObject({ text: '18.75', ask: { text: '8' } })
  })

  it('is another value that somebody sets, also from a page opened before this update', async () => {
    const { id, at } = await asked()
    const old = htmlOf(id).replace('--time:18.75', '--time:10')
    actions.updateFrame(id, { html: old }, ana)
    expect(sliderOf(htmlOf(id))?.ask).toBeUndefined()
    expect(answerTo(id, '--time', at)).toEqual({ how: 'changed', name: 'Ana', shown: '10:00' })
  })

  it('is off in a locked frame, and while an agent draws', async () => {
    const { id, at } = await asked()
    actions.updateFrame(id, { locked: true }, noe)
    expect(answer(id, at, true)).toEqual({ refusal: 'locked' })
    actions.updateFrame(id, { locked: false }, noe)
    await mcp('append_frame_html', { frame_id: id, html_chunk: '<!doctype html>', start: true })
    expect(answer(id, at, true)).toEqual({ refusal: 'drawn' })
  })

  it('a person who saves the frame keeps the question, and cannot bring an old one', async () => {
    const { id, at } = await asked()
    const withQuestion = htmlOf(id)
    const text = withQuestion.replace('Boats', 'Ferries')
    actions.updateFrame(id, { html: text.replace(/ data-ask[^=]*="[^"]*"/g, '') }, ana)
    expect(sliderOf(htmlOf(id))?.ask?.at).toBe(at)
    answer(id, at, false)
    actions.updateFrame(id, { html: withQuestion }, ana)
    expect(sliderOf(htmlOf(id))?.ask).toBeUndefined()
    /* ⌘Z names the slider it gives back */
    actions.updateFrame(id, { html: withQuestion }, ana, { givenBack: ['--time'] })
    expect(sliderOf(htmlOf(id))?.ask?.at).toBe(at)
  })
})

describe('the command line', () => {
  const push = (frame_id: string, html: string) => mcp('set_frame_html', { frame_id, html }, 'Diazo CLI')

  it('is the hand of the person whose key it has', async () => {
    const mine = time(18.75, { attrs: SET })
    const water = (value: number, attrs = '') => time(value, { name: 'Water', variable: '--water', attrs })
    const id = saved(page(mine + water(9, ' data-left="9" data-by="Codex"')))
    await push(id, page(time(16) + water(9)))
    expect(sliderOf(htmlOf(id))).toMatchObject({ text: '16', left: '13', by: 'Claude Code', setBy: OWNER })
    expect(sliderOf(htmlOf(id), '--water')).toMatchObject({ text: '9', left: '9', by: 'Codex', setBy: null })
    /* back where the agent had left it, it is the agent's */
    await push(id, page(time(13) + water(9)))
    expect(sliderOf(htmlOf(id))).toMatchObject({ text: '13', setBy: null })
  })

  it('leaves who set a value that stays, with its question, and takes one out', async () => {
    const id = saved()
    await mcp('set_frame_html', { frame_id: id, html: page(time(16, { attrs: why('Dusk') })) })
    await push(id, page(time(18.75), '<b>Snow</b>'))
    expect(sliderOf(htmlOf(id))).toMatchObject({ setBy: 'noe-id', ask: { text: '16' } })
    await push(id, page(''))
    expect(sliderOf(htmlOf(id))).toBeUndefined()
  })

  it('without an account behind it, the name alone opens nothing', () => {
    const id = saved()
    const actor = actions.resolveActor({ name: 'Diazo CLI', kind: 'agent' })
    actions.updateFrame(id, { html: page(time(16)) }, actor)
    expect(sliderOf(htmlOf(id))?.text).toBe('18.75')
    actions.updateFrame(id, { html: page(time(16)) }, actingFor(actor, 'ana-id'))
    expect(sliderOf(htmlOf(id))).toMatchObject({ text: '16', setBy: 'ana-id' })
  })
})

it('twelve sliders held back are told in one line each', async () => {
  const names = Array.from({ length: 12 }, (_, at) => ({ name: `Slider ${at + 1}`, variable: `--s${at}` }))
  const all = (value: number, attrs = '') => names.map((one) => time(value, { ...one, attrs })).join('')
  const id = saved(page(all(18.75, SET)))
  const said = await mcp('set_frame_html', { frame_id: id, html: page(all(16, why('Dusk'))) })
  const lines = said.slice(said.indexOf('SLIDERS: Slider 1')).split('\n').slice(0, 12)
  expect(lines).toHaveLength(12)
  expect(lines.every((line) => line.includes('waits for an answer.'))).toBe(true)
  expect(lines.join('\n').length).toBeLessThan(1000)
})
