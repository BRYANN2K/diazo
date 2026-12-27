/* Throwaway. An element of 100 frames is converted and its component deleted, by the page and by an
   agent, on a demo that this script starts, stops and starts again on its own data. Demo data only. */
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
async function until(read: () => unknown, ms = 60_000) {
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
    localStorage.setItem('doop:layers-open', '1')
    return fetch('/api/auth/sign-in/email', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }),
    }).then((r) => r.text())
  }, DEMO_EMAIL, DEMO_PASSWORD)

  /* 100 frames of 64 KB, each with the same link twice */
  const canvas = await call('POST', '/api/canvases', { name: 'The same link everywhere' })
  const quiet = await call('POST', '/api/canvases', { name: 'Another canvas' })
  const url = `/api/canvases/${canvas.id}`
  const LINK = '<a class="link"><i>+</i><b>More</b></a>'
  const doc = (body: string) => `<!doctype html><html><head><style>.link{padding:8px;color:blue}</style></head><body>${body}</body></html>`
  const rows = Array.from({ length: 450 }, (_, i) =>
    `<div><h3>Interview ${i}</h3><p style="margin:0">Notes about the onboarding step, and what to try next.</p><i>Fieldnote</i></div>`).join('\n')
  const add = async (name: string, html: string) => (await call('POST', `${url}/frames`, { name, html })).id as string
  const main = await add('Main', doc(LINK.replace('<a', '<a data-doop-id="mainln"')))
  const ids: string[] = []
  for (let i = 0; i < 100; i += 10)
    ids.push(...(await Promise.all(Array.from({ length: 10 }, (_, k) => add(`Screen ${i + k}`, doc(LINK.repeat(2) + rows))))))

  const frames = async () => new Map<string, Any>((await call('GET', url)).frames.map((f: Any) => [f.id, f]))
  /** How many links of a frame are instances; -1 when a link is missing. */
  const linked = (html = '') => {
    const tags = [...html.matchAll(/<a [^>]*class="link"[^>]*>/g)].map((m) => m[0])
    return tags.length === 2 ? tags.filter((tag) => tag.includes(' data-doop-instance=')).length : -1
  }
  const having = async (count: number) => {
    const now = await frames()
    return ids.filter((id) => linked(now.get(id)?.html) === count)
  }
  const names = async () => (await call('GET', `${url}/components`)).map((def: Any) => def.name)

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

  /* the hand of a person */
  const press = async (xpath: string) => {
    const found = await page.waitForSelector(`::-p-xpath(${xpath})`, { visible: true, timeout: 30_000 }).catch(() => null)
    if (!found) {
      await page.screenshot({ path: '/tmp/dia-124-check.png' })
      throw new Error(`not on the page: ${xpath}; see /tmp/dia-124-check.png`)
    }
    await found.click()
  }
  const says = (words: string) =>
    page.waitForFunction((w) => document.body.innerText.includes(w), { timeout: 60_000 }, words).then(() => true, () => false)
  const deleteInPage = async (name: string) => {
    await press(`//*[@data-component-card="${name}"]//button[@data-component-menu]`)
    await press('//*[@role="menuitem"][contains(., "Delete component")]')
    await press('//*[@role="alertdialog"]//button[contains(., "Delete component")]')
  }
  await page.goto(`${WEB}/c/${canvas.id}`)
  await press('//*[@data-layers-view]')
  await press('//*[@role="menuitemradio"][.="Components"]')

  /* A. converted in the page; one frame is locked and one is written before their turn */
  await press('//button[contains(., "Find repeated designs")]')
  const make = '//span[@title="Link"]/..//button[contains(., "Make a component and link all")]'
  await page.waitForSelector(`::-p-xpath(${make})`, { timeout: 60_000 })
  let middle = 0
  let locked = ''
  let written = ''
  check('1. converted in the page: others answered within half a second', await meanwhile(async () => {
    await press(make)
    await until(async () => (middle = (await having(2)).length) > 0)
    ;[locked, written] = (await having(0)).slice(-2) as [string, string]
    await call('PATCH', `/api/frames/${locked}`, { locked: true })
    const html = (await frames()).get(written)!.html as string
    await call('PATCH', `/api/frames/${written}`, { html: html.replace('Interview 7<', 'Written meanwhile<') })
    await until(async () => (await having(2)).length === 99)
  }), true)
  check('1. it was seen in the middle', middle > 0 && middle < 99, true)
  check('1. the page says how many are linked', await says('“Link” created, 198 matching elements linked'), true)
  check('1. every frame is linked, but the locked one', [(await having(2)).length, await having(0)], [99, [locked]])
  check('1. what was written meanwhile is there', (await frames()).get(written)!.html.includes('Written meanwhile'), true)

  /* B. the undo of the page, with its keys: one step, which leaves the frame somebody wrote in */
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  const chord = process.platform === 'darwin' ? 'Meta' : 'Control'
  await page.keyboard.down(chord)
  await page.keyboard.press('z')
  await page.keyboard.up(chord)
  await until(async () => (await having(0)).length === 99)
  check('2. one undo takes the links back, but for the frame written meanwhile', await having(2), [written])
  check('2. what was written there is still there', (await frames()).get(written)!.html.includes('Written meanwhile'), true)
  await deleteInPage('Link')
  check('2. that one deleted in the page', await until(async () => (await names()).length === 0), true)
  await call('PATCH', `/api/frames/${locked}`, { locked: false })

  /* C. converted by an agent */
  const { secret } = await call('POST', '/api/agent-keys', { name: 'Checker' })
  const agent = new Mcp({ name: 'checker', version: '1' })
  await agent.connect(new StreamableHTTPClientTransport(new URL(`${API}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${secret}` } } }))
  const tool = async (name: string, args: object) => {
    const answer = (await agent.callTool({ name, arguments: { agent_name: 'Tess', canvas_id: canvas.id, ...args } }, undefined, { timeout: 300_000 })) as Any
    return JSON.parse(answer.content[0].text) as Any
  }
  const create = { name: 'Link', frame_id: main, element: 'mainln', replace_matching: true }
  let told: Any = {}
  let done = 0
  check('3. converted by an agent: others answered within half a second', await meanwhile(async () => {
    told = await tool('create_component', create)
    done = (await having(2)).length
  }), true)
  check('3. it is answered when every frame is done', done, 100)
  check('3. told which frames, two instances each', [told.converted.length, told.converted.every((c: Any) => c.instances === 2)], [100, true])

  /* D. deleted in the page, with one approved frame */
  const signed = ids[50]!
  await call('PUT', `/api/frames/${signed}/approval`, { status: 'ready_for_dev', expectedUpdatedAt: (await frames()).get(signed)!.updatedAt })
  let listed: string[] = []
  check('4. deleted in the page: others answered within half a second', await meanwhile(async () => {
    await deleteInPage('Link')
    await until(async () => (middle = (await having(0)).length) > 0)
    listed = await names()
    await until(async () => (await having(0)).length === 100)
  }), true)
  check('4. in the middle the component is still there', [middle < 100, listed], [true, ['Link']])
  check('4. the page says how many are plain, once it is true', await says('“Link” deleted, 200 instances kept as plain markup'), true)
  check('4. nothing points at it any more', [...(await frames()).values()].filter((f) => / data-doop-(instance|component)=/.test(f.html)).length, 0)
  check('4. the approved frame waits for a review', (await frames()).get(signed)!.approval?.status, 'needs_review')

  /* E. deleted by an agent */
  await tool('create_component', create)
  check('5. deleted by an agent: others answered within half a second', await meanwhile(async () => {
    told = await tool('delete_component', { component: 'Link' })
    done = (await having(0)).length
  }), true)
  check('5. it is answered when every frame is done, with the figure', [done, told.deleted, told.instances_detached], [100, 'Link', 200])
  await agent.close()

  /* F. a stop in the middle, then the same data again */
  const stopIn = async (work: Promise<unknown>, count: number) => {
    const ended = work.catch(() => undefined)
    await until(async () => (middle = (await having(count)).length) > 0)
    const exit = new Promise((r) => server.once('exit', r))
    const at = performance.now()
    server.kill('SIGTERM')
    await exit
    await ended
    console.log(`    stopped in ${(performance.now() - at).toFixed(0)} ms, after ${middle} frames`)
    server = spawn(path.resolve('node_modules/.bin/tsx'), [path.resolve('server/index.ts')], { ...api.args[2], stdio: 'ignore' })
    await until(() => fetch(`${API}/healthz`).then((r) => r.ok, () => false))
    return middle < 100
  }
  check('6. stopped in the middle of a conversion', await stopIn(call('POST', `${url}/components`, { name: 'Link', frameId: main, element: 'mainln', replaceMatching: true }), 2), true)
  check('6. after the start, every frame is linked', [(await having(2)).length, await names()], [100, ['Link']])
  check('6. stopped in the middle of a delete', await stopIn(call('DELETE', `${url}/components/Link`), 0), true)
  check('6. after the start, every frame is plain and the component is gone', [(await having(0)).length, await names()], [100, []])
} finally {
  await browser.close()
  server.kill()
  demo.stop?.()
}
console.log(bad ? `${bad} line(s) NO` : 'all right')
process.exit(bad ? 1 : 0)
