/* Throwaway. An agent tries lists of effects on a demo that already runs, over MCP,
   while Maya's canvas is open in a room. Demo data only. */
import path from 'node:path'
import { Client as Mcp } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import WebSocket from 'ws'

type Any = Record<string, any>
const { API, Client, DEMO_EMAIL, DEMO_PASSWORD } = await import(path.resolve('scripts/seed-demo.ts'))
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
let bad = 0
function check(what: string, got: unknown, wanted: unknown) {
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}

const maya = new Client()
await maya.json('POST', '/api/auth/sign-in/email', { email: DEMO_EMAIL, password: DEMO_PASSWORD })
const canvas: Any = await maya.json('POST', '/api/canvases', { name: 'Effects to try' })
const page_id = canvas.pages[0].id
const film = `/api/canvases/${canvas.id}/pages/${encodeURIComponent(page_id)}/composition`
const { secret }: Any = await maya.json('POST', '/api/agent-keys', { name: 'Tester' })
const agent = new Mcp({ name: 'tester', version: '1.0.0' })
await agent.connect(
  new StreamableHTTPClientTransport(new URL('/mcp', API), { requestInit: { headers: { Authorization: `Bearer ${secret}` } } }),
)

/** One tool call: what it says, and whether it is a refusal. */
async function call(name: string, args: Any) {
  const answer: Any = await agent.callTool({ name, arguments: { canvas_id: canvas.id, page_id, agent_name: 'Tester', ...args } })
  return { refused: !!answer.isError, text: answer.content[0].text as string }
}
const report = async (more: Any = {}) => JSON.parse((await call('check_scene', { pixels: false, ...more })).text) as Any
const tryList = async (effects: Any[], track_id = 'cam') =>
  (await report({ candidate_stack: { track_id, effects } })).candidate ?? { refusals: [{}], note: '(no candidate in the answer)' }
const save = (effects: Any[], track_id = 'cam') => call('set_effects', { track_id, effects })
const stack = async () => ((await maya.json('GET', film)) as Any).composition.tracks[0].effects ?? []
const put = (effects: Any[]) =>
  maya.json('PUT', film, {
    duration: 6, fps: 30, width: 1280, height: 720,
    tracks: [{ id: 'cam', kind: 'camera', keyframes: [], effects }, { id: 'title', kind: 'element', frameId: 'f1', elementId: 't' }],
  })

/** Everybody who opens the canvas: what the room says to them, and what they get on arrival. */
const heard: string[] = []
async function open(listen = false): Promise<Any> {
  const ws = new WebSocket(`${API.replace('http', 'ws')}/ws`, {
    headers: { Cookie: [...maya.cookies].map(([k, v]) => `${k}=${v}`).join('; ') },
  })
  await new Promise((done, no) => ws.once('open', done).once('error', no))
  const init = new Promise<Any>((done) =>
    ws.on('message', (data) => {
      const message = JSON.parse(String(data))
      if (message.type === 'init') done(message)
      else if (listen) heard.push(message.type)
    }),
  )
  ws.send(JSON.stringify({ type: 'join', canvasId: canvas.id, clientId: `t-${Math.random()}`, name: 'Maya', kind: 'user' }))
  const got = await init
  if (!listen) ws.close()
  return got
}
/** What the server keeps of the canvas. */
const kept = async () => {
  const { canvas: c, activity, tasks, comments, runs } = await open()
  const { composition }: Any = await maya.json('GET', film)
  const { versions }: Any = await maya.json('GET', `${film}/versions`)
  return { revision: composition.revision, versions: versions.length, all: JSON.stringify({ composition, versions, c, activity, tasks, comments, runs }) }
}

try {
  await put([{ id: 'lens', fx: 'directional-blur', params: { radius: 80, angle: 45 } }])
  await report()
  await open(true)
  await wait(1000)
  const before = await kept()
  heard.length = 0

  const unknown = [{ id: 'a', fx: 'sparkle' }]
  const wrong = [{ id: 'a', fx: 'gaussian-blur', params: { radius: 900, size: 1 } }]
  const costly = Array.from({ length: 10 }, (_, i) => ({ id: `g${i}`, fx: 'gaussian-blur', params: {} }))
  const other = [{ id: 'lens', fx: 'gaussian-blur', params: { radius: 9 } }]
  const REFUSED: [string, Any[], string?][] = [
    ['an unknown effect', unknown],
    ['two wrong settings', wrong],
    ['the same id twice', [other[0]!, other[0]!]],
    ['a mix over 1', [{ ...other[0], mix: 5 }]],
    ['no fx', [{ id: 'a' }]],
    ['twenty-one effects', Array.from({ length: 21 }, (_, i) => ({ id: `i${i}`, fx: 'invert' }))],
    ['a track that draws none', other, 'title'],
    ['a track that is not there', other, 'nowhere'],
  ]
  const said = []
  for (const [what, list, track] of REFUSED) said.push({ what, list, track, answer: await tryList(list, track) })
  const cost = await tryList(costly)
  const type = await tryList(other)
  await wait(1000)

  const told = heard.filter((message) => !message.startsWith('presence'))
  const after = await kept()
  check('1. ten checks: the revision of the film', after.revision, before.revision)
  check('1. its versions', after.versions, before.versions)
  check('1. the film, the canvas, the activity, tasks, comments and runs are as they were', after.all === before.all, true)
  check('1. what an open canvas was told, but who is there', told, [])

  check('1. an unknown effect is named', said[0]!.answer.refusals, [
    { index: 0, effect_id: 'a', error: 'no effect sparkle — list_motion_effects names the registry' },
  ])
  check('1. both wrong settings are named', said[1]!.answer.refusals.map((r: Any) => r.error), [
    'gaussian-blur.radius must be in [0, 200]',
    'gaussian-blur: unknown param size',
  ])
  check('1. the cost', [type.cost, type.film_cost, type.cost_cap], [4, 4, 36])

  for (const { what, list, track, answer } of said) {
    const answered = await save(list, track)
    check(`2. ${what}: check and save both refuse`, [answer.would_save, answered.refused], [false, true])
    check(`2. ${what}: in the same words`, `Error: ${answer.refusals[0].error}`, answered.text)
  }
  check('2. nothing of those is in the film', (await stack()).map((e: Any) => e.fx), ['directional-blur'])

  check('2. too costly: the check lets it pass', [cost.would_save, cost.over_budget, cost.film_cost], [true, true, 40])
  check('2. and says so', cost.note.includes('A server render would refuse the film: its effects would cost 40 points, over the limit of 36.'), true)
  check('2. the save takes it', (await save(costly)).refused, false)
  const render = await maya.req(`${film}/renders`, { method: 'POST', body: JSON.stringify({ format: 'webm', target: 'server' }) })
  const refusal = await render.text()
  check('2. the render refuses it', [render.status, refusal.includes('costs 40, over the 36-point render cap')], [400, true])

  await put([{ id: 'lens', fx: 'directional-blur', params: { radius: 80, angle: 45 } }])
  check('3. another type: the check says it changes', type.note.includes('lens would change from directional-blur to gaussian-blur.'), true)
  await save(other)
  check('3. the save gives the new type and its settings', await stack(), [{ id: 'lens', fx: 'gaussian-blur', params: { radius: 9 } }])
  check('4. a check without a list has no candidate', 'candidate' in (await report()), false)
} catch (error) {
  bad++
  console.log('NO  stopped:', error)
}
console.log(bad ? `${bad} wrong` : 'all right')
process.exit(bad ? 1 : 0)
