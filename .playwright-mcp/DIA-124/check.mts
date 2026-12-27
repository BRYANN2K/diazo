/* Throwaway. An agent sets motion effects on a demo that already runs, over MCP;
   what is saved is read back from the server. Demo data only. */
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
const canvas: Any = await maya.json('POST', '/api/canvases', { name: 'Effects' })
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
/** The same for a request of the app. */
async function ask(method: string, body: Any) {
  const answer = await maya.req(film, { method, body: JSON.stringify(body) })
  return { refused: !answer.ok, text: await answer.text() }
}
const LENS = { id: 'lens', fx: 'radial-blur', params: { center: '0.5,0.5', amount: 0.25 } }
const GLOW = { id: 'soft', fx: 'glow', params: {} }
const body = (effects: Any[], keyframes: Any[] = []) => ({
  duration: 6, fps: 30, width: 1280, height: 720, tracks: [{ id: 'cam', kind: 'camera', keyframes, effects }],
})
const reset = async (effects: Any[] = [LENS], keyframes: Any[] = []) => {
  const put = await ask('PUT', body(effects, keyframes))
  if (put.refused) throw new Error(put.text)
}
const saved = async () => ((await maya.json('GET', film)) as Any).composition
const stack = async () => (await saved()).tracks[0].effects as Any[]
const ops = (more: Any) => ({ ops: [{ trackId: 'cam', ...more }] })

const WAYS: [string, (center: unknown) => Promise<{ refused: boolean; text: string }>, string][] = [
  ['add_effect', (center) => call('add_effect', { track_id: 'cam', id: 'new', fx: 'radial-blur', params: { center } }), 'new'],
  ['update_effect', (center) => call('update_effect', { track_id: 'cam', effect_id: 'lens', params: { center } }), 'lens'],
  ['set_effects', (center) => call('set_effects', { track_id: 'cam', effects: [{ ...LENS, params: { center } }] }), 'lens'],
  ['set_composition, a film', (center) => call('set_composition', { composition: body([{ ...LENS, params: { center } }]) }), 'lens'],
  ['set_composition, op add_effect', (center) => call('set_composition', ops({ op: 'add_effect', effect: { ...LENS, id: 'new', params: { center } } })), 'new'],
  ['set_composition, op update_effect', (center) => call('set_composition', ops({ op: 'update_effect', effectId: 'lens', params: { center } })), 'lens'],
  ['the app, PUT', (center) => ask('PUT', body([{ ...LENS, params: { center } }])), 'lens'],
  ['the app, PATCH', (center) => ask('PATCH', ops({ op: 'update_effect', effectId: 'lens', params: { center } })), 'lens'],
]
const WRONG: Any = { 'three numbers': [0.1, 0.2, 0.3], 'out of its ends': [2, 0], 'a word': 'middle' }
const WHY = 'radial-blur.center must be a point, [u, v] or "u,v", each in [0, 1]'
const said = (text: string) => (text.startsWith('{') ? JSON.parse(text).error : text.replace(/^Error: /, ''))

try {
  for (const [what, give, id] of WAYS) {
    await reset()
    const { refused } = await give([0.25, 0.75])
    const kept = (await stack()).find((e) => e.id === id)?.params.center
    check(`1. ${what} takes [0.25, 0.75]`, [refused, kept], [false, '0.25,0.75'])
    await reset()
    const { revision } = await saved()
    for (const [kind, center] of Object.entries(WRONG)) {
      const answer = await give(center)
      check(`1. ${what} refuses ${kind}`, [answer.refused, said(answer.text)], [true, WHY])
    }
    check(`1. ${what}: nothing of those is saved`, (await saved()).revision, revision)
  }
  await reset()
  for (const [kind, center] of Object.entries({ 'a pair': [0.25, 0.75], ...WRONG })) {
    const list = { track_id: 'cam', effects: [{ ...LENS, params: { center } }] }
    const { candidate } = JSON.parse((await call('check_scene', { pixels: false, candidate_stack: list })).text)
    const right = kind === 'a pair'
    check(`1. candidate_stack, ${kind}`, [candidate.would_save, candidate.refusals[0]?.error ?? null], [right, right ? null : WHY])
  }

  await reset()
  const before = JSON.stringify(await saved())
  const given = { track_id: 'cam', effect_id: 'lens', params: { amount: 0.9 } }
  const withFx = await call('update_effect', { ...given, fx: 'glow' })
  check('2. update_effect with fx is refused', withFx.refused, true)
  check('2. and says so', withFx.text.startsWith('Error: update_effect does not change fx, and nothing of this call was saved.'), true)
  check('2. the film is as it was', JSON.stringify(await saved()) === before, true)
  check('2. without fx it is saved', [(await call('update_effect', given)).refused, (await stack())[0]!.params.amount], [false, 0.9])
  await call('set_effects', { track_id: 'cam', effects: [{ id: 'lens', fx: 'glow' }] })
  check('2. set_effects changes the type', (await stack())[0]!.fx, 'glow')

  const mo11 = async (property: string) => {
    await reset([GLOW], [{ id: 'k', property, t: 1, value: 1 }])
    const lint = JSON.parse((await call('lint_motion', {})).text).issues as Any[]
    const scene = JSON.parse((await call('check_scene', { pixels: false })).text).lint.issues as Any[]
    return [lint, scene].map((issues) => issues.filter((i) => i.rule === 'MO-11').map((i) => i.message))
  }
  for (const property of ['zoom', 'fx:soft.intensity', 'fx:soft.radius']) {
    check(`3. a camera step on ${property}: lint_motion, check_scene`, await mo11(property), [[], []])
  }
  for (const property of ['fx:gone.intensity', 'fx:soft.size']) {
    const why = [`camera keyframe k uses a non-camera property "${property}"`]
    check(`3. a camera step on ${property}: lint_motion, check_scene`, await mo11(property), [why, why])
  }
  const opacity = await ask('PUT', body([GLOW], [{ id: 'k', property: 'opacity', t: 1, value: 1 }]))
  check('3. a camera step on opacity is refused by the save', opacity.refused, true)
} catch (error) {
  bad++
  console.log('NO  stopped:', error)
}
console.log(bad ? `${bad} wrong` : 'all right')
process.exit(bad ? 1 : 0)
