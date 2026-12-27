/* Reads DIA-45 in the running app: a real page at density 2, real keys, and an agent through /mcp.
   Start the demo first (see recipe.md), then: node_modules/.bin/tsx .playwright-mcp/DIA-45/look.mts */
import puppeteer, { type Frame, type Page } from 'puppeteer-core'

const WEB = process.env.WEB ?? 'http://localhost:4391'
const API = process.env.API ?? 'http://localhost:4491'
const SHOT = process.env.SHOT ?? '.playwright-mcp/DIA-45'
let bad = 0
const say = (ok: boolean, what: string, seen: unknown = '') => {
  if (!ok) bad++
  console.log(`${ok ? 'ok ' : 'NO '} ${what}${ok ? '' : `   saw: ${JSON.stringify(seen)}`}`)
}

/* two cards; each script starts from the size it finds and doubles it when it runs twice on one canvas.
   It draws at 2 pixels a point: the app shows a frame at a larger scale when it is zoomed in, so the
   devicePixelRatio inside the frame is 2, then 4, and a script that starts later finds another one. */
const RED = '#d11d11'
const BLUE = '#1111dd'
const GREEN = '#11aa22'
const chart = (find: string, colour: string) =>
  `(function(){const c=${find};if(!c)return;const w=c.width,h=c.height,r=2;c.width=w*r;c.height=h*r;c.style.width=w+'px';c.style.height=h+'px';const g=c.getContext('2d');g.scale(r,r);g.fillStyle='${colour}';g.fillRect(0,0,w,h)})()`
const card = (name: string, mark: string) =>
  `<section class="k"><h2>${name}</h2><canvas ${mark}="${name.toLowerCase()}" width="200" height="100"></canvas></section>`
const find = (name: string, mark: string) => `document.querySelector('canvas${mark === 'id' ? '#' : '.'}${name}')`
const pageOf = (mark: string, scripts: 'one' | 'two') => {
  const all = [chart(find('rouge', mark), RED), chart(find('bleu', mark), BLUE)]
  return (
    '<!doctype html><html><head><style>body{margin:0;font:16px sans-serif}canvas{display:block}.r{display:flex;gap:16px;padding:16px}.k{width:200px;padding:12px;background:#eee}</style></head><body>' +
    `<div class="r">${card('Rouge', mark)}${card('Bleu', mark)}</div><p id="after">Fin</p>` +
    (scripts === 'one' ? `<script>${all.join(';')}</script>` : all.map((one) => `<script>${one}</script>`).join('')) +
    '</body></html>'
  )
}

/* the page on which the checker saw 300, 600, then 1200 */
const DOUBLES =
  "<!doctype html><html><head><style>body{margin:0;font:16px sans-serif}canvas{display:block}</style></head><body><h1>Ventes</h1><canvas id=\"a\" width=\"300\" height=\"150\"></canvas><p id=\"after\">Fin</p><script>(function(){const c=document.getElementById('a');const w=c.width,h=c.height,r=devicePixelRatio;c.width=w*r;c.height=h*r;c.style.width=w+'px';c.style.height=h+'px';const g=c.getContext('2d');g.scale(r,r);g.fillStyle='#eee';g.fillRect(0,0,w,h);g.fillStyle='#36c';[3,7,5].forEach((n,i)=>g.fillRect(20+i*60,h-n*15,40,n*15))})()<\/script></body></html>"

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH,
  headless: true,
  /* the last two: 3D without a graphics card */
  args: ['--no-sandbox', '--window-size=1600,1000', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
const page: Page = await browser.newPage()
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 2 })
await page.goto(WEB)
async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  return page.evaluate(
    async (method, path, body) => {
      const res = await fetch(path, {
        method,
        headers: { 'Content-Type': 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {}),
      })
      if (!res.ok) throw new Error(`${method} ${path} ${res.status} ${await res.text()}`)
      return res.json()
    },
    method,
    path,
    body,
  ) as Promise<T>
}
await api('POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
const key = await api<{ key?: string; secret?: string }>('POST', '/api/agent-keys', { name: 'DIA-45 look' })
async function tool(name: string, args: Record<string, unknown>) {
  const res = await fetch(`${API}/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${key.key ?? key.secret}`,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: { ...args, agent_name: 'Looker' } },
    }),
  })
  const answer = (await res.json()) as { result?: { isError?: boolean }; error?: unknown }
  if (!answer.result || answer.result.isError) throw new Error(`the agent's ${name} failed: ${JSON.stringify(answer)}`)
}
const agent = (frame_id: string, old_str: string, new_str: string) =>
  tool('edit_frame_html', { frame_id, old_str, new_str })

const frameOf = async (): Promise<Frame> =>
  (await (await page.waitForSelector('iframe[data-doop-frame]'))!.contentFrame())!
/** each card: its title, the colour of its canvas, its size; read through a copy, never through its context */
const cards = async () =>
  (await frameOf()).$$eval('section', (all) =>
    all.map((section) => {
      const c = section.querySelector('canvas')!
      const copy = document.createElement('canvas').getContext('2d')!
      copy.drawImage(c, c.width / 2, c.height / 2, 1, 1, 0, 0, 1, 1)
      const [r = 0, g = 0, b = 0, a = 0] = copy.getImageData(0, 0, 1, 1).data
      const colour = a < 9 ? 'empty' : r > 150 ? 'red' : b > 150 ? 'blue' : g > 120 ? 'green' : 'other'
      return `${section.querySelector('h2')!.textContent} ${colour} ${c.style.width || c.clientWidth + 'px'} of ${c.width}`
    }),
  )
const R = 'Rouge red 200px of 400'
const B = 'Bleu blue 200px of 400'
async function expectCards(what: string, wanted: string[]) {
  let seen: string[] = []
  for (let i = 0; i < 40; i++) {
    seen = await cards().catch(() => [])
    if (JSON.stringify(seen) === JSON.stringify(wanted)) break
    await new Promise((done) => setTimeout(done, 145))
  }
  /* and it stays so once the save came back */
  await new Promise((done) => setTimeout(done, 250))
  seen = await cards()
  say(JSON.stringify(seen) === JSON.stringify(wanted), `${what}: ${wanted.join(' + ')}`, seen)
}

async function openCanvas(name: string, html: string, cards = html !== DOUBLES) {
  const canvas = await api<{ id: string }>('POST', '/api/canvases', { name })
  const frame = await api<{ id: string }>('POST', `/api/canvases/${canvas.id}/frames`, {
    name: 'Cards',
    x: 0,
    y: 0,
    width: 500,
    height: 300,
    html,
  })
  await page.goto(`${WEB}/c/${canvas.id}`)
  if (cards) await expectCards(`${name}, as it opens`, [R, B])
  return frame.id
}
const htmlOf = async (id: string) => (await api<{ html: string }>('GET', `/api/frames/${id}`)).html

/** Picks a card with the pointer: double-click its padding, as a person does. */
async function pickCard(index: number) {
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  const box = await page.$eval('iframe[data-doop-frame]', (el) => el.getBoundingClientRect().toJSON())
  const inner = await (await frameOf()).$$eval('section', (all, i) => all[i]!.getBoundingClientRect().toJSON(), index)
  const zoom = box.width / 500
  const [x, y] = [box.x + (inner.x + 4) * zoom, box.y + (inner.y + inner.height - 5) * zoom]
  await page.mouse.click(x, y)
  await page.mouse.click(x, y, { count: 2 })
  await new Promise((done) => setTimeout(done, 500))
}
async function chord(...keys: string[]) {
  const last = keys.pop()!
  for (const k of keys) await page.keyboard.down(k as 'Control')
  await page.keyboard.press(last as 'z')
  for (const k of keys.reverse()) await page.keyboard.up(k as 'Control')
}
/* the app reads Ctrl off a Mac */
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'

try {
  await page.evaluate(() => localStorage.setItem('doop:inspector-html', '1'))
  for (const mark of ['id', 'class']) {
    const id = await openCanvas(`Cards told apart by ${mark}, one script`, pageOf(mark, 'one'))
    await pickCard(0)
    await page.screenshot({ path: `${SHOT}/${mark}-1-picked.png` })
    await page.keyboard.press('Delete')
    await expectCards(`${mark}: first card picked, Delete`, [B])
    say(!(await htmlOf(id)).includes('Rouge'), `${mark}: the server has the page without it`)
    say(!/style="[^"]*width: 200px/.test(await htmlOf(id)), `${mark}: no size of the script in what was saved`)
    await page.screenshot({ path: `${SHOT}/${mark}-2-deleted.png` })
    await chord(MOD, 'z')
    /* the card that comes back is a new one: the one script did not change, so nothing draws in it */
    await expectCards(`${mark}: undo (the card is back, empty, as on dev)`, ['Rouge empty 200px of 200', B])
    await page.reload()
    await expectCards(`${mark}: after a reload`, [R, B])
    await pickCard(0)
    await chord(MOD, ']')
    await expectCards(`${mark}: the two swapped with the keys`, [B, R])
    await chord(MOD, 'z')
    await expectCards(`${mark}: undo of the swap`, [R, B])
    await page.screenshot({ path: `${SHOT}/${mark}-3-swap-undone.png` })
  }

  const chartId = await openCanvas('The chart that doubled', DOUBLES)
  const bar = async (what: string, wanted: string) => {
    let seen = ''
    for (let i = 0; i < 40 && seen !== wanted; i++) {
      await new Promise((done) => setTimeout(done, 145))
      seen = await (
        await frameOf()
      )
        .$eval('#a', (el) => {
          const c = el as HTMLCanvasElement
          const copy = document.createElement('canvas').getContext('2d')!
          /* the middle of the second bar */
          copy.drawImage(c, (100 / 300) * c.width, (100 / 150) * c.height, 1, 1, 0, 0, 1, 1)
          const [r = 0, , b = 0] = copy.getImageData(0, 0, 1, 1).data
          return `${c.getBoundingClientRect().width}px ${r > b ? 'red' : 'blue'}`
        })
        .catch(() => '')
    }
    say(seen === wanted, `chart-that-doubles, ${what}: ${wanted}`, seen)
  }
  await bar('as it opens', '300px blue')
  await agent(chartId, '#36c', '#c33')
  await bar('its script changed once', '300px red')
  await agent(chartId, '#c33', '#36c')
  await bar('changed twice', '300px blue')
  await agent(chartId, '#36c', '#c33')
  await bar('changed three times', '300px red')

  /* the life of a script: one chart, read as a person sees it */
  const life = (...scripts: string[]) =>
    `<!doctype html><html><body><canvas id="a" width="300" height="150"></canvas>${scripts.map((one) => `<script>${one}</script>`).join('')}</body></html>`
  const seen = async () =>
    (await frameOf()).$eval('#a', (el) => {
      const c = el as HTMLCanvasElement
      const copy = document.createElement('canvas').getContext('2d')!
      copy.drawImage(c, c.width / 2, c.height / 2, 1, 1, 0, 0, 1, 1)
      const [r = 0, g = 0, b = 0, a = 0] = copy.getImageData(0, 0, 1, 1).data
      const colour = a < 9 ? 'blank' : r > 150 ? 'red' : b > 150 ? 'blue' : g > 120 ? 'green' : 'other'
      return `${colour} ${c.getBoundingClientRect().width}px of ${c.width}`
    })
  async function expectChart(what: string, wanted: string) {
    let now = ''
    for (let i = 0; i < 40 && now !== wanted; i++) {
      await new Promise((done) => setTimeout(done, 145))
      now = await seen().catch(() => '')
    }
    /* and it stays so */
    await new Promise((done) => setTimeout(done, 300))
    now = await seen()
    say(now === wanted, `${what}: ${wanted}`, now)
  }
  const names = await openCanvas(
    'A const at the top',
    life(`const choice = 1; ${chart("document.getElementById('a')", BLUE)}`),
    false,
  )
  await expectChart('const: as it opens', 'blue 300px of 600')
  for (const [what, from, to, wanted] of [
    ['its colour changes', BLUE, RED, 'red'],
    ['a second time', RED, GREEN, 'green'],
    ['and back', GREEN, BLUE, 'blue'],
  ] as const) {
    await agent(names, from, to)
    await expectChart(`const: ${what}`, `${wanted} 300px of 600`)
  }

  const wait = `setTimeout(function(){const c=document.getElementById('a');c.width*=2;c.style.width='600px';const g=c.getContext('2d');g.fillStyle='${RED}';g.fillRect(0,0,9999,9999)},5000)`
  const timer = await openCanvas('A timer of five seconds', life(wait), false)
  await expectChart('timer: nothing is drawn yet', 'blank 300px of 300')
  await new Promise((done) => setTimeout(done, 1000))
  await agent(timer, `<script>${wait}</script>`, '')
  await new Promise((done) => setTimeout(done, 7000))
  say(
    !(await htmlOf(timer)).includes('setTimeout') && (await seen()) === 'blank 300px of 300',
    'timer: its script removed after a second, read after seven more: blank 300px of 300',
    await seen(),
  )

  const shared = await openCanvas(
    'A const that another script reads',
    life(`const palette = '${BLUE}'`, chart("document.getElementById('a')", 'x').replace("'x'", 'palette')),
    false,
  )
  await expectChart('shared const: as it opens', 'blue 300px of 600')
  await agent(shared, BLUE, RED)
  await expectChart('shared const: it changes', 'red 300px of 600')

  /* two cards written the same way: both say var c and var g */
  const twin = (id: string, k: string) =>
    `var c=document.getElementById('${id}');c.width=600;c.style.width='300px';var g=c.getContext('2d');g.fillStyle='${k}';g.fillRect(0,0,c.width,c.height)`
  const pair = await openCanvas(
    'Two cards that say var c',
    life(twin('a', BLUE), twin('b', '#cc7700')).replace('<script>', '<canvas id="b"></canvas><script>'),
    false,
  )
  await expectChart('var c twice: as it opens', 'blue 300px of 600')
  const second = await page.evaluateHandle(() => document.querySelector<HTMLIFrameElement>('iframe[data-doop-frame]')!)
  const inFrame = (await second.asElement()!.contentFrame())!
  await inFrame.$eval('#b', (el) => Object.assign(el, { mark: 7 }))
  await agent(pair, BLUE, RED)
  await agent(pair, RED, GREEN)
  await expectChart('var c twice: the first one changes colour twice', 'green 300px of 600')
  const kept = await inFrame.$eval('#b', (el) => (el as { mark?: number }).mark)
  say(kept === 7, 'var c twice: the second canvas is the same element', String(kept))

  /* two scripts stay: a promise of 3.2 seconds, and a function that awaits it before it draws.
     The third one paints red, calls that function, and is replaced or removed about 150 ms after */
  const fill = (k: string) =>
    `var c=document.getElementById('a'),g=c.getContext('2d');g.fillStyle='${k}';g.fillRect(0,0,9999,9999)`
  const helpers = [
    'function later(){return new Promise(function(ok){setTimeout(ok,3200)})}',
    `async function draw(k){await later();var c=document.getElementById('a');c.width=c.width*2;var g=c.getContext('2d');g.fillStyle=k;g.fillRect(0,0,9999,9999)}`,
  ]
  const caller = `${fill(RED)};draw('${BLUE}')`
  for (const [what, next, wanted] of [
    ['replaced', `<script>${fill(GREEN)}</script>`, 'green 300px of 300'],
    ['removed', '', 'blank 300px of 300'],
  ] as const) {
    /* the page opens without the caller, so that the clock starts when it comes in */
    const awaited = await openCanvas(
      `A function that awaits, its caller ${what}`,
      life(...helpers, '/* caller */'),
      false,
    )
    await agent(awaited, '<script>/* caller */</script>', `<script>${caller}</script>`)
    const start = Date.now()
    await new Promise((done) => setTimeout(done, 145))
    await agent(awaited, `<script>${caller}</script>`, next)
    const after = Date.now() - start
    for (const at of [3700, 7000]) {
      await new Promise((done) => setTimeout(done, Math.max(0, start + at - Date.now())))
      const now = await seen()
      say(now === wanted, `await: its caller ${what} after ${after} ms, read at ${at / 1000} s: ${wanted}`, now)
    }
  }

  /* three scripts that only hold the call for later, a button or a timer: the drawing of the one that is
     gone does not come, and the button draws once it is pressed. A promise of 1.5 seconds */
  const BEGIN = 'window.started=0;function later(){return new Promise(function(ok){setTimeout(ok,1500)})}'
  const LATE = `window.started++;await later();var c=document.getElementById(id);c.width=c.width*2;c.style.width='300px';var g=c.getContext('2d');g.fillStyle=k;g.fillRect(0,0,9999,9999)`
  const FILL = `function fill(k){var g=document.getElementById('a').getContext('2d');g.fillStyle=k;g.fillRect(0,0,9999,9999)}`
  const press = (does: string) => `document.getElementById('btn').onclick=function(){${does}}`
  const withButton = (...scripts: string[]) =>
    life(...scripts).replace('</canvas>', '</canvas><button id="btn">Draw</button>')
  const byId = [BEGIN, `async function draw(id,k){${LATE}}`, press(`draw('a','#11aa22')`)]
  const toA = [BEGIN, `async function draw(k){var id='a';${LATE}}`, FILL]
  const GOES = `fill('#dd1111');draw('#1111dd')`
  for (const [name, before, calls, after, quiet, loud, wait] of [
    ['AC8-dormant', byId, `draw('a','#1111dd')`, '/* gone */', 'blank 300px of 300', 'green 300px of 600', 1900],
    [
      'AC5-replace-onclick',
      toA,
      GOES,
      `fill('#11aa22');${press(`draw('#d11d11')`)}`,
      'green 300px of 300',
      'red 300px of 600',
      1900,
    ],
    [
      'AC5-replace-delayed',
      toA,
      GOES,
      `fill('#11aa22');setTimeout(function(){draw('#11aa22')},5000)`,
      'green 300px of 300',
      'green 300px of 600',
      5000,
    ],
  ] as const) {
    const held = await openCanvas(name, withButton(...before, '/* slot */'), false)
    await agent(held, '<script>/* slot */</script>', `<script>${calls}</script>`)
    await (await frameOf()).waitForFunction(() => (window as unknown as { started: number }).started >= 1)
    await agent(held, `<script>${calls}</script>`, name === 'AC8-dormant' ? '' : `<script>${after}</script>`)
    await new Promise((done) => setTimeout(done, 2200))
    const now = await seen()
    say(now === quiet, `${name}: 2.2 s after its caller went: ${quiet}`, now)
    if (name !== 'AC5-replace-delayed') await (await frameOf()).$eval('#btn', (el) => (el as HTMLElement).click())
    await new Promise((done) => setTimeout(done, wait))
    const then = await seen()
    say(then === loud, `${name}: then the ${name === 'AC5-replace-delayed' ? 'timer' : 'button'} draws: ${loud}`, then)
  }

  const late = await openCanvas(
    'A chart that draws late',
    life(`setTimeout(function(){${chart("document.getElementById('a')", BLUE)}},60)`),
    false,
  )
  await expectChart('late chart: as it opens', 'blue 300px of 600')
  for (const [from, to] of [
    [BLUE, RED],
    [RED, GREEN],
    [GREEN, RED],
    [RED, BLUE],
    [BLUE, GREEN],
  ] as const)
    await agent(late, from, to)
  await expectChart('late chart: five quick changes', 'green 300px of 600')
  await page.screenshot({ path: `${SHOT}/late-chart.png` })

  const id = await openCanvas('Cards with a script each', pageOf('id', 'two'))
  /* the code of the frame, in the panel at the right, with real keys */
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  const box = await page.$eval('iframe[data-doop-frame]', (el) => el.getBoundingClientRect().toJSON())
  await page.mouse.click(box.x + box.width - 8, box.y + box.height - 8)
  const editor = (await page.waitForSelector('textarea[placeholder^="<!doctype"]'))!
  async function recolour(from: string, to: string) {
    await editor.evaluate((el, from) => {
      const area = el as HTMLTextAreaElement
      area.focus()
      const at = area.value.indexOf(from)
      area.setSelectionRange(at, at + from.length)
    }, from)
    await page.keyboard.type(to)
  }
  const mark = async () =>
    (await frameOf()).$eval('#bleu', (el) => {
      ;(el as { same?: boolean }).same = true
    })
  const same = async () => (await frameOf()).$eval('#bleu', (el) => (el as { same?: boolean }).same === true)
  await mark()
  await recolour(RED, GREEN)
  await expectCards('code: the first script changed once', ['Rouge green 200px of 400', B])
  /* the editor saves a pause after the last key: without one, the two changes are one step to undo */
  await new Promise((done) => setTimeout(done, 1500))
  await recolour(GREEN, RED)
  await expectCards('code: changed twice', [R, B])
  await new Promise((done) => setTimeout(done, 1500))
  say(await same(), 'code: the other canvas is still the same element')
  await page.screenshot({ path: `${SHOT}/code-changed-twice.png` })
  await editor.evaluate((el) => (el as HTMLElement).blur())
  await page.keyboard.press('Escape')
  await chord(MOD, 'z')
  await expectCards('code: undo', ['Rouge green 200px of 400', B])
  await chord(MOD, 'z')
  await expectCards('code: undo again', [R, B])

  /* the same edits by an agent */
  await agent(id, RED, GREEN)
  await expectCards('agent: a script changed', ['Rouge green 200px of 400', B])
  await agent(id, GREEN, RED)
  await expectCards('agent: and back', [R, B])
  say(await same(), 'agent: the other canvas is still the same element')
  const [one, two] = [card('Rouge', 'id'), card('Bleu', 'id')]
  await agent(id, one + two, two + one)
  await expectCards('agent: the two swapped', [B, R])
  await agent(id, two + one, one + two)
  await expectCards('agent: and back', [R, B])
  await agent(id, '>Fin<', '>The end<')
  await expectCards('agent: a text elsewhere', [R, B])
  await agent(id, one, card('Vert', 'id') + one)
  await expectCards('agent: a card added before', ['Vert empty 200px of 200', R, B])
  await agent(id, card('Vert', 'id') + one, '')
  await expectCards('agent: the first cards removed', [B])
  const script = `<script>${chart(find('bleu', 'id'), BLUE)}</script>`
  await agent(id, script, '')
  await expectCards('agent: the script of the last card removed', ['Bleu empty 200px of 200'])
  await agent(id, '</body>', `${script}</body>`)
  await expectCards('agent: and put back', [B])
  await page.screenshot({ path: `${SHOT}/agent-end.png` })
  await agent(id, 'id="bleu" width="200" height="100"', 'id="bleu" width="160" height="80"')
  await expectCards('agent: the size changed in the HTML', ['Bleu empty 160px of 160'])

  /* the agent writes a page piece by piece, and one piece ends right after <script> */
  const said: string[] = []
  page.on('console', (message) => said.push(message.text()))
  const streamed = await openCanvas('Written piece by piece', pageOf('id', 'one'))
  const menu = `<script>document.getElementById('menu').addEventListener('click', function () { this.textContent = 1 + Number(this.textContent) })</script>`
  const map = `<script type="importmap">{"imports":{"chart":"https://charts.example/chart.js"}}</script><script type="module">document.body.dataset.chart = import.meta.resolve('chart')</script>`
  const whole = pageOf('id', 'two')
    .replace('<p id="after">', `<button id="menu">0</button><p id="after">`)
    .replace('</body>', `${menu}${map}</body>`)
  const cuts = [whole.indexOf('<h2>Bleu'), whole.indexOf('<p id="after">')]
  for (const found of whole.matchAll(/<script>/g)) cuts.push(found.index + found[0].length)
  cuts.push(whole.length)
  let from = 0
  for (const cut of cuts) {
    await tool('append_frame_html', {
      frame_id: streamed,
      html_chunk: whole.slice(from, cut),
      start: from === 0,
      done: cut === whole.length,
    })
    from = cut
    /* long enough for the page to show the piece */
    await new Promise((done) => setTimeout(done, 300))
  }
  await expectCards(`agent: a page written in ${cuts.length} pieces`, [R, B])
  const clicks = await (
    await frameOf()
  ).$eval('#menu', (el) => {
    ;(el as HTMLElement).click()
    return el.textContent
  })
  say(clicks === '1', 'pieces: the menu hears one click once', clicks)
  const mapped = await (await frameOf()).$eval('body', (el) => el.dataset.chart)
  say(mapped === 'https://charts.example/chart.js', 'pieces: the import map is read', mapped)
  say(!said.some((text) => /import map/i.test(text)), 'pieces: no message about the import map', said)

  /* two frames that draw in 3D; the script of one changes 24 times */
  const scene = (rgb: string) =>
    `<!doctype html><html><body><canvas id="a" width="200" height="100"></canvas><script>(function(){var gl=document.getElementById('a').getContext('webgl',{preserveDrawingBuffer:true});if(!gl)return;gl.clearColor(${rgb},1);gl.clear(gl.COLOR_BUFFER_BIT)})()</script></body></html>`
  const space = await api<{ id: string }>('POST', '/api/canvases', { name: 'Two frames in 3D' })
  const box3 = { y: 0, width: 300, height: 200 }
  await api('POST', `/api/canvases/${space.id}/frames`, { ...box3, name: 'Still', x: 0, html: scene('0,0.8,0') })
  const moving = await api<{ id: string }>('POST', `/api/canvases/${space.id}/frames`, {
    ...box3,
    name: 'Changes',
    x: 400,
    html: scene('0.8,0,0'),
  })
  await page.goto(`${WEB}/c/${space.id}`)
  const lost = async () => {
    const seen: Record<string, string> = {}
    for (const el of await page.$$('iframe[data-doop-frame]')) {
      const [colour, state] = await (await el.contentFrame())!.$eval('canvas', (c) => {
        const copy = document.createElement('canvas').getContext('2d')!
        copy.drawImage(c, 0, 0, 1, 1)
        const [r = 0, g = 0, b = 0, a = 0] = copy.getImageData(0, 0, 1, 1).data
        const gl = c.getContext('webgl') as WebGLRenderingContext | null
        return [
          a < 9 ? 'empty' : g > 150 ? 'green' : r > 150 ? 'red' : b > 150 ? 'blue' : 'other',
          !gl ? 'no WebGL' : gl.isContextLost() ? 'lost' : 'alive',
        ]
      })
      seen[colour!] = state!
    }
    return JSON.stringify(seen)
  }
  const until = async (wanted: string) => {
    let seen = ''
    for (let i = 0; i < 40 && seen !== wanted; i++) {
      await new Promise((done) => setTimeout(done, 150))
      seen = await lost().catch((error) => String(error))
    }
    return seen
  }
  const opened = await until('{"green":"alive","red":"alive"}')
  say(opened === '{"green":"alive","red":"alive"}', '3D: the two frames as they open', opened)
  let colour = '0.8,0,0'
  for (let i = 1; i <= 24; i++) {
    const next = `0,0,${(0.7 + i / 100).toFixed(2)}`
    await agent(moving.id, colour, next)
    colour = next
    await new Promise((done) => setTimeout(done, 120))
  }
  const after = await until('{"green":"alive","blue":"alive"}')
  say(after === '{"green":"alive","blue":"alive"}', '3D: after 24 changes in one, the other still draws', after)
  await page.screenshot({ path: `${SHOT}/two-frames-in-3d.png` })
} catch (error) {
  bad++
  console.log(`NO  stopped: ${String(error)}`)
  await page.screenshot({ path: `${SHOT}/stopped.png` })
}
await browser.close()
console.log(bad ? `${bad} NO` : 'all ok')
process.exit(bad ? 1 : 0)
