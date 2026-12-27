/* Throwaway. What the check and the pictures share: people, canvases, and an agent that says
   what the script wants. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type KeyInput, type Page } from 'puppeteer-core'
import { StubModel, type StubReply } from '../../tests/stubModel.ts'

export const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
export const API = `http://localhost:${process.env.DEMO_API_PORT ?? 4410}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
export const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
export const model = await StubModel.start()
export const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
type Any = Record<string, any>

export const call = (page: Page, method: string, url: string, data?: object): Promise<Any> =>
  page.evaluate(
    async (m, u, d) => {
      const body = d ? { body: JSON.stringify(d) } : {}
      const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...body })
      if (!res.ok) throw new Error(`${m} ${u}: ${res.status} ${await res.text()}`)
      return res.json()
    },
    method, url, data)

/** Somebody new, in a browser of their own. */
export async function person(name: string): Promise<Page> {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(10_000)
  page.setDefaultNavigationTimeout(60_000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.goto(WEB)
  const email = `${name.split(' ')[0]!.toLowerCase()}${Date.now()}@fieldnote.example`
  await call(page, 'POST', '/api/auth/sign-up/email', { email, password: 'fieldnote-demo-only', name })
  return page
}

const CARD = (name: string, more: string) => `<div class="card"><b>${name}</b><span>${more}</span></div>`
const SCREEN = (title: string) => `<!doctype html><html><head><style>body{margin:0;font:15px/1.4 Geist,system-ui,sans-serif;background:#f7f4ea;color:#17211c}main{padding:28px 24px}h1{font-size:30px;line-height:1.1;margin:4px 0 20px}.card{display:flex;flex-direction:column;background:#fff;border-radius:12px;padding:14px 16px;margin:0 0 12px}.card span{color:#66705f;font-size:13px}</style></head><body><main><small>Fieldnote</small><h1>${title}</h1>${CARD('Team', '12 a month, 5 seats')}${CARD('Studio', '29 a month, 20 seats')}${CARD('Research', 'Talk to us')}</main></body></html>`

/** A canvas with two frames, and one answer of the agent to `ask`. */
export async function canvas(page: Page, name: string, ask: string, reply: StubReply): Promise<{ id: string; frames: string[] }> {
  const { id } = await call(page, 'POST', '/api/canvases', { name })
  const frames: string[] = []
  for (const [i, title] of ['Pricing', 'Plans'].entries())
    frames.push((await call(page, 'POST', `/api/canvases/${id}/frames`, { name: title, html: SCREEN(title), x: i * 380, y: 0, width: 330, height: 480 })).id)
  model.says(() => reply)
  await call(page, 'POST', `/api/canvases/${id}/chat`, { text: ask })
  for (let i = 0; i < 100; i++) {
    const { runs } = await call(page, 'GET', `/api/canvases/${id}/runs?limit=5`).then((got) => ({ runs: Array.isArray(got) ? got : got.runs }))
    if (runs[0] && !['queued', 'running'].includes(runs[0].state)) return { id, frames }
    await wait(150)
  }
  throw new Error(`the agent never answered on ${name}`)
}

export const PLAN: StubReply = {
  calls: [{ name: 'propose_plan', args: {
    summary: 'A pricing page that says the price first, and a table to compare.',
    screens: [
      { name: 'Pricing, yearly first', width: 1440, height: 900, outline: 'Three plans, the yearly price in big.', reuse: ['Button', 'Card'] },
      { name: 'Compare the plans', width: 1440, height: 900, outline: 'One row for each thing a plan holds.' },
    ],
    open_questions: ['Is the free plan still there?'],
  } }],
}
export const QUESTION: StubReply = {
  calls: [{ name: 'ask_in_chat', args: {
    question: 'Which price leads the page?',
    options: ['Monthly, with the yearly one under it', 'Yearly, with what one saves', 'Both, side by side'],
    suggested: 'Yearly, with what one saves',
    why: 'Three teams of four pay for the year.',
  } }],
}
export const LONG = 'Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft'
export const TABLE: StubReply = {
  text: `Here is what each plan holds. ${LONG}\n\n| Plan | A month | Seats | What it holds |\n| --- | ---: | ---: | --- |\n| Team | 12 | 5 | Canvases, comments and one library |\n| Studio | 29 | 20 | The same, and shared libraries for every team |\n\n\`\`\`ts\nexport const price = (plan: Plan, yearly: boolean) => (yearly ? plan.month * 10 : plan.month * 12)\n\`\`\``,
}

export interface Look { width: number; height?: number; locale?: 'en' | 'pt-BR'; theme?: 'light' | 'dark'; tab?: 'agent' | 'settings'; steps?: string }
/** The canvas in one window: the column is 320px, or 268 at 901px with Floating and the rulers. */
export async function visit(page: Page, id: string, { width, height = 900, locale = 'en', theme = 'light', tab = 'agent', steps = '{"dismissed":true}' }: Look) {
  await page.setViewport({ width, height })
  await page.evaluate((kept) => { for (const [key, value] of Object.entries(kept)) localStorage.setItem(key, value) }, {
    'doop-locale': locale, 'doop-theme': theme, 'doop:right-tab': tab, 'doop:right-column': 'open', 'doop:onboarding': steps,
    'doop:panel-layout': width === 901 ? 'floating' : 'docked', 'doop:rulers': width === 901 ? '1' : '0',
  })
  await page.goto(`${WEB}/c/${id}`)
  await page.waitForSelector('[data-frame-title]')
  await wait(900)
}
export const MOD: KeyInput = process.platform === 'darwin' ? 'Meta' : 'Control'
export const press = async (page: Page, key: KeyInput, ...held: KeyInput[]) => {
  for (const one of held) await page.keyboard.down(one)
  await page.keyboard.press(key)
  for (const one of held) await page.keyboard.up(one)
  await wait(150)
}
/** Maya's stand-in: somebody whose asks go to the model of this script. */
export async function owner(name = 'Ines Duarte'): Promise<Page> {
  const page = await person(name)
  await model.connect({ post: async (url: string, body: object) => { await call(page, 'POST', url, body); return { status: 200, text: async () => '' } } } as never, { name: 'Fieldnote model', models: ['fieldnote-large'] })
  return page
}
export async function stop() { await browser.close(); await model.stop() }
