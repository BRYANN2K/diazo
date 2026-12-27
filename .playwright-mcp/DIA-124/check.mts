/* Throwaway. Repeated designs looked for in 400 frames, a component with no file turned into code, and a
   frame deleted while an answer is on its way: in the page and by an agent, on a demo this script starts. */
import { existsSync } from 'node:fs'
import http from 'node:http'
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
async function until(read: () => unknown, ms = 20_000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(25)) if (await read()) return true
  return false
}

const { startDemo, WEB, API, DEMO_EMAIL, DEMO_PASSWORD } = await import(path.resolve('scripts/seed-demo.ts'))
console.log('starting the demo: about a minute')
const demo = await startDemo()
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
try {
  let cookie = ''
  const send = (method: string, url: string, data?: object) =>
    fetch(API + url, {
      method,
      headers: { 'Content-Type': 'application/json', Origin: WEB, Cookie: cookie },
      ...(data ? { body: JSON.stringify(data) } : {}),
    })
  const call = async (method: string, url: string, data?: object): Promise<any> => {
    const res = await send(method, url, data)
    if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${await res.text()}`)
    return res.json()
  }
  const signedIn = await send('POST', '/api/auth/sign-in/email', { email: DEMO_EMAIL, password: DEMO_PASSWORD })
  cookie = signedIn.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
  const { secret } = await call('POST', '/api/agent-keys', { name: 'Checker' })
  const agent = new Mcp({ name: 'checker', version: '1' })
  await agent.connect(new StreamableHTTPClientTransport(new URL(`${API}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${secret}` } } }))
  const tool = async (name: string, args: object) => {
    const answer = (await agent.callTool({ name, arguments: { agent_name: 'Tess', ...args } }, undefined, { timeout: 300_000 })) as Any
    if (answer.isError) throw new Error(answer.content[0].text)
    return JSON.parse(answer.content[0].text) as Any
  }
  const doc = (css: string, body: string) => `<!doctype html><html><head><style>${css}</style></head><body>${body}</body></html>`

  const page = await browser.newPage()
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto(WEB)
  await page.evaluate((email, password) => {
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
    localStorage.setItem('doop:layers-open', '1')
    return fetch('/api/auth/sign-in/email', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }),
    }).then((r) => r.text())
  }, DEMO_EMAIL, DEMO_PASSWORD)
  const press = async (xpath: string, button: 'left' | 'right' = 'left') => {
    const found = await page.waitForSelector(`::-p-xpath(${xpath})`, { visible: true, timeout: 30_000 }).catch(() => null)
    if (!found) {
      await page.screenshot({ path: '/tmp/dia-124-check.png' })
      throw new Error(`not on the page: ${xpath}; see /tmp/dia-124-check.png`)
    }
    await found.click({ button })
  }
  const showComponents = async () => {
    await press('//*[@data-layers-view]')
    await press('//*[@role="menuitemradio"][.="Components"]')
  }

  /* 1. 400 frames of 64 KB, with a link in each: 100 made, then their page copied three times */
  const LINK = '<a class="link"><i>+</i><b>More</b></a>'
  const rows = Array.from({ length: 450 }, (_, i) =>
    `<div><h3>Interview ${i}</h3><p style="margin:0">Notes about the onboarding step, and what to try next.</p><i>Fieldnote</i></div>`).join('\n')
  const big = await call('POST', '/api/canvases', { name: 'The same link everywhere' })
  const url = `/api/canvases/${big.id}`
  for (let i = 0; i < 100; i += 10)
    await Promise.all(Array.from({ length: 10 }, (_, k) => call('POST', `${url}/frames`, { name: `Screen ${i + k}`, html: doc('.link{color:blue}', LINK + rows) })))
  const first = (await import(path.resolve('shared/pages.ts'))).canvasPages(await call('GET', url))[0].id
  for (let i = 0; i < 3; i++) await call('POST', `${url}/pages/${first}/duplicate`)
  const list = async () => (await call('GET', url)).frames as Any[]
  const all = await list()
  check('1. frames on the canvas', all.length, 400)

  /** Another request every 50 ms meanwhile, each on a connection of its own: the slowest answer. */
  const meanwhile = async (work: () => Promise<unknown>) => {
    const took: number[] = []
    let open = 0
    const timer = setInterval(() => {
      const at = performance.now()
      open++
      const done = () => (open--, took.push(performance.now() - at))
      http.get(`${API}/healthz`, { agent: false }, (res) => res.resume().on('end', done)).on('error', done)
    }, 50)
    const at = performance.now()
    await work()
    const whole = performance.now() - at
    clearInterval(timer)
    await until(() => !open)
    const slowest = Math.max(...took)
    console.log(`    ${whole.toFixed(0)} ms in all, slowest of ${took.length} answers to somebody else: ${slowest.toFixed(0)} ms`)
    return slowest < 500
  }
  const links = (found: Any[]) => found.find((one) => one.suggested_name === 'Link')?.occurrences
  const make = '//span[@title="Link"]/..//button[contains(., "Make a component and link all")]'

  await page.goto(`${WEB}/c/${big.id}`)
  await showComponents()
  check('1. in the page: others answered within half a second', await meanwhile(async () => {
    await press('//button[contains(., "Find repeated designs")]')
    await page.waitForSelector(`::-p-xpath(${make})`, { timeout: 60_000 })
  }), true)
  let found: Any[] = []
  check('1. by an agent: others answered within half a second', await meanwhile(async () => {
    found = (await tool('find_component_candidates', { canvas_id: big.id })).candidates
  }), true)
  check('1. it counts every link', links(found), 400)
  let style: Any = {}
  check('1. an agent opens the canvas: others answered within half a second', await meanwhile(async () => {
    style = (await tool('get_canvas', { canvas_id: big.id })).existingStyle
  }), true)
  check('1. and it reads the style of every frame', style.frames, 400)
  let twice: Any[][] = []
  check('1. two people at once: others answered within half a second', await meanwhile(async () => {
    twice = await Promise.all([call('GET', `${url}/component-candidates`), call('GET', `${url}/component-candidates`)])
  }), true)
  check('1. and both get the same answer', [links(twice[0]!), JSON.stringify(twice[0]) === JSON.stringify(twice[1])], [400, true])

  /* what changes while it reads: the example goes, a link leaves another frame, a new frame comes */
  const example = found.find((one) => one.suggested_name === 'Link')!.example.frame_id as string
  const other = all.find((frame) => frame.id !== example)!
  let over = false
  const search = call('GET', `${url}/component-candidates`).finally(() => (over = true))
  await wait(150)
  await call('DELETE', `/api/frames/${example}`)
  await call('PATCH', `/api/frames/${other.id}`, { html: other.html.replace(LINK, '') })
  await call('POST', `${url}/frames`, { name: 'Late', html: doc('', LINK + LINK) })
  check('2. a frame deleted, one written and one added before the answer', over, false)
  const after = (await search) as Any[]
  const there = new Set((await list()).map((frame) => frame.id))
  check('2. the answer counts the canvas as it is now', links(after), 400)
  check('2. every example it names is still there', after.every((one) => there.has(one.example.frame_id)), true)

  /* 3. the canvas goes while it is read */
  over = false
  const lost = send('GET', `${url}/component-candidates`).finally(() => (over = true))
  await wait(150)
  await page.goto('about:blank')
  await call('DELETE', url)
  check('3. the canvas is deleted before the answer', over, false)
  const refused = await lost
  check('3. the one who asked is told', [refused.status, (await refused.json()).error], [400, 'canvas not found'])
  check('3. the server goes on', (await fetch(`${API}/healthz`)).status, 200)

  /* 4. a component with a file, one with none, one with none around the first, and one deleted */
  const code = await call('POST', '/api/canvases', { name: 'Into code' })
  const component = (name: string, html: string, css: string) => tool('create_component', { canvas_id: code.id, name, html, css })
  await component('Button', '<button class="btn"><i>+</i><b>Buy</b></button>', '.btn{color:rgb(0,128,0);padding:7px}')
  await component('Badge', '<span class="badge"><b>New</b></span>', '.badge{color:rgb(255,99,71);padding:3px}')
  await component('Card', '<div class="card"><doop-use component="Button"></doop-use></div>', '.card{color:rgb(221,160,221);padding:9px}')
  await component('Old', '<em class="old"><b>Old</b></em>', '.old{color:rgb(0,0,128);padding:5px}')
  await tool('set_code_link', { canvas_id: code.id, component: 'Button', path: 'src/ui/Button.tsx', export_name: 'Button' })
  const use = (name: string) => `<doop-use component="${name}"></doop-use>`
  const shop = await call('POST', `/api/canvases/${code.id}/frames`, { name: 'Shop', html: doc('.own{color:rgb(255,215,0)}', `<p class="own">Own</p>${use('Badge')}${use('Card')}${use('Old')}${use('Button')}`) })
  await tool('delete_component', { canvas_id: code.id, component: 'Old' })
  const looks = async (html: string) => {
    const tab = await browser.newPage()
    await tab.setContent(html)
    const seen = await tab.evaluate(() => ['own', 'badge', 'card', 'btn', 'old'].map((name) => {
      const look = getComputedStyle(document.querySelector(`.${name}`)!)
      return `${name} ${look.color} ${look.paddingLeft}`
    }))
    await tab.close()
    return seen
  }
  const frame = await looks((await call('GET', `/api/canvases/${code.id}`)).frames.find((f: Any) => f.id === shop.id).html)
  console.log(`    the frame: ${frame.join(', ')}`)
  for (const framework of ['react', 'astro']) {
    const out = await tool('export_frame_code', { frame_id: shop.id, framework })
    const [main, sheet] = out.files.map((file: Any) => file.text as string)
    /* what one would see: the markup that leaves, with the CSS that leaves */
    const markup = framework === 'react' ? main.slice(main.indexOf('<>') + 2, main.indexOf('</>')).replaceAll('className=', 'class=') : main.split('---')[2]
    const seen = await looks(`<!doctype html><style>${sheet ?? ''}</style>${markup.replace(/<Button[^>]*>/g, '')}`)
    for (const [i, what] of ['the frame’s own text', 'a component with no file', 'one that holds another', 'the one it holds', 'a deleted one'].entries())
      check(`4. ${framework}, ${what} looks as in the frame`, seen[i], frame[i])
    check(`4. ${framework}, the one with a file is imported, once`, [out.imports.map((one: Any) => one.name), main.match(/<Button/g)?.length], [['Button'], 1])
  }

  /* 5. a frame deleted while an answer is on its way to the page: the answer waits here until it is gone from the screen */
  const small = await call('POST', '/api/canvases', { name: 'While it is made' })
  const add = async (name: string, x: number) => (await call('POST', `/api/canvases/${small.id}/frames`, { name, x, y: 0, width: 300, height: 200, html: doc('.link{color:blue}', LINK) })).id as string
  const [one, two, three] = [await add('One', 0), await add('Two', 400), await add('Three', 800)]
  let hold: { url: RegExp; gone: string } | null = null
  const names = new Map([[one, 'One'], [two, 'Two'], [three, 'Three']])
  /* on the canvas itself, or as a row of Layers */
  const onScreen = (id: string) =>
    page.evaluate((key, name) => !!document.querySelector(`iframe[title="${name}"], [data-row-key="${key}"]`), id, names.get(id)!)
  await page.setRequestInterception(true)
  page.on('request', async (request) => {
    const mine = hold
    if (!mine || request.method() !== 'POST' || !mine.url.test(request.url())) return request.continue()
    hold = null
    const res = await send('POST', new URL(request.url()).pathname, JSON.parse(request.postData() ?? '{}'))
    const body = await res.text()
    await call('DELETE', `/api/frames/${mine.gone}`)
    await until(async () => !(await onScreen(mine.gone)))
    await request.respond({ status: res.status, contentType: 'application/json', body })
  })
  const layers = async () => {
    await press('//*[@data-layers-view]')
    await press('//*[@role="menuitemradio"][.="Layers"]')
  }
  const says = (words: string) =>
    page.waitForFunction((w) => document.body.innerText.includes(w), { timeout: 20_000 }, words).then(() => true, () => false)
  const gone = async (id: string) => (await wait(500), [await onScreen(id), (await call('GET', `/api/canvases/${small.id}`)).frames.some((f: Any) => f.id === id)])
  await page.goto(`${WEB}/c/${small.id}`)
  await until(async () => (await Promise.all([one, two, three].map(onScreen))).every(Boolean))
  await wait(1000)
  check('5. three frames on the canvas', await page.evaluate(() => ['One', 'Two', 'Three'].filter((name) => document.querySelector(`iframe[title="${name}"]`))), ['One', 'Two', 'Three'])

  hold = { url: /\/components$/, gone: two }
  await showComponents()
  await press('//button[contains(., "Find repeated designs")]')
  await press(make)
  check('5. "Make a component and link all": the page says it is made', await says('“Link” created'), true)
  await layers()
  check('5. the frame deleted meanwhile is gone, on the screen and on the server', await gone(two), [false, false])
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  const chord = process.platform === 'darwin' ? 'Meta' : 'Control'
  await page.keyboard.down(chord)
  await page.keyboard.press('z')
  await page.keyboard.up(chord)
  const linked = async () => (await call('GET', `/api/canvases/${small.id}`)).frames.filter((f: Any) => / data-doop-(instance|component)=/.test(f.html)).length
  check('5. one undo takes the links back in the others', await until(async () => (await linked()) === 0), true)
  check('5. and it does not bring that frame back', await gone(two), [false, false])

  hold = { url: /\/components$/, gone: three }
  await press(`//*[@data-row-key="${three}"]`)
  await press(`//*[starts-with(@data-row-key, "${three}|")]`, 'right')
  await press('//*[@role="menuitem"][contains(., "Create component")]')
  check('5. "Create component": the page says it is made', await says('created'), true)
  check('5. its own frame deleted meanwhile is gone too', await gone(three), [false, false])

  hold = { url: new RegExp(`/api/frames/${one}/instances$`), gone: one }
  await press(`//*[@data-row-key="${one}"]`)
  await showComponents()
  const card = '//*[@data-component-card="Link"]//button[@data-component-menu]'
  await press(card)
  await press('//*[@role="menuitem"][contains(., "Insert instance")]')
  check('5. "Insert instance": the answer waited', await until(() => hold === null), true)
  await layers()
  check('5. the frame it went in, deleted meanwhile, is gone', await gone(one), [false, false])
  await agent.close()
} finally {
  await browser.close()
  demo.stop?.()
}
console.log(bad ? `${bad} line(s) NO` : 'all right')
process.exit(bad ? 1 : 0)
