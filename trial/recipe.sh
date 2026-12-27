set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4559
export DEMO_WEB_PORT=4459

demarrer() {
  set -a
export DEMO_API_PORT=4559 DEMO_WEB_PORT=4459
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia159-check.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia159-check.log && break; sleep 2; done; tail -1 /tmp/dia159-check.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-the-check.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-159
cat > .playwright-mcp/DIA-159/check.mts <<'CHECK'
/* Throwaway. An agent over MCP and Maya over the API on the demo, then the canvas in a real page.
   It makes canvases of its own: demo data only. Every line is read back from the server or the page. */
import puppeteer from 'puppeteer-core'
import { WebSocket } from 'ws'

const API = `http://localhost:${process.env.DEMO_API_PORT ?? 4410}`
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
if (!process.env.CHROME_PATH) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
type Any = Record<string, any>
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
let bad = 0
/** Read until it is what it should be, for ten seconds at most. */
async function check(what: string, read: () => unknown, wanted: unknown) {
  const until = Date.now() + 10_000
  let got: unknown
  do {
    got = await Promise.resolve().then(read).catch((error) => String(error).split('\n')[0])
    if (JSON.stringify(got) === JSON.stringify(wanted)) break
    await wait(100)
  } while (Date.now() < until)
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok' : 'NO'}  ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}

/* ---- Maya, and the agent ---- */
let cookie = ''
async function person(method: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(API + path, {
    method,
    headers: { 'Content-Type': 'application/json', Origin: WEB, Cookie: cookie },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const set = res.headers.getSetCookie()
  if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ')
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`)
  return res.json().catch(() => undefined)
}
const LOGIN = { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' }
await person('POST', '/api/auth/sign-in/email', LOGIN)
const me = (await person('GET', '/api/auth/get-session')).user.id as string
const key = /dpk_[\w-]{20,}/.exec(JSON.stringify(await person('POST', '/api/agent-keys', { name: 'check' })))![0]
async function agent(name: string, args: Any): Promise<Any> {
  const res = await fetch(`${API}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${key}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { agent_name: 'Checker', ...args } } }),
  })
  const text = await res.text()
  const line = text.trimStart().startsWith('{') ? text : text.split('\n').filter((l) => l.startsWith('data:')).at(-1)!.slice(5)
  const { result } = JSON.parse(line)
  if (!result || result.isError) throw new Error(`${name}: ${line.slice(0, 400)}`)
  return JSON.parse(result.content[0].text)
}

/* ---- the drawings ---- */
const slider = (value: number, more = '') =>
  `<style data-doop-slider="Corners" data-min="0" data-max="40" data-step="1" data-unit="px"${more}>:root{--corners:${value}}</style>`
const CSS = ':root{--gap:calc(var(--corners) * 2px)} .card{border-radius:calc(var(--corners) * 1px);padding:var(--gap);background:#dde}'
const card = (id: string, words: string) => `<div class="card" data-doop-id="${id}"><b>${words}</b></div>`
const page = (head: string, body: string) => `<!doctype html><html><head>${head}</head><body style="margin:8px">${body}</body></html>`
const USE = '<doop-use component="Card"></doop-use>'
const newCanvas = async (name: string) => (await person('POST', '/api/canvases', { name })).id as string
const canvas_id = await newCanvas('A component and its slider')
let x = 0
async function add(name: string, html: string, canvas = canvas_id): Promise<string> {
  const made = await person('POST', `/api/canvases/${canvas}/frames`, { name, x: (x += 260) - 260, y: 0, width: 240, height: 420, html })
  return (made.frame ?? made).id
}
const frame = (id: string): Promise<Any> => person('GET', `/api/frames/${id}`)
const save = async (id: string, change: (html: string) => string) => {
  const { html } = await frame(id)
  const next = change(html)
  if (next === html) throw new Error('the check changed nothing')
  return person('PATCH', `/api/frames/${id}`, { html: next })
}
const VALUE = /(data-doop-slider="[^"]*"[^>]*>:root\{--corners:)[\d.]+/
const pull = (id: string, value: number) => save(id, (html) => html.replace(VALUE, `$1${value}`))
const component = (id: string, canvas = canvas_id): Promise<Any> => agent('get_component', { canvas_id: canvas, component: id })
const rev = async (id: string) => (await component(id)).rev
const approve = async (...ids: string[]) => {
  for (const id of ids)
    for (let tries = 0; ; tries++) {
      const done = await person('PUT', `/api/frames/${id}/approval`, { status: 'ready_for_dev', expectedUpdatedAt: (await frame(id)).updatedAt }).catch(String)
      if (typeof done !== 'string') break
      if (tries > 60) throw new Error(done)
      await wait(300)
    }
}
const status = async (id: string) => (await frame(id)).approval?.status

/* ---- a real page, for what a frame looks like ---- */
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--no-sandbox'] })
try {
  const paper = await browser.newPage()
  const cornersNow = () => [...document.querySelectorAll('.card')].map((el) => getComputedStyle(el).borderTopLeftRadius + ' ' + getComputedStyle(el).paddingTop)
  const look = async (id: string) => {
    await paper.setContent((await frame(id)).html)
    return paper.evaluate(cornersNow)
  }
  const all = (count: number, value: number) => Array(count).fill(`${value}px ${value * 2}px`)

  const prices = await add('Prices', page(`${slider(16)}<style>${CSS}</style>`, card('aaaaaa', 'One') + card('bbbbbb', 'Two') + card('cccccc', 'Three')))
  const made = await agent('create_component', { canvas_id, name: 'Card', frame_id: prices, element: 'aaaaaa', replace_matching: true })
  const id = made.component.id as string
  const plain = await add('Plain', page('', USE))
  const second = await add('Second', page(slider(30), USE))

  console.log('\n1. It follows the slider of its frame')
  await check('the main and its two instances have the look of the slider', () => look(prices), all(3, 16))
  await pull(prices, 24)
  await check('pulled to 24, the three follow', () => look(prices), all(3, 24))
  await agent('insert_instance', { canvas_id, frame_id: prices, component: 'Card' })
  await check('and so does an instance that comes later', () => look(prices), all(4, 24))

  console.log('\n2. A pull is no change of the component')
  await approve(prices, plain, second)
  const before = { def: await component(id), plain: await frame(plain), second: await frame(second) }
  const heard: Any[] = []
  const ws = new WebSocket(`${API.replace('http', 'ws')}/ws`, { headers: { Cookie: cookie, Origin: WEB } })
  ws.on('message', (data) => heard.push(JSON.parse(String(data))))
  await new Promise((open, fail) => ws.once('open', open).once('error', fail))
  ws.send(JSON.stringify({ type: 'join', canvasId: canvas_id, clientId: 'check', name: 'Check', kind: 'user' }))
  while (!heard.some((m) => m.type === 'init')) await wait(50)
  heard.length = 0
  for (let value = 1; value <= 20; value++) await pull(prices, value)
  const updated = () => heard.filter((m) => m.type === 'frame:updated').map((m) => m.frame.id)
  await check('twenty values: twenty writes in the room, all of this frame', () => [updated().length, [...new Set(updated())]], [20, [prices]])
  await check('no word of a component in the room', () => heard.filter((m) => m.type === 'component').length, 0)
  await check('no line of the activity on the component', () => heard.filter((m) => m.type === 'activity' && m.item.message.includes('Card')).length, 0)
  ws.close()
  const changed = async () => {
    const after = await component(id)
    return Object.keys({ ...before.def, ...after }).filter((name) => JSON.stringify(after[name]) !== JSON.stringify(before.def[name]))
  }
  await check('of the component, only the list of approved frames is another: not its revision, its CSS, its date', changed, ['usage_by_frame'])
  await check('the other frames were not written', async () => [(await frame(plain)).updatedAt, (await frame(second)).updatedAt], [before.plain.updatedAt, before.second.updatedAt])
  await check('this frame lost its approval', () => status(prices), 'needs_review')
  await check('the others did not', async () => [await status(plain), await status(second)], ['ready_for_dev', 'ready_for_dev'])
  await save(prices, (html) => html.replace(/ data-unit="px"[^>]*>/, ' data-unit="px" data-left="12" data-by="Ada">'))
  await check('a new data-left alone: no revision', () => rev(id), before.def.rev)
  await agent('edit_frame_html', { frame_id: prices, old_str: '--corners:20', new_str: '--corners:22' })
  await check('a value from an agent, which it signs: no revision', async () => [await rev(id), /data-left="22" data-by="Checker"/.test((await frame(prices)).html)], [before.def.rev, true])
  await agent('edit_frame_html', { frame_id: prices, old_str: 'data-doop-slider="Corners" data-min="0" data-max="40"', new_str: 'data-doop-slider="Round" data-min="4" data-max="60"' })
  await check('another name and other ends: no revision', () => rev(id), before.def.rev)
  /* a page opened before the update still has the copied value, and sends it back */
  await save(prices, (html) => html.replace(/(:where\(\[data-doop-instance="[^"]+"\]\) \{)/, '$1--corners: 16; '))
  await check('a page from before the update saves its copy: it goes, and no revision', async () => [await rev(id), await look(prices)], [before.def.rev, all(4, 22)])

  console.log('\n3. In the other frames')
  await check('without this slider: the look it was made with', () => look(plain), all(1, 16))
  await check('with a slider of this variable: that one', () => look(second), all(1, 30))
  await pull(second, 34)
  await check('pulled there, it follows there', () => look(second), all(1, 34))
  const own = await add('Own', page('<style>:root{--corners:3}</style>', USE))
  await check('a variable of the frame with this name is no slider', () => look(own), all(1, 16))
  const broken = await add('Broken', page(slider(30).replace(':30', ':30px'), USE))
  await check('nor is a broken slider', () => look(broken), all(1, 16))
  await agent('create_tokens', { canvas_id, tokens: [{ name: '--corners', type: 'opacity', value: 0.5 }] })
  const token = await add('Token', page('<style>p{opacity:var(--corners)}</style>', `${USE}<p>x</p>`))
  await check('a token of the canvas has this name, and is in the frame', async () => /<style data-doop-tokens[^<]*--corners/.test((await frame(token)).html), true)
  await check('the instance keeps its look', () => look(token), all(1, 16))
  const small = await add('Small', page(`${slider(6)}<style>${CSS}</style>`, card('dddddd', 'Small')))
  await agent('create_component', { canvas_id, name: 'Small card', frame_id: small, element: 'dddddd' })
  const both = await add('Both', page('', `${USE}<doop-use component="Small card"></doop-use>`))
  await check('two components, two values, one frame', () => look(both), [...all(1, 16), ...all(1, 6)])

  console.log('\n4. A component that reads the variable with a value to fall back on')
  const fallback = '.card{border-radius:calc(var(--round, 16) * 1px);padding:calc(var(--round, 16) * 2px)}'
  const soft = await agent('create_component', { canvas_id, name: 'Soft', html: '<div class="card">Soft</div>', css: fallback })
  const round = (value: number) => slider(value).replaceAll('--corners', '--round')
  const SOFT = '<doop-use component="Soft"></doop-use>'
  const [softPlain, softWith] = [await add('Soft plain', page('', SOFT)), await add('Soft with', page(round(24), SOFT + SOFT))]
  await check('without the slider: 16', () => look(softPlain), all(1, 16))
  await check('with it: the slider', () => look(softWith), all(2, 24))
  await approve(softPlain)
  await save(softWith, (html) => html.replace(':root{--round:24}', ':root{--round:9}'))
  await check('pulled: it follows', () => look(softWith), all(2, 9))
  await check('no revision, and the other frame is still approved', async () => [await rev(soft.component.id), await status(softPlain)], [1, 'ready_for_dev'])

  console.log('\n5. A change for good')
  await approve(plain)
  const start = await rev(id)
  await agent('edit_frame_html', { frame_id: prices, old_str: '.card{', new_str: '.card{color:rgb(1, 2, 3);' })
  const seen = async (frameId: string) => {
    await paper.setContent((await frame(frameId)).html)
    return paper.$eval('.card', (el) => [getComputedStyle(el).color, el.querySelector('i')?.textContent ?? ''])
  }
  await check('a new style: one revision', () => rev(id), start + 1)
  await check('it is in the other frames', async () => [await seen(plain), await seen(second)], [['rgb(1, 2, 3)', ''], ['rgb(1, 2, 3)', '']])
  await check('and moved their approval', () => status(plain), 'needs_review')
  await save(prices, (html) => html.replace(VALUE, '$133').replace('<b data-doop-part', '<i>New</i><b data-doop-part'))
  await check('a pull and a new text in one write: one revision', () => rev(id), start + 2)
  await check('the text is in the other frame, the value is not', async () => [(await seen(plain))[1], await look(plain)], ['New', all(1, 16)])
  await agent('update_component', { canvas_id, component: id, find: 'New', replace: 'Newer' })
  await check('update_component: one revision, and it reaches', async () => [await rev(id), (await seen(second))[1]], [start + 3, 'Newer'])
  const { css } = await component(id)
  await agent('update_component', { canvas_id, component: id, css: `${css}\n.card{font-weight:700}` })
  await pull(prices, 38)
  await check('its CSS written again: the slider still counts', async () => [await look(prices), await look(plain)], [all(4, 38), all(1, 16)])
  const elsewhere = await newCanvas('Another canvas')
  await agent('import_component', { canvas_id: elsewhere, source_canvas_id: canvas_id, component: 'Card' })
  const [far, farWith] = [await add('Far', page('', USE), elsewhere), await add('Far with', page(slider(20), USE), elsewhere)]
  await check('on another canvas: its look, or the slider there', async () => [await look(far), await look(farWith)], [all(1, 16), all(1, 20)])
  const instance = (await agent('get_frame', { frame_id: far })).instances[0].instance_id
  await person('PATCH', `/api/frames/${far}/instances`, { changes: [{ instanceId: instance, detach: true }] })
  await check('detached: its look', async () => [(await frame(far)).html.includes('data-doop-detached-from'), await look(far)], [true, all(1, 16)])

  console.log('\n6. In the editor')
  const live = await newCanvas('A component, live')
  x = 0
  const one = await add('Prices', page(`${slider(16)}<style>${CSS}</style>`, card('aaaaaa', 'One') + card('bbbbbb', 'Two') + card('cccccc', 'Three')), live)
  const liveId = (await agent('create_component', { canvas_id: live, name: 'Card', frame_id: one, element: 'aaaaaa', replace_matching: true })).component.id
  await add('Other', page('', USE), live)
  const app = await browser.newPage()
  await app.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await app.setViewport({ width: 1440, height: 900 })
  await app.goto(WEB)
  await app.evaluate(async (login) => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
    await fetch('/api/auth/sign-in/email', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(login) })
  }, LOGIN)
  await app.goto(`${WEB}/c/${live}`)
  const shown = async (title: string) => (await (await app.waitForSelector(`iframe[title="${title}"]`, { timeout: 10_000 }))!.contentFrame())!.evaluate(cornersNow)
  await check('the canvas shows the four cards', async () => [await shown('Prices'), await shown('Other')], [all(3, 16), all(1, 16)])
  await app.evaluate(`import('/src/lib/sliderEdits.ts').then((door) => { window.door = door })`)
  const hand = (value: string) => JSON.stringify([{ frameId: one, variable: '--corners', text: value }])
  await app.evaluate(`window.door.showSliders(${hand('28')})`)
  await check('while the hand moves, the three follow and the other frame does not', async () => [await shown('Prices'), await shown('Other')], [all(3, 28), all(1, 16)])
  await app.evaluate(`window.door.keepSliders(${hand('28')}, ${JSON.stringify(me)})`)
  await check('let go: saved, with no revision', async () => [(await frame(one)).html.includes('--corners:28}'), (await component(liveId, live)).rev], [true, 1])
  await app.bringToFront()
  const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
  await app.keyboard.down(mod)
  await app.keyboard.press('KeyZ')
  await app.keyboard.up(mod)
  await check('undone with the keyboard: 16 again, on the page and the server', async () => [await shown('Prices'), (await frame(one)).html.includes('--corners:16}')], [all(3, 16), true])
  await check('and still no revision', async () => (await component(liveId, live)).rev, 1)
} finally {
  await browser.close()
}
console.log(bad ? `\n${bad} NO` : '\nall right')
process.exitCode = bad ? 1 : 0
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-159/check.mts
FIN_DU_MORCEAU
echo "######## 4. The check"
demarrer
( time timeout 1200 bash trial/1-the-check.sh ) 2>&1 | tee trial-out/1-the-check.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-the-check.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
