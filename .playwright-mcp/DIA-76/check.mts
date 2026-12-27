/* Throwaway. A component used in 100 frames changes, on a demo that this script starts,
   stops and starts again on its own data. A real page, the real server. Demo data only. */
import cp, { type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import path from 'node:path'
import { Client as Mcp } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import puppeteer from 'puppeteer-core'

const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
type Any = Record<string, any>
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
let bad = 0
function check(what: string, got: unknown, wanted: unknown) {
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}
async function until(read: () => unknown, ms = 30_000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(25)) if (await read()) return true
  return false
}

/* the demo, and how it starts its server, to start it again the same way */
const spawned: { args: Any; child: ChildProcess }[] = []
const spawn = cp.spawn
;(cp as Any).spawn = (...args: Parameters<typeof spawn>) => {
  const child = spawn(...args)
  spawned.push({ args, child })
  return child
}
syncBuiltinESMExports()
const { startDemo, WEB, API, DEMO_EMAIL, DEMO_PASSWORD } = await import(path.resolve('scripts/seed-demo.ts'))
console.log('starting the demo: about a minute')
const demo = await startDemo()
const api = spawned.find(({ args }) => String(args[1]?.[0]).endsWith('server/index.ts'))!
let server = api.child
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
try {
  const page = await browser.newPage()
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width: 1440, height: 900 })
  let cookie = ''
  const send = (method: string, url: string, data?: object) =>
    fetch(API + url, {
      method,
      headers: { 'Content-Type': 'application/json', Origin: WEB, Cookie: cookie },
      ...(data ? { body: JSON.stringify(data) } : {}),
    })
  const call = async (method: string, url: string, data?: object): Promise<Any> => {
    const res = await send(method, url, data)
    if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${await res.text()}`)
    return res.json() as Promise<Any>
  }
  const signedIn = await send('POST', '/api/auth/sign-in/email', { email: DEMO_EMAIL, password: DEMO_PASSWORD })
  cookie = signedIn.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
  await page.goto(WEB)
  await page.evaluate((email, password) => {
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
    return fetch('/api/auth/sign-in/email', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }),
    }).then((r) => r.text())
  }, DEMO_EMAIL, DEMO_PASSWORD)

  /* 100 frames of 64 KB, each with 4 buttons */
  const canvas = await call('POST', '/api/canvases', { name: 'A widely used button' })
  const quiet = await call('POST', '/api/canvases', { name: 'Another canvas' })
  const url = `/api/canvases/${canvas.id}`
  const doc = (body: string) => `<!doctype html><html><head><style>.btn{padding:8px}</style></head><body>${body}</body></html>`
  const rows = Array.from({ length: 450 }, (_, i) =>
    `<div class="row"><h3>Interview ${i}</h3><p style="margin:0">Notes about the onboarding step, and what to try next.</p><i>Fieldnote</i></div>`).join('\n')
  const add = async (name: string, html: string) => (await call('POST', `${url}/frames`, { name, html })).id as string
  const main = await add('Main', doc('<button class="btn" data-doop-id="mainbt"><b>Old</b></button>'))
  const { component } = await call('POST', `${url}/components`, { name: 'Button', frameId: main, element: 'mainbt' })
  const ids: string[] = []
  for (let i = 0; i < 100; i++) ids.push(await add(`Screen ${i}`, doc(`<doop-use component="${component.id}"></doop-use>`.repeat(4) + rows)))

  const frames = async () => new Map<string, Any>((await call('GET', url)).frames.map((f: Any) => [f.id, f]))
  const words = (html: string) => [...html.matchAll(/<button[^>]*>.*?<b[^>]*>([^<]*)<\/b>/gs)].map((m) => m[1])
  const allSay = async (word: string, among = ids, now?: Map<string, Any>) => {
    now ??= await frames()
    return among.filter((id) => words(now.get(id)?.html ?? '').filter((w) => w === word).length === 4).length
  }
  /** The main saved with another word, as the editor saves it. Answers how many frames had the word before. */
  const say = async (word: string, old = '') => {
    const now = await frames()
    const { html } = now.get(main)!
    await call('PATCH', `/api/frames/${main}`, { html: html.replace(/(<button[^>]*>.*?<b[^>]*>)[^<]*/s, `$1${word}`) })
    return allSay(old, ids, now)
  }
  /** Another request every 50 ms meanwhile: the slowest answer. */
  const meanwhile = async (work: () => Promise<unknown>) => {
    const took: number[] = []
    const asked: Promise<unknown>[] = []
    const timer = setInterval(() => {
      const at = performance.now()
      asked.push(call('GET', `/api/canvases/${quiet.id}`).then(() => took.push(performance.now() - at)))
    }, 50)
    await work()
    clearInterval(timer)
    await Promise.all(asked)
    const slowest = Math.max(...took)
    console.log(`    slowest of ${took.length} answers: ${slowest.toFixed(0)} ms`)
    return slowest < 500
  }

  /* the last frame, in a page that is never loaded again */
  const last = ids.at(-1)!
  await page.goto(`${WEB}/c/${canvas.id}?frame=${last}`)
  const shown = async () => {
    const said = await Promise.all(page.frames().slice(1).map((f) => f.evaluate(() => document.querySelector('button')?.textContent ?? '').catch(() => '')))
    return said
  }
  check('0. the page shows the button of its frames', await until(async () => (await shown()).some((w) => w.includes('Old'))), true)

  let begun = 0
  check('1. a main saved in the editor: others answered within half a second', await meanwhile(async () => {
    await say('Second')
    begun = await allSay('Second')
    await until(async () => (await allSay('Second')) === 100)
  }), true)
  check('1. it was seen in the middle', begun < 100, true)
  check('2. every frame has the new design', await allSay('Second'), 100)
  check('2. the page kept open shows it', await until(async () => (await shown()).some((w) => w.includes('Second'))), true)

  /* a frame that waits is written, another is deleted; a second change comes before the end */
  const before = (await frames()).get(last)!
  await say('Third')
  const wrote = await send('PATCH', `/api/frames/${last}`, {
    html: before.html.replace(/<h3[^>]*>Interview 7<\/h3>/, '<h3 data-doop-id="strok7">Written meanwhile</h3>'),
    expectedUpdatedAt: before.updatedAt,
  })
  const gone = ids.at(-2)!
  const removed = await send('DELETE', `/api/frames/${gone}`)
  const third = await say('Fourth', 'Third')
  const left = ids.filter((id) => id !== gone)
  check('2. the second change came before the end of the first', third < 99, true)
  check('2. both writes were taken', [wrote.status, removed.status], [200, 200])
  await until(async () => (await allSay('Fourth', left)) === 99)
  check('2. changed again before the end: every frame has the last design', await allSay('Fourth', left), 99)
  const after = await frames()
  check('2. what was written meanwhile is there', after.get(last)!.html.includes('data-doop-id="strok7">Written meanwhile'), true)
  check('2. the deleted frame stays deleted', after.has(gone), false)

  /* an agent, with one approved frame */
  const signed = left[50]!
  await call('PUT', `/api/frames/${signed}/approval`, { status: 'ready_for_dev', expectedUpdatedAt: after.get(signed)!.updatedAt })
  const { secret } = await call('POST', '/api/agent-keys', { name: 'Checker' })
  const agent = new Mcp({ name: 'checker', version: '1' })
  await agent.connect(new StreamableHTTPClientTransport(new URL(`${API}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${secret}` } } }))
  let told: Any = {}
  let done = 0
  check('1. update_component by an agent: others answered within half a second', await meanwhile(async () => {
    const answer = (await agent.callTool({ name: 'update_component', arguments: { agent_name: 'Tess', canvas_id: canvas.id, component: 'Button', find: 'Fourth', replace: 'Fifth' } }, undefined, { timeout: 300_000 })) as Any
    done = await allSay('Fifth', left)
    told = JSON.parse(answer.content.map((c: Any) => c.text).find((t: string) => t?.includes('"impact"')))
  }), true)
  check('4. it is answered when every frame is done', done, 99)
  check('4. told which frames changed', told.impact.frames.map((f: Any) => f.id).sort().join() === [...left].sort().join(), true)
  check('4. told which lost its approval', told.impact.frames.filter((f: Any) => f.approved).map((f: Any) => f.id === signed), [true])
  check('4. that frame waits for a review', (await frames()).get(signed)!.approval?.status, 'needs_review')
  const tool = (await agent.listTools()).tools.find((t) => t.name === 'update_component')!
  check('6. the tool no longer says "at once"', /follows at once/.test(tool.description ?? ''), false)
  await agent.close()

  /* a stop in the middle, then the same data again */
  await say('Last')
  const middle = await allSay('Last', left)
  const exit = new Promise((r) => server.once('exit', r))
  const at = performance.now()
  server.kill('SIGTERM')
  await exit
  console.log(`    stopped in ${(performance.now() - at).toFixed(0)} ms`)
  server = spawn(path.resolve('node_modules/.bin/tsx'), [path.resolve('server/index.ts')], { ...api.args[2], stdio: 'ignore' })
  await until(() => fetch(`${API}/healthz`).then((r) => r.ok, () => false), 60_000)
  check('3. stopped in the middle', middle < 99, true)
  check('3. after the start, every frame has the last design', await allSay('Last', left), 99)
} finally {
  await browser.close()
  server.kill()
  demo.stop?.()
}
console.log(bad ? `${bad} line(s) NO` : 'all right')
process.exit(bad ? 1 : 0)
