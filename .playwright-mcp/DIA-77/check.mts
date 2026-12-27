/* Throwaway. The menu under the plus of Home's prompt box, in a running demo:
   real pages, real keys. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'
import { DEMO_EMAIL, DEMO_PASSWORD, WEB } from '../../scripts/seed-demo.ts'

const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
/* PICTURES: a name, "before" or "after", to save the menu in light and dark too */
const PICTURES = process.env.PICTURES
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
let bad = 0
async function check(what: string, read: () => unknown, wanted: unknown) {
  const until = Date.now() + 8000
  let got: unknown
  do {
    got = await Promise.resolve().then(read).catch((error) => String(error).split('\n')[0])
    if (JSON.stringify(got) === JSON.stringify(wanted)) break
    await wait(100)
  } while (Date.now() < until)
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}

const WORDS = {
  en: {
    plus: 'Add to the brief',
    clip: 'Attach a design to start from',
    rows: ['Import a design', 'Connect your agents', 'Run an automation', 'Explore templates', '2 drafts'],
    window: 'Import into Diazo',
    website: 'Website',
    github: 'GitHub repo',
  },
  'pt-BR': {
    plus: 'Adicionar ao pedido',
    clip: 'Anexe um design para começar',
    rows: ['Importar um design', 'Conectar seus agentes', 'Rodar uma automação', 'Explorar modelos', '2 rascunhos'],
    window: 'Importar para o Diazo',
    website: 'Site',
    github: 'Repositório do GitHub',
  },
} as const
const MENU = '[role="menu"]'
const ROWS = `${MENU} [role="menuitem"]`
const DIALOG = '[role="dialog"]'
const PROMISE = /figma|canva\b|photoshop|psd/i

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
try {
  const page: Page = await browser.newPage()
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.goto(WEB)
  await page.evaluate(
    async (email, password) => {
      localStorage.setItem('doop:onboarding', '{"dismissed":true}')
      const res = await fetch('/api/auth/sign-in/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password }),
      })
      if (!res.ok) throw new Error(`sign in: ${res.status}`)
    }, DEMO_EMAIL, DEMO_PASSWORD)

  const home = async (locale: string, width: number, theme = 'light') => {
    await page.setViewport({ width, height: 900 })
    await page.evaluate((l, t) => { localStorage.setItem('doop-locale', l); localStorage.setItem('doop-theme', t) }, locale, theme)
    await page.goto(`${WEB}/`)
    await page.waitForSelector('[data-slot="home-hero"] textarea')
    await wait(500)
  }
  const openMenu = async (plus: string) => {
    await page.click(`[aria-label="${plus}"]`)
    await page.waitForSelector(MENU)
    await wait(400)
  }
  /** each row as a person reads it, its second line with it */
  const rows = () => page.$$eval(ROWS, (l) => l.map((e) => (e as HTMLElement).innerText.replace(/\s*\n\s*/g, ' | ')))
  const focused = () => page.evaluate(() => (document.activeElement as HTMLElement).innerText.replace(/\s*\n\s*/g, ' | '))
  /** press an arrow, and give the line that has the focus once it has moved */
  const arrow = async (key: 'ArrowDown' | 'ArrowUp') => {
    const from = await focused()
    await page.keyboard.press(key)
    for (let i = 0; i < 20 && (await focused()) === from; i++) await wait(50)
    return focused()
  }
  const dialog = () => page.$eval(DIALOG, (e) => (e as HTMLElement).innerText)
  const shut = async () => {
    await page.keyboard.press('Escape')
    await page.waitForSelector(DIALOG, { hidden: true })
  }

  for (const [locale, w] of Object.entries(WORDS)) {
    for (const width of [1440, 375]) {
      const at = `${locale}, ${width}px`
      await home(locale, width)
      await openMenu(w.plus)
      await check(`1. ${at}: the lines of the menu`, async () => (await rows()).map((r) => r.replace(/^\d+/, '2')), w.rows)
      await check(`1. ${at}: nothing in it names Figma, Canva or Photoshop`, async () => (await rows()).filter((r) => PROMISE.test(r)), [])
      await page.keyboard.press('Escape')
      await page.waitForSelector(MENU, { hidden: true })

      /* by the keyboard alone, from the plus: down through each line, and back up */
      await page.focus(`[aria-label="${w.plus}"]`)
      await page.keyboard.press('Enter')
      await page.waitForSelector(MENU)
      await wait(400)
      const down = [await focused()]
      for (let i = 1; i < w.rows.length; i++) down.push(await arrow('ArrowDown'))
      await check(`1. ${at}: the down arrow stops once on each line`, () => down.map((r) => r.replace(/^\d+/, '2')), w.rows)
      const up = [await focused()]
      for (let i = 1; i < w.rows.length; i++) up.push(await arrow('ArrowUp'))
      await check(`1. ${at}: and the up arrow`, () => up.map((r) => r.replace(/^\d+/, '2')), [...w.rows].reverse())
      await page.keyboard.press('Enter')
      await page.waitForSelector(DIALOG)
      await wait(400)
      const byKey = await dialog()
      await check(`1. ${at}: Enter on the first line opens the import window`, () => byKey.split('\n')[0], w.window)
      await check(`1. ${at}: with a website and GitHub`, () => [w.website, w.github].map((s) => byKey.split('\n').includes(s)), [true, true])
      await check(`3. ${at}: nothing in the window names Figma, Canva or Photoshop`, () => PROMISE.test(byKey), false)
      await shut()
      await openMenu(w.plus)
      await (await page.$$(ROWS))[0]!.click()
      await page.waitForSelector(DIALOG)
      await wait(400)
      await check(`1. ${at}: a click opens the same window`, async () => (await dialog()) === byKey, true)
      await shut()
    }
  }

  /* what the window leads to */
  for (const [i, source] of (['website', 'github'] as const).entries()) {
    await home('en', 1440)
    await openMenu(WORDS.en.plus)
    await (await page.$$(ROWS))[0]!.click()
    await page.waitForSelector(DIALOG)
    await wait(400)
    await page.evaluate((sel, title) => {
      const all = [...document.querySelectorAll<HTMLElement>(`${sel} button`)]
      all.find((b) => b.innerText.split('\n')[0] === title)!.click()
    }, DIALOG, WORDS.en[source])
    await page.waitForFunction(() => location.pathname.startsWith('/c/'))
    await page.waitForSelector(DIALOG)
    await wait(800)
    await check(`1. ${WORDS.en[source]} opens its own step on a new canvas`, async () => (await dialog()).includes(['Import a website', 'GitHub'][i]!), true)
  }

  /* the two neighbours that keep their doors */
  await home('en', 1440)
  await page.click(`[aria-label="${WORDS.en.clip}"]`)
  await check('beside: the clip opens the window too', async () => (await dialog()).split('\n')[0], WORDS.en.window)
  await shut()
  await page.focus('[data-slot="home-hero"] textarea')
  await page.keyboard.type('/integrations')
  await page.waitForSelector('[role="option"]')
  await page.keyboard.press('Enter')
  await check('beside: /integrations still opens Integrations', () => page.evaluate(() => location.pathname), '/integrations')
  await wait(1000)
  await check('3. the page Integrations names none of the three', () => page.evaluate((p) => new RegExp(p, 'i').test(document.body.innerText), PROMISE.source), false)

  if (PICTURES) {
    for (const theme of ['light', 'dark']) {
      await home('en', 1440, theme)
      await openMenu(WORDS.en.plus)
      await page.mouse.move(5, 895)
      await wait(400)
      await page.screenshot({ path: `.playwright-mcp/DIA-77/pictures/${PICTURES}-${theme}.png`, clip: { x: 280, y: 140, width: 920, height: 520 } })
    }
  }
} catch (error) {
  bad++
  console.log('NO  stopped:', error)
  await (await browser.pages()).at(-1)?.screenshot({ path: '/tmp/dia77-stopped.png' })
} finally {
  await browser.close()
}
console.log(bad ? `${bad} wrong` : 'all right')
process.exit(bad ? 1 : 0)
