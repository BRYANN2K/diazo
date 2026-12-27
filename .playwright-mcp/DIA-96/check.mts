/* Throwaway. The tab Agent in its narrow column, "Getting started" and the cards, on the demo:
   real pages, real keys, the real server, a real outside agent over MCP. Demo data only. */
import { Client as McpClient } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { Page } from 'puppeteer-core'
import { cutWords } from '../../tests/cutWords.ts'
import { API, call, canvas, LONG, MOD, owner, person, PLAN, press, QUESTION, stop, TABLE, visit, wait } from './setup.mts'

let bad = 0
/** Read until it is what it should be, for five seconds at most. */
async function check(what: string, read: () => Promise<unknown>, wanted: unknown) {
  const until = Date.now() + 5000
  let got: unknown
  do {
    got = await read().catch((error) => String(error).split('\n')[0])
    if (JSON.stringify(got) === JSON.stringify(wanted)) break
    await wait(100)
  } while (Date.now() < until)
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}
const COLUMN = '[data-right-column]'
const FIRST = `${COLUMN} [data-getting-started]`
const CARD = '[data-run-card]'
const tab = (value: string) => `${COLUMN} [role="tab"][id$="-trigger-${value}"]`
const seen = (page: Page, selector: string) => async () => page.$$eval(selector, (all) => all.some((el) => el.checkVisibility({ visibilityProperty: true })))
const choose = async (page: Page, value: string) => { await page.locator(tab(value)).click(); await wait(250) }
const ASKS = { plan: 'Plan the pricing page', question: 'Make the pricing page lead with one price', table: 'Compare the plans in a table' }
/* names, which may end in "…"; "Page 1" is the page's own name, at the head of the left column */
const TYPED = ['Page 1', 'Ines Duarte', 'Leo Brandt', 'Pricing review', 'Plan of the page', 'The table', 'Fieldnote model', 'fieldnote-large', 'Pricing', 'Plans', LONG, ...Object.values(ASKS), 'Which price leads the page?', 'Is the yearly price in big enough?']

/** The column is as wide as it should be, no word of ours is cut, nothing leaves the window,
 *  and nothing that scrolls down moves sideways as well. */
const reads = (page: Page) => async () => {
  const sideways = await page.$eval(COLUMN, (column) =>
    [column, ...column.querySelectorAll('*')]
      .filter((el) => el === column || (/auto|scroll/.test(getComputedStyle(el).overflowY) && el.localName !== 'textarea'))
      .filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => `${el.localName} moves sideways`))
  const width = await page.$eval(COLUMN, (el) => el.getBoundingClientRect().width)
  return [width, ...sideways, ...(await cutWords(page, TYPED))]
}
const WINDOWS = [[1440, 320], [901, 268]] as const
const LOCALES = ['en', 'pt-BR'] as const
const DOORS = { runs: ['Runs', 'Execuções'], activity: ['Agent activity', 'Atividade dos agentes'], comments: ['Comments', 'Comentários'], memory: ['Memory', 'Memória'], usage: ['Usage', 'Uso'] } as const
async function door(page: Page, view: keyof typeof DOORS, locale: 'en' | 'pt-BR') {
  await page.locator('[data-editor-more]').click()
  await page.locator(`::-p-xpath(//*[@data-editor-menu]//*[starts-with(@role,"menuitem")][starts-with(normalize-space(.),"${DOORS[view][locale === 'en' ? 0 : 1]}")])`).click()
  await page.waitForSelector('[data-editor-menu]', { hidden: true })
  await wait(400)
}

const ines = await owner()
const P = await canvas(ines, 'Plan of the page', ASKS.plan, PLAN)
const Q = await canvas(ines, 'Pricing review', ASKS.question, QUESTION)
const T = await canvas(ines, 'The table', ASKS.table, TABLE)
const page1 = (await call(ines, 'GET', `/api/canvases/${Q.id}`)).pages[0].id
await call(ines, 'POST', `/api/canvases/${Q.id}/comments`, { pageId: page1, x: 10, y: 10, text: 'Is the yearly price in big enough?' })

/* 1. everything in the tab, at 320 and 268px, in both languages */
for (const locale of LOCALES)
  for (const [width, column] of WINDOWS) {
    const at = `1. ${column}px, ${locale}`
    await visit(ines, P.id, { width, locale })
    await ines.waitForSelector(`${COLUMN} [data-ask-plan="proposed"]`)
    await check(`${at}, a plan`, reads(ines), [column])
    await visit(ines, T.id, { width, locale })
    await ines.waitForSelector(`${COLUMN} [data-ask-box]`)
    await check(`${at}, a table, a block of code and a long word`, reads(ines), [column])
    await visit(ines, Q.id, { width, locale })
    await ines.waitForSelector(`${COLUMN} [data-run-option]`)
    await check(`${at}, a question with choices`, reads(ines), [column])
    await ines.locator(`${COLUMN} [data-model-chip]`).click()
    await ines.waitForSelector('[data-model-menu]')
    await wait(400)
    await check(`${at}, the menu of the model`, reads(ines), [column])
    await press(ines, 'Escape')
    for (const view of Object.keys(DOORS) as (keyof typeof DOORS)[]) {
      await door(ines, view, locale)
      await check(`${at}, ${view}`, reads(ines), [column])
      if (view !== 'runs') continue
      await ines.locator(`${COLUMN} [data-run-row]`).click()
      await ines.waitForSelector(`${COLUMN} [data-run-detail]`)
      await wait(400)
      await check(`${at}, one run`, reads(ines), [column])
    }
  }
await visit(ines, T.id, { width: 901 })
const place = async () => (await call(ines, 'GET', `/api/canvases/${T.id}`)).frames.map((f: { x: number }) => f.x)
const before = await place()
await ines.click('[data-frame-title]')
for (const name of ['Table', 'Block of code']) {
  const box = `${COLUMN} [data-ask-box][aria-label="${name}"]`
  await ines.focus(box)
  await press(ines, 'ArrowRight')
  await press(ines, 'ArrowRight')
  await check(`1. the arrows move "${name}" in its box`, () => ines.$eval(box, (el) => el.scrollLeft > 0), true)
}
await check('1. and not the frame that is picked, on the server', place, before)

/* 2. somebody who can only comment, or read */
const leo = await person('Leo Brandt')
for (const linkAccess of ['comment', 'view'] as const) {
  await call(ines, 'PATCH', `/api/canvases/${Q.id}`, { linkAccess })
  for (const locale of LOCALES)
    for (const [width, column] of WINDOWS) {
      await visit(leo, Q.id, { width, locale })
      for (const view of ['comments', 'runs'] as const) {
        await door(leo, view, locale)
        await check(`2. "${linkAccess}", ${column}px, ${locale}, ${view}`, reads(leo), [column])
      }
      await leo.locator(`${COLUMN} [data-ask-back]`).click()
      await leo.waitForSelector(`${COLUMN} [data-ask-thread], ${COLUMN} [data-ask-recent]`)
      if (await leo.$(`${COLUMN} [data-ask-recent]`)) await leo.locator(`${COLUMN} [data-ask-recent]`).click()
      await wait(300)
      await check(`2. "${linkAccess}", ${column}px, ${locale}, the conversation`, reads(leo), [column])
    }
}
await check('3. no "Getting started" for somebody who cannot edit', async () => leo.evaluate(() => document.body.innerText.includes('Primeiros passos')), false)

/* 3 and 4. "Getting started" */
const words = () => ines.$eval(FIRST, (el) => (el as HTMLElement).innerText)
const ticked = async () => ines.$$eval(`${FIRST} span`, (all) => all.filter((el) => /^(Connect your own agent|Give it a task)$/.test(el.textContent!)).map((el) => getComputedStyle(el).textDecorationLine === 'line-through'))
await visit(ines, T.id, { width: 1440, tab: 'settings', steps: '{}' })
await check('3. it is in the settings of the page, right under its name', async () => {
  const [card, name, column] = await Promise.all([FIRST, '[data-page-frames]', COLUMN].map((s) => ines.$eval(s, (el) => { const { left, right, top, bottom } = el.getBoundingClientRect(); return { left, right, top, bottom } })))
  return [card!.left >= column!.left && card!.right <= column!.right, card!.top - name!.bottom < 24]
}, [true, true])
await check('4. with the left column open', seen(ines, '[data-layers-panel]'), true)
await press(ines, 'l')
await check('4. closed', seen(ines, '[data-layers-panel]'), false)
await check('4. and it is still there, once', () => ines.evaluate(() => document.body.innerText.split('Getting started').length - 1), 1)
await ines.locator(`${FIRST} ::-p-xpath(.//button[.="Connect AI"])`).click()
await ines.waitForSelector('[role="dialog"]')
await check('3. Connect AI opens its window', seen(ines, '[role="dialog"]'), true)
await press(ines, 'Escape')
await ines.waitForSelector('[role="dialog"]', { hidden: true })
await check('3. nothing is ticked yet', ticked, [false, false])
await choose(ines, 'agent')
const { secret } = await call(ines, 'POST', '/api/agent-keys', { name: 'Outside agent' })
const agent = new McpClient({ name: 'dia-96', version: '1.0.0' })
await agent.connect(new StreamableHTTPClientTransport(new URL('/mcp', API), { requestInit: { headers: { Authorization: `Bearer ${secret}` } } }))
const status = (text: string) => agent.callTool({ name: 'set_status', arguments: { agent_name: 'Claude Code', canvas_id: T.id, status: text } })
await status('Drawing the pricing page')
await wait(600)
await status('')
await choose(ines, 'settings')
await check('3. an agent worked while Agent was in view: both are ticked', ticked, [true, true])
await check('3. it says so', async () => (await words()).includes("That's the loop"), true)
await ines.locator(`${FIRST} ::-p-xpath(.//button[.="Got it"])`).click()
await check('3. "Got it" puts it away', seen(ines, FIRST), false)
await check('3. and the keyboard is in the settings', () => ines.evaluate(() => !!document.activeElement?.closest('[data-right-panel]')), true)
await ines.reload()
await ines.waitForSelector('[data-page-frames]')
await wait(600)
await check('3. it does not come back', seen(ines, FIRST), false)

/* 5. the cards above the bar: a run of this canvas waits for an answer */
await visit(ines, Q.id, { width: 1440, tab: 'settings' })
await check('5. Settings: the card shows', seen(ines, CARD), true)
await choose(ines, 'agent')
await check('5. Agent: no card', seen(ines, CARD), false)
await door(ines, 'memory', 'en')
await check('5. Agent, on Memory: no card, and the tab says that a run waits', async () => [await seen(ines, CARD)(), await ines.$eval(tab('agent'), (el) => el.getAttribute('aria-label'))], [false, 'Agent, a run waits for an answer'])
await ines.locator('[data-right-toggle]').click()
await check('5. folded: the card shows', seen(ines, CARD), true)
await ines.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
await press(ines, '.', MOD)
await check('5. everything hidden: no card', seen(ines, CARD), false)
await press(ines, '.', MOD)
await check('5. everything back: the card', seen(ines, CARD), true)
await press(ines, 'm')
await check('5. with Mark on: no card', seen(ines, CARD), false)
await press(ines, 'v')
await check('5. with Mark put away: the card', seen(ines, CARD), true)
await door(leo, 'comments', 'pt-BR').catch(() => {})
await check('5. a commenter or a reader, on their column: no card', seen(leo, CARD), false)

/* 6. a phone */
/* a canvas where no outside agent worked */
await visit(ines, P.id, { width: 390, height: 844, steps: '{}' })
const button = (await ines.waitForSelector('::-p-xpath(//button[starts-with(normalize-space(.),"Getting started")])'))!
const box = (await button.boundingBox())!
await check('6. 390px: the button at the top left', async () => [box.x, box.y, await button.evaluate((el) => el.textContent)], [12, 12, ' Getting started0/2'])
/* with the keyboard: the island with the name of the canvas lies over it, as before */
await button.focus()
await press(ines, 'Enter')
await check('6. and its sheet', async () => ines.$eval('[role="dialog"]', (el) => el.textContent!.includes('Dismiss checklist')), true)

await agent.close()
await stop()
console.log(bad ? `${bad} NO` : 'all right')
process.exit(bad ? 1 : 0)
