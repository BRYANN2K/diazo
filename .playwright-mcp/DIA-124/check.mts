/* Throwaway. An agent calls the motion tools on a demo that already runs, over MCP;
   what is saved is read back from the server, and each answer is held against
   docs/motion-api.md. Demo data only. */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { Client as Mcp } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

type Any = Record<string, any>
const { API, Client, DEMO_EMAIL, DEMO_PASSWORD } = await import(path.resolve('scripts/seed-demo.ts'))
let bad = 0
function check(what: string, got: unknown, wanted: unknown) {
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}

const maya = new Client()
await maya.json('POST', '/api/auth/sign-in/email', { email: DEMO_EMAIL, password: DEMO_PASSWORD })
const canvas: Any = await maya.json('POST', '/api/canvases', { name: 'Answers' })
const page_id = canvas.pages[0].id
const film = `/api/canvases/${canvas.id}/pages/${encodeURIComponent(page_id)}/composition`
const frame: Any = await maya.json('POST', `/api/canvases/${canvas.id}/frames`, {
  name: 'Shot', x: 0, y: 0, width: 1280, height: 720,
  html: '<body><h1 data-doop-id="title">Field notes</h1></body>',
})
const { secret }: Any = await maya.json('POST', '/api/agent-keys', { name: 'Tester' })
const agent = new Mcp({ name: 'tester', version: '1.0.0' })
await agent.connect(
  new StreamableHTTPClientTransport(new URL('/mcp', API), { requestInit: { headers: { Authorization: `Bearer ${secret}` } } }),
)

/** One tool call: what it says, and whether it is a refusal. */
async function call(name: string, args: Any) {
  const answer: Any = await agent.callTool({ name, arguments: { canvas_id: canvas.id, page_id, agent_name: 'Tester', ...args } })
  const text = answer.content.find((block: Any) => block.type === 'text').text as string
  return { refused: !!answer.isError, text: text.replace(/^Error: /, '') }
}
/** The same for a request of the app. */
async function ask(method: string, body?: Any, url = film) {
  const answer = await maya.req(url, { method, ...(body ? { body: JSON.stringify(body) } : {}) })
  const text = await answer.text()
  return { refused: !answer.ok, text: answer.ok ? text : (JSON.parse(text).error as string) }
}
const LENS = { id: 'lens', fx: 'radial-blur', params: { center: '0.5,0.5', amount: 0.25 } }
const body = (effects: Any[]) => ({
  duration: 6, fps: 30, width: 1280, height: 720,
  tracks: [{ id: 'cam', kind: 'camera', keyframes: [], effects }, { id: 'shots', kind: 'clip', clips: [{ id: 'one', start: 0, duration: 3, source: { type: 'frame', frameId: frame.id } }] }],
})
const reset = async () => {
  const put = await ask('PUT', body([LENS]))
  if (put.refused) throw new Error(put.text)
}
const saved = async () => ((await maya.json('GET', film)) as Any).composition
const stack = async () => (await saved()).tracks[0].effects as Any[]
const op = (more: Any) => ({ trackId: 'cam', ...more })

/* 1. fx in an op of set_composition */
const FX = 'update_effect does not change fx, and nothing of this call was saved. To change the type, give set_effects the whole list with the new fx under the same id. To change the rest, call again without fx.'
const tune = (more: Any) => op({ op: 'update_effect', effectId: 'lens', params: { amount: 0.9 }, ...more })
const DOORS: [string, (ops: Any[]) => Promise<{ refused: boolean; text: string }>][] = [
  ['set_composition', (ops) => call('set_composition', { ops })],
  ['the app, PATCH', (ops) => ask('PATCH', { ops })],
]
async function fxInAnOp() {
  await reset()
  const alone = await call('update_effect', { track_id: 'cam', effect_id: 'lens', fx: 'glow' })
  check('1. the tool update_effect with fx', [alone.refused, alone.text], [true, FX])
  for (const [door, send] of DOORS) {
    await reset()
    const before = JSON.stringify(await saved())
    const answer = await send([{ op: 'set_meta', duration: 9 }, tune({ fx: 'glow' }), op({ op: 'add_effect', effect: { id: 'new', fx: 'glow' } })])
    check(`1. ${door}: an op with fx is refused, and the answer names it`, [answer.refused, answer.text], [true, `op update_effect on lens: ${FX}`])
    check(`1. ${door}: nothing of the call is saved, not even the ops around it`, JSON.stringify(await saved()) === before, true)
    const without = await send([{ op: 'set_meta', duration: 9 }, tune({})])
    check(`1. ${door}: without fx it is saved`, [without.refused, (await saved()).duration, (await stack())[0]!.params.amount], [false, 9, 0.9])
  }
}

/* 2. a point with an empty part */
const WHY = 'radial-blur.center must be a point, [u, v] or "u,v", each in [0, 1]'
const WAYS: [string, (center: unknown) => Promise<{ refused: boolean; text: string }>, string][] = [
  ['add_effect', (center) => call('add_effect', { track_id: 'cam', id: 'new', fx: 'radial-blur', params: { center } }), 'new'],
  ['update_effect', (center) => call('update_effect', { track_id: 'cam', effect_id: 'lens', params: { center } }), 'lens'],
  ['set_effects', (center) => call('set_effects', { track_id: 'cam', effects: [{ ...LENS, params: { center } }] }), 'lens'],
  ['set_composition, a film', (center) => call('set_composition', { composition: body([{ ...LENS, params: { center } }]) }), 'lens'],
  ['set_composition, op add_effect', (center) => call('set_composition', { ops: [op({ op: 'add_effect', effect: { ...LENS, id: 'new', params: { center } } })] }), 'new'],
  ['set_composition, op update_effect', (center) => call('set_composition', { ops: [tune({ params: { center } })] }), 'lens'],
  ['the app, PUT', (center) => ask('PUT', body([{ ...LENS, params: { center } }])), 'lens'],
  ['the app, PATCH', (center) => ask('PATCH', { ops: [tune({ params: { center } })] }), 'lens'],
]
const EMPTY = [',', ' , ', '0.5,', ',0.5']
async function emptyPoints() {
  for (const [what, give, id] of WAYS) {
    await reset()
    const { revision } = await saved()
    for (const center of EMPTY) {
      const answer = await give(center)
      check(`2. ${what} refuses ${JSON.stringify(center)}`, [answer.refused, answer.refused ? answer.text : 'saved'], [true, WHY])
    }
    check(`2. ${what}: nothing of those is saved`, (await saved()).revision, revision)
    await reset()
    const { refused } = await give('0,0')
    check(`2. ${what} still takes "0,0"`, [refused, (await stack()).find((e) => e.id === id)?.params.center], [false, '0,0'])
  }
  await reset()
  for (const center of EMPTY) {
    const list = { track_id: 'cam', effects: [{ ...LENS, params: { center } }] }
    const { candidate } = JSON.parse((await call('check_scene', { pixels: false, candidate_stack: list })).text)
    check(`2. candidate_stack, ${JSON.stringify(center)}`, [candidate.would_save, candidate.refusals[0]?.error ?? null], [false, WHY])
  }
}

/* 3. docs/motion-api.md: the names in each answer it shows */
const doc = readFileSync('docs/motion-api.md', 'utf8')
/** The names of `{ a, b: [{c, d}], e? }`; those inside another are left out. */
function names(shape: string): string[] {
  let depth = 0
  let flat = ''
  for (const ch of shape) {
    if ('{['.includes(ch)) depth++
    if (depth === 0) flat += ch
    if (']}'.includes(ch)) depth--
  }
  return flat.split(',').map((part) => part.split(':')[0]!.trim()).filter(Boolean)
}
const shown = new Map([...doc.matchAll(/^\| `(\w+)` +\|.*?[^\\]\| [^`|]*`\{ (.+?) \}`/gm)].map((row) => [row[1]!, names(row[2]!)]))
/** Every name shown is in the answer (one with "?" may be out), and the answer has no other. */
function held(what: string, wanted: string[] | undefined, answer: Any) {
  const got = Object.keys(answer).filter((key) => key !== 'ok')
  const missing = (wanted ?? ['a row']).filter((name) => !name.endsWith('?') && !got.includes(name))
  const untold = got.filter((key) => !wanted?.some((name) => name.replace('?', '') === key))
  check(`3. ${what}`, { missing, untold }, { missing: [], untold: [] })
}
async function answers() {
  await maya.json('DELETE', film)
  const none = await call('get_composition', {})
  check('3. get_composition of a page with no film is refused', none.refused, true)
  await reset()
  /* a library of one item; its id has no point, which the source of a clip does not take */
  const kit = ((await maya.json('POST', '/api/canvases', { name: 'Kit' })) as Any).id
  await maya.json('POST', `/api/canvases/${kit}/frames`, {
    name: 'Mark', x: 0, y: 0, width: 200, height: 200, html: '<body><div data-doop-item="mark">Mark</div></body>',
  })
  await maya.json('POST', '/api/libraries', { canvasId: kit })
  let item = ''
  for (let i = 0; i < 40 && !item; i++) {
    item = ((await maya.json('GET', `/api/libraries/${kit}/items`)) as Any).hits[0]?.item.id ?? ''
    if (!item) await new Promise((next) => setTimeout(next, 250))
  }
  const on = { track_id: 'cam' }
  const CALLS: [string, Any][] = [
    ['get_composition', {}],
    ['set_composition', { ops: [{ op: 'set_meta', fps: 25 }] }],
    ['lint_motion', {}],
    ['insert_clip', { library_id: kit, item_id: item, start: 3, duration: 1 }],
    ['export_composition', {}],
    ['render_composition', {}],
    ['set_direction', { direction: { treatment: 'Calm' } }],
    ['get_direction', {}],
    ['list_motion_presets', {}],
    ['apply_camera_preset', { preset: 'push-in' }],
    ['apply_transition', { track_id: 'shots', clip_id: 'one', kind: 'dissolve', duration: 0.5 }],
    ['apply_text_animation', { frame_id: frame.id, element_id: 'title', preset: 'rise-blur' }],
    ['get_scene_snapshot', { times: [1] }],
    ['check_scene', { pixels: false, candidate_stack: { ...on, effects: [LENS] } }],
    ['critique_scene', { pixels: false }],
    ['list_motion_effects', {}],
    ['add_effect', { ...on, id: 'soft', fx: 'glow' }],
    ['update_effect', { ...on, effect_id: 'soft', enabled: false }],
    ['remove_effect', { ...on, effect_id: 'soft' }],
    ['set_effects', { ...on, effects: [LENS] }],
    ['apply_look', { look: 'noir' }],
    ['list_looks', {}],
    ['set_motion_blur', { shutter: 180 }],
    ['animate_storyboard', {}],
  ]
  check('3. every tool of the tables is called', [...shown.keys()].filter((name) => !CALLS.some(([tool]) => tool === name)), [])
  const told: Any = {}
  for (const [tool, args] of CALLS) {
    const answer = await call(tool, args)
    if (answer.refused && answer.text.includes('no renderer')) console.log(`--  3. ${tool}: this machine has no browser, not played`)
    else if (answer.refused) check(`3. ${tool} answers`, answer.text, 'an answer')
    else held(tool, shown.get(tool), (told[tool] = JSON.parse(answer.text)))
  }
  const inside = (tool: string, list: string) => names(doc.match(new RegExp(`^\\| \`${tool}\` .*${list}: \\[\\{(.+?)\\}\\]`, 'm'))?.[1] ?? '')
  held('animate_storyboard, a shot', inside('animate_storyboard', 'shots'), told.animate_storyboard.shots[0])
  if (told.get_scene_snapshot) held('get_scene_snapshot, a cell', inside('get_scene_snapshot', 'cells'), told.get_scene_snapshot.cells[0])
  const item2 = JSON.parse((await call('lint_motion', { library_id: kit, item_id: item })).text)
  held('lint_motion of an item', names(doc.match(/^\| `lint_motion`.*`\{ (library_id.+?) \}`/m)?.[1] ?? ''), item2)

  /* the requests of the app that the document gives an answer for */
  const rest = async (what: string, wanted: string[], method: string, sent?: Any, url = film) => {
    const answer = await ask(method, sent, url)
    if (answer.refused) return check(`3. ${what} answers`, answer.text, 'an answer')
    const data = JSON.parse(answer.text) as Any
    held(what, wanted, data)
    return data
  }
  await rest('GET composition', ['composition'], 'GET')
  await rest('PUT composition', ['composition'], 'PUT', body([LENS]))
  await rest('PATCH composition', ['composition'], 'PATCH', { ops: [{ op: 'set_meta', fps: 24 }] })
  const old = (await rest('GET versions', ['versions'], 'GET', undefined, `${film}/versions`))!.versions[0]
  held('a version', ['id', 'savedAt', 'savedBy', 'savedByKind', 'duration', 'trackCount', 'revision'], old)
  await rest('POST restore', ['composition'], 'POST', {}, `${film}/versions/${old.id}/restore`)
  await rest('GET export', ['files', 'tokens', 'notes'], 'GET', undefined, `${film}/export`)
  await rest('GET renders', ['jobs'], 'GET', undefined, `${film}/renders`)
  const { job } = (await rest('POST renders', ['job'], 'POST', { format: 'webm' }, `${film}/renders`))!
  await rest('GET a render', ['job'], 'GET', undefined, `/api/renders/${job.id}`)
  await rest('PATCH a render', ['job'], 'PATCH', { status: 'rendering' }, `/api/renders/${job.id}`)
  await rest('DELETE a render', ['job'], 'DELETE', undefined, `/api/renders/${job.id}`)
  check('3. DELETE composition', (await ask('DELETE')).text, '{"ok":true}')
}

for (const part of [fxInAnOp, emptyPoints, answers]) {
  try {
    await part()
  } catch (error) {
    bad++
    console.log(`NO  ${part.name} stopped:`, error)
  }
}
console.log(bad ? `${bad} wrong` : 'all right')
process.exit(bad ? 1 : 0)
