set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4634
export DEMO_WEB_PORT=4734

demarrer() {
  set -a
export DEMO_API_PORT=4634 DEMO_WEB_PORT=4734
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia34-check.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia34-check.log && break; sleep 2; done; tail -1 /tmp/dia34-check.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-the-script.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-34
cat > .playwright-mcp/DIA-34/check.mts <<'CHECK'
/* Throwaway. Every dialog opened from a panel, across 900px, on the demo: real pages,
   real keys, the real server. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
type Any = Record<string, any>
let bad = 0
const say = (right: boolean, what: string, got: unknown) => {
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}`)
}
/** Read until it is what it should be. Thirty seconds are room for a busy machine, not a wait. */
async function check(what: string, read: () => Promise<unknown>, wanted: unknown) {
  const until = Date.now() + 30_000
  let got: unknown
  do {
    got = await read().catch((error) => String(error).split('\n')[0])
    if (JSON.stringify(got) === JSON.stringify(wanted)) return say(true, what, got)
    await wait(100)
  } while (Date.now() < until)
  say(false, `${what}, not ${JSON.stringify(wanted)}`, got)
}
const page = await browser.newPage()
page.setDefaultTimeout(30_000)
await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
const call = (method: string, url: string, data?: object): Promise<Any> =>
  page.evaluate(
    async (m, u, d) => {
      const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...(d ? { body: JSON.stringify(d) } : {}) })
      if (!res.ok) throw new Error(`${m} ${u}: ${res.status}`)
      return res.json()
    },
    method, url, data,
  )
const WIDE = 1200
const NARROW = 800
const go = async (width: number) => {
  await page.setViewport({ width, height: 850 })
  await page.waitForFunction((w) => innerWidth === w, {}, width)
  await page.evaluate(() => new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn))))
}
await go(WIDE)
await page.goto(WEB)
await page.evaluate(() => {
  localStorage.setItem('doop-locale', 'en')
  localStorage.setItem('doop:onboarding', '{"dismissed":true}')
})
await call('POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
const id = ((await call('GET', '/api/canvases')) as Any[]).find((c) => c.name.startsWith('Fieldnote — Web'))!.id
const canvas = () => call('GET', `/api/canvases/${id}`)

/* what the demo has not: a component, a reference, a rule, a block from a library, and a
   frame that somebody edited after the run that made it */
const pricing = (await canvas()).frames.find((f: Any) => f.name === 'Pricing')
const library = (await call('GET', '/api/libraries')).libraries[0]
const item = (await call('GET', `/api/libraries/${library.id}/items`)).hits[0].item
const block = await call('POST', `/api/canvases/${id}/frames`, {
  name: 'Block', x: 3200, y: 0, width: 400, height: 300,
  html: `<body style="margin:0"><section data-doop-id="block" data-doop-ref="${item.id}" data-doop-ref-lib="${library.id}" data-doop-ref-rev="0"><h1 data-doop-id="words">From a library</h1></section></body>`,
})
await call('POST', `/api/canvases/${id}/components`, { name: 'Pill', html: '<b>Pill</b>' })
await call('POST', `/api/canvases/${id}/references`, { frameId: block.id })
await call('PUT', `/api/canvases/${id}/guidelines/brand`, { title: 'Brand', markdown: 'Yellow once.' })
await call('PATCH', `/api/frames/${pricing.id}`, { html: pricing.html.replace('</body>', '<p>Edited since</p></body>') })

const load = async () => {
  await page.goto(`${WEB}/c/${id}`)
  await page.waitForSelector('[data-frame-title]')
  await page.waitForSelector('[data-right-column], [data-editor-more]')
}
await load()

const DIALOG = '[role="dialog"][data-slot="modal"], [role="alertdialog"]'
const PANELS = '[data-layers-panel], [data-right-column], [data-slot="motion-timeline"], [data-slot="sheet-content"]'
const click = (selector: string) => page.locator(selector).click()
const named = (words: string) => `(normalize-space(.)="${words}" or @aria-label="${words}")`
const button = (words: string, inside = '//body') => `::-p-xpath(${inside}//button[${named(words)}])`
const row = (words: string) => `::-p-xpath(//*[starts-with(@role,"menuitem")][starts-with(normalize-space(.),"${words}")])`
const tab = (words: string) => `::-p-xpath(//*[@role="tab"][starts-with(normalize-space(.),"${words}")])`
const TOP = '(//*[@role="alertdialog" or @data-slot="modal"])[last()]'
const COLUMN = '//*[@data-right-column]'
const open = () => page.$$eval(DIALOG, (all) => all.length)
const seen = (selector: string) => page.$$eval(selector, (all) => all.filter((e) => e.checkVisibility({ visibilityProperty: true })).length)
const keep = () => page.evaluate((d) => { (window as Any).kept = [...document.querySelectorAll(d)] }, DIALOG)
const same = () => page.evaluate((d) => {
  const now = [...document.querySelectorAll(d)]
  const { kept } = window as Any
  return kept.length === now.length && kept.every((e: Element, i: number) => e === now[i] && e.checkVisibility())
}, DIALOG)
const picked = async (name: string) => {
  await click(tab('Settings'))
  await click(tab('Layers'))
  await click(`::-p-xpath(//*[@role="treeitem"][contains(.,"${name}")])`)
}
const more = async (words: string) => { await click('[data-editor-more]'); await click(row(words)) }
const frameMenu = (words: string) => async () => {
  await picked('Block')
  await click(button('More actions', COLUMN))
  await click(row(words))
}
const assets = async (part: string) => { await click(tab('Assets')); await click(tab(part)) }
const memory = (door: string) => async () => { await more('Memory'); await click(door) }
const listRow = (words: string) => `::-p-xpath(//*[@data-right-list]//button[@data-slot="list-row"][contains(.,"${words}")])`

const DOORS: [string, () => Promise<unknown>, number][] = [
  ['the code of a frame', frameMenu('Export as code'), 1],
  ['the export of a frame', frameMenu('Export image'), 1],
  ['the history of a frame', frameMenu('History'), 1],
  ['an update from a library, its confirm', async () => {
    await picked('Block')
    await page.keyboard.press('ArrowRight')
    await click('::-p-xpath((//*[@role="treeitem"][contains(.,"From a library")])[last()])')
    await click(button('Update', '//*[@data-testid="library-source"]'))
  }, 1],
  ['a new token', async () => { await assets('Tokens'); await click(button('New token')); await click(row('Color')) }, 1],
  ['a token and its confirm', async () => {
    await assets('Tokens')
    await click('::-p-xpath((//*[@data-layers-panel]//button[contains(.,"fn-green")])[1])')
    await click(button('Delete', TOP))
  }, 2],
  ['the sync of the tokens', async () => { await assets('Tokens'); await click(button('Sync with repo')) }, 1],
  ['the confirm of a component', async () => {
    await assets('Components')
    await click('[data-component-menu]')
    await click(row('Delete component'))
  }, 1],
  ['a rule and its confirm', async () => { await memory(listRow('Yellow once'))(); await click(button('Delete', TOP)) }, 2],
  ['a skill and its confirm', async () => { await memory(listRow('/onboarding-flow'))(); await click(button('Delete', TOP)) }, 2],
  ['a reference', memory(listRow('Block')), 1],
  ['a run, its replay', async () => { await more('Usage'); await click('[data-right-list="usage"] [data-slot="list-row"]') }, 1],
  ['a duel', async () => {
    await load() // Usage stands in place of the tabs
    await click(tab('Agent'))
    await click('[data-ask-field] textarea')
    await page.keyboard.type('/compare')
    await page.waitForSelector('[role="option"]')
    await page.keyboard.press('Enter')
  }, 1],
  ['the export of a film', async () => {
    await more('Motion')
    const line = '//*[@data-slot="motion-timeline"]'
    const start = button('Start a film', line)
    await page.waitForSelector(`::-p-xpath(${line}//button[${named('Start a film')} or ${named('Export')}])`)
    if (await page.$(start)) await click(start)
    await click(button('Export', line))
  }, 1],
]
for (const [door, does, count] of DOORS) {
  try {
    await does()
    await page.waitForFunction((d, n) => document.querySelectorAll(d).length === n, {}, DIALOG, count)
    await keep()
    const there: unknown[] = []
    for (const width of [NARROW, WIDE, NARROW]) {
      await go(width)
      there.push(await same())
    }
    there.push(await seen(PANELS))
    say(JSON.stringify(there) === '[true,true,true,0]', `${door}: the same at 800, 1200, 800, and no panel seen`, there)
    for (let left = count; left > 0; left--) {
      await page.keyboard.press('Escape')
      await page.waitForFunction((d, n) => document.querySelectorAll(d).length === n, {}, DIALOG, left - 1)
    }
    await check(`${door}: Esc closes it, the canvas has the keyboard`, () => page.evaluate(() => document.activeElement === document.body), true)
  } catch (error) {
    say(false, door, String(error).split('\n')[0])
    await load()
  }
  await go(WIDE)
}

/* what was open before, or asked for, opens no sheet */
const SHEET = '[data-slot="sheet-content"]'
const newToken = async () => {
  await assets('Tokens')
  await click(button('New token'))
  await click(row('Color'))
  await page.waitForSelector(DIALOG)
  /* it has come in, and the menu has let go of the keyboard */
  await page.$eval(DIALOG, (one) => Promise.all(one.getAnimations().map((a) => a.finished)).then(() => {}))
  await page.waitForFunction((d) => document.querySelector(d)?.contains(document.activeElement), {}, DIALOG)
}
const act = async (name: string, does: () => Promise<unknown>) => {
  try { await does() } catch (error) { say(false, name, String(error).split('\n')[0]); await go(WIDE); await load() }
}
const field = () => page.evaluate(() => (document.activeElement as HTMLInputElement).value)
const frameNames = async () => (await canvas()).frames.map((f: Any) => f.name).sort()
await act('the name of a frame clicked, then a token', async () => {
  await load()
  const before = await frameNames()
  await click(tab('Settings')) // the duel left Agent open, and the browser keeps that
  await click('::-p-xpath(//*[@data-frame-title][contains(.,"Block")])')
  await page.waitForSelector('::-p-xpath(//*[@data-right-column]//input[@value="Block"])')
  await newToken()
  await page.keyboard.type('brand sun')
  await go(NARROW)
  await check('a name clicked at 1200: no sheet at 800', () => page.$$eval(SHEET, (all) => all.length), 0)
  await page.keyboard.type(' two')
  await check('what one goes on typing is in the dialog', field, 'brand sun two')
  await click(button('Save', TOP))
  await check('the first click on Save saves', open, 0)
  await check('the server has the token', async () => (await call('GET', `/api/canvases/${id}/tokens`) as unknown as Any[]).some((t: Any) => t.name === '--brand-sun-two'), true)
  await check('no frame has another name', frameNames, before)
  await go(WIDE)
})
await act('the layers opened at 800, then a token at 1200', async () => {
  await go(NARROW)
  await page.keyboard.press('l')
  await page.waitForSelector(SHEET)
  await go(WIDE)
  await page.waitForSelector(SHEET, { hidden: true })
  await newToken()
  await go(NARROW)
  await check('the layers do not come back under the dialog', () => page.$$eval(SHEET, (all) => all.length), 0)
  await click(button('Cancel', TOP))
  await check('the first click on Cancel closes the dialog', open, 0)
  await check('nor after it', () => page.$$eval(SHEET, (all) => all.length), 0)
  await go(WIDE)
})
await act('a dialog from a sheet, 800, 1200, 800', async () => {
  await go(NARROW)
  await more('Memory')
  await click('::-p-xpath((//*[@data-slot="sheet-content"]//button[normalize-space(.)="New"])[1])')
  await page.waitForSelector(DIALOG)
  await keep()
  await go(WIDE)
  await go(NARROW)
  await check('from a sheet, there and back: the same dialog', same, true)
  await check('its sheet stays out of sight', () => seen(SHEET), 0)
  await click(button('Cancel', TOP))
  await check('the first click closes the dialog', open, 0)
  await check('and nothing is left of the sheet', () => page.$$eval(SHEET, (all) => all.length), 0)
  await go(WIDE)
})

/* typed in one, saved in the other */
await act('a token typed at 1200, saved at 800', async () => {
  await newToken()
  await page.keyboard.type('brand sunny')
  await go(NARROW)
  await check('the name typed at 1200 is there at 800, under the cursor', () => page.evaluate(() => (document.activeElement as HTMLInputElement).value), 'brand sunny')
  await click(button('Save', TOP))
  await check('Save closes it', open, 0)
  await check('the server has the token', async () => (await call('GET', `/api/canvases/${id}/tokens`) as unknown as Any[]).some((t: Any) => t.name === '--brand-sunny'), true)
  await go(WIDE)
  await check('the panel shows it', async () => !!(await page.$('::-p-xpath(//*[@data-layers-panel]//button[contains(.,"sunny")])')), true)
  await click('::-p-xpath(//*[@data-layers-panel]//button[contains(.,"sunny")])')
  await click(button('Delete', TOP))
  await go(NARROW)
  await click(button('Delete token', TOP))
  await check('Delete, confirmed at 800, closes both', open, 0)
  await check('the server has it no more', async () => (await call('GET', `/api/canvases/${id}/tokens`) as unknown as Any[]).some((t: Any) => t.name === '--brand-sunny'), false)
})
await act('a skill typed in a sheet at 800, saved at 1200', async () => {
  await go(NARROW)
  await more('Memory')
  await click('::-p-xpath((//*[@data-slot="sheet-content"]//button[normalize-space(.)="New"])[2])')
  await page.waitForSelector(DIALOG)
  const fields = await page.$$('[data-slot="modal"] input, [data-slot="modal"] textarea')
  for (const [at, words] of ['pricing', 'For a page of prices.', 'Three plans at most.'].entries()) await fields[at]!.type(words)
  await keep()
  await go(WIDE)
  await check('the skill is the same dialog at 1200', same, true)
  await check('its sheet is not seen', () => seen('[data-slot="sheet-content"]'), 0)
  await click(button('Save', TOP))
  await check('Save closes it', open, 0)
  await check('the server has the skill', async () => ((await canvas()).skills ?? []).find((s: Any) => s.name === 'pricing')?.markdown, 'Three plans at most.')
  await go(NARROW)
  await check('the sheet stays closed', () => seen('[data-slot="sheet-content"]'), 0)
  await go(WIDE)
})

/* what ends it */
await act('the frame deleted by somebody else', async () => {
  await frameMenu('History')()
  await page.waitForSelector(DIALOG)
  await go(NARROW)
  await call('DELETE', `/api/frames/${block.id}`)
  await check('its frame deleted: the dialog goes', open, 0)
  await go(WIDE)
})
await act('another page', async () => {
  await memory(listRow('Yellow once'))()
  await page.waitForSelector(DIALOG)
  await go(NARROW)
  await page.evaluate(() => { history.pushState(null, '', '/'); dispatchEvent(new PopStateEvent('popstate')) })
  await check('another page: the dialog goes', open, 0)
})
await browser.close()
console.log(bad ? `${bad} wrong` : 'all right')
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-34/check.mts
FIN_DU_MORCEAU
echo "######## 4. The script"
demarrer
( time timeout 1200 bash trial/1-the-script.sh ) 2>&1 | tee trial-out/1-the-script.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-the-script.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
