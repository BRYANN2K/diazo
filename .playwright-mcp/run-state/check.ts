/* Throwaway: DEMO_API_PORT=4622 DEMO_WEB_PORT=4722 node_modules/.bin/tsx .playwright-mcp/run-state/check.ts */
import puppeteer, { type Page } from 'puppeteer-core'
import { Client, WEB } from '../../scripts/seed-demo.ts'
import { hang, StubModel } from '../../tests/stubModel.ts'

const html = (body: string) => `<!doctype html><html><head></head><body>${body}</body></html>`
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const stamp = Date.now()
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH!,
  headless: true,
  args: process.env.CHROME_NO_SANDBOX ? ['--no-sandbox'] : [],
})
const model = await StubModel.start()
let bad = false
const say = (ok: boolean, line: string) => {
  if (!ok) bad = true
  console.log(`${ok ? 'ok ' : 'NO '} ${line}`)
}
try {
  let hero = ''
  model.says((turn) => {
    const chats = turn.tools.includes('ask_in_chat')
    if (hero && chats) return { calls: [{ name: 'start_design', args: { brief: 'A warm hero', frame_ids: [hero] } }] }
    if (hero)
      return turn.since.length
        ? { text: 'The hero is warm.' }
        : {
            calls: [
              { name: 'create_frame', args: { name: 'Extra', width: 400, height: 300, html: html('<h1>Extra</h1>') } },
              { name: 'edit_frame_html', args: { frame_id: hero, find: 'Cold', replace: 'Warm' } },
            ],
          }
    if (!chats) return hang()
    return turn.kickoff.includes('Answers you were waiting for')
      ? { calls: [{ name: 'start_design', args: { brief: 'The pricing page, yearly first' } }] }
      : { calls: [{ name: 'ask_in_chat', args: { question: 'Which plan leads?', options: ['Monthly', 'Yearly'] } }] }
  })
  const signUp = async (name: string) => {
    const client = new Client()
    const email = `${name.toLowerCase()}-${stamp}@demo.example`
    await client.json('POST', '/api/auth/sign-up/email', { email, password: 'demo-only-password', name })
    return client
  }
  const [ann, ben] = [await signUp('Ann'), await signUp('Ben')]
  const post = (path: string, body: unknown) => ann.req(path, { method: 'POST', body: JSON.stringify(body) })
  await model.connect({ post } as never)
  const { id } = await ann.json<{ id: string }>('POST', '/api/canvases', { name: 'Two people' })
  await ann.json('PATCH', `/api/canvases/${id}`, { linkAccess: 'edit' })

  const open = async (client: Client, canvas = id) => {
    const page = await (await browser.createBrowserContext()).newPage()
    page.setDefaultTimeout(60_000)
    await page.setViewport({ width: 1400, height: 900 })
    await page.setCookie(...[...client.cookies].map(([name, value]) => ({ name, value, url: WEB })))
    await page.goto(`${WEB}/c/${canvas}`)
    await page.locator('[data-ask]').click()
    await page.waitForFunction(() => document.activeElement === document.querySelector('[data-ask-field] textarea'))
    return page
  }
  const [annPage, benPage] = [await open(ann), await open(ben)]
  await annPage.keyboard.type('Design the pricing')
  await annPage.keyboard.press('Enter')
  await benPage.locator('[data-ask-recent]').click()
  await benPage.waitForSelector('[data-run-option="Yearly"]')
  await benPage.evaluate(() => {
    const real = window.fetch
    window.fetch = async (...args) => {
      const res = await real(...args)
      if (String(args[0]).endsWith('/answer')) await new Promise((resolve) => setTimeout(resolve, 1500))
      return res
    }
  })
  await benPage.locator('[data-run-option="Yearly"]').click()

  const words = (page: Page) => page.$eval('[data-ask-thread] [data-ask-state]', (el) => (el as HTMLElement).innerText)
  const read = async (when: string) => {
    for (const [who, page] of [['Ann', annPage], ['Ben', benPage]] as const) {
      const says = await words(page)
      say(says.startsWith('working'), `${when}, ${who} reads "${says}"`)
    }
  }
  await pause(1000)
  await read('1 s after the answer')
  await pause(9000)
  await read('10 s after the answer')
  await annPage.locator('[data-ask-stop]').click()
  await annPage.waitForSelector('[data-ask-thread] [data-ask-state="stopped"]')
  await annPage.close()
  await benPage.close()

  /* ---- the frames: Ann in her browser, Ben through the API ---- */
  const second = await ann.json<{ id: string }>('POST', '/api/canvases', { name: 'Two people, frames' })
  await ann.json('PATCH', `/api/canvases/${second.id}`, { linkAccess: 'edit' })
  const add = async (name: string, x: number, y: number, body: string) => {
    const frame = { name, x, y, width: 400, height: 300, html: html(body) }
    return (await ann.json<{ id: string }>('POST', `/api/canvases/${second.id}/frames`, frame)).id
  }
  const onServer = async (frame: string) => (await ben.json<{ html: string }>('GET', `/api/frames/${frame}`)).html
  const benWrites = async (frame: string, from: string, to: string) => {
    const now = await onServer(frame)
    if (!now.includes(from)) throw new Error(`Ben does not find "${from}" in ${now}`)
    await ben.json('PATCH', `/api/frames/${frame}`, { html: now.replace(from, to) })
  }
  hero = await add('Hero', 0, 0, '<h1>Cold hero</h1><p>Hero line</p>')
  const page = await open(ann, second.id)
  page.setDefaultTimeout(20_000)

  /** What Ann sees in the frame that holds `mark`. */
  const seen = async (mark: string) => {
    for (const frame of page.frames().slice(1)) {
      const text = await frame.evaluate(() => document.body?.innerText ?? '').catch(() => '')
      if (text.includes(mark)) return text.replace(/\s+/g, ' ').trim()
    }
    return ''
  }
  const until = async (what: string, test: () => Promise<boolean>) => {
    for (const end = Date.now() + 15_000; Date.now() < end; await pause(50)) if (await test()) return
    throw new Error(`waited in vain: ${what}`)
  }
  /** Stop Ann's next request to `path`: before it leaves, and before its reply is read. */
  const hold = (path: string, method: string) =>
    page.evaluate(`{
      const real = window.fetch
      const gate = (window.gate = { at: '' })
      const stop = (at) => new Promise((go) => Object.assign(gate, { at, go }))
      window.fetch = async (...args) => {
        if (!String(args[0]).endsWith(${JSON.stringify(path)}) || args[1]?.method !== '${method}') return real(...args)
        window.fetch = real
        await stop('leaving')
        const res = await real(...args)
        await stop('answered ' + res.status)
        return res
      }
    }`)
  type Gate = { gate: { at: string; go: () => void } }
  const heldAt = (at: string) =>
    page.waitForFunction((at) => (window as unknown as Gate).gate.at === at, {}, at)
  const letGo = () => page.evaluate(() => (window as unknown as Gate).gate.go())
  /** Ann's next edit, in her page: Find, Replace all. It sends the whole frame. */
  const annReplaces = async (from: string, to: string) => {
    const mod = (await page.evaluate(() => navigator.platform)).startsWith('Mac') ? 'Meta' : 'Control'
    await page.keyboard.press('Escape')
    await page.keyboard.down(mod)
    await page.keyboard.press('f')
    await page.keyboard.up(mod)
    await page.locator('[aria-label="Find"]').fill(from)
    if (!(await page.$('[aria-label="Replace with"]'))) await page.locator('[aria-label="Show replace"]').click()
    await page.locator('[aria-label="Replace with"]').fill(to)
    await page.locator('::-p-text(Replace all)').click()
    await page.locator('[aria-label="Close find"]').click()
  }
  /** The two reads: Ben's words on Ann's page, then on the server after her next edit. */
  const reads = async (what: string, frame: string, mark: string, words: string) => {
    await pause(500)
    const shown = await seen(mark)
    say(shown.includes(words), `${what}: Ann's page reads "${shown}"`)
    await annReplaces(mark, `${mark}, by Ann`)
    await until(`the edit of Ann on ${mark}`, async () => (await onServer(frame)).includes('by Ann'))
    const kept = (await onServer(frame)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
    say(kept.includes(words), `${what}: after her next edit the server has "${kept}"`)
  }

  /* 1. Revert, its reply held 1.5 s */
  await page.keyboard.type('Warm the hero')
  await page.keyboard.press('Enter')
  await page.waitForSelector('[data-ask-thread] [aria-label="Revert Hero"]')
  await hold(`/frames/${hero}/decision`, 'POST')
  await page.locator('[data-ask-thread] [aria-label="Revert Hero"]').click()
  await heldAt('leaving')
  await letGo()
  await heldAt('answered 200')
  await benWrites(hero, 'Cold hero', 'Cold hero, by Ben')
  await until("Ben's words before the reply", async () => (await seen('Hero line')).includes('Cold hero, by Ben'))
  await pause(1500)
  await letGo()
  await page.waitForSelector('[data-ask-thread] [data-run-frame="reverted"]')
  await page.locator('[data-ask]').click()
  await page.waitForSelector('[data-ask-sheet]', { hidden: true })
  await reads('Revert', hero, 'Hero line', 'Cold hero, by Ben')

  /* 2. A layer that cannot be moved: the save of the destination is held, then the server refuses it */
  await page.locator('[data-layers-toggle]').click()
  const rowOf = async (key: string) => (await (await page.waitForSelector(`[data-row-key="${key}"]`))!.boundingBox())!
  const dragLayer = async (from: string, to: string) => {
    const layer = `${from}|body:nth-of-type(1) > p:nth-of-type(1)`
    await Promise.all([rowOf(from), rowOf(to)])
    /* after a layer went to another frame, the first click in the list can do nothing: a second one opens the row */
    let clicks = 0
    while (!(await page.$(`[data-row-key="${layer}"]`)) && clicks < 2) {
      clicks++
      await page.locator(`[data-row-key="${from}"] [data-icon]`).click()
      await pause(500)
    }
    const [start, end] = [await rowOf(layer), await rowOf(to)]
    await hold(`/api/frames/${to}`, 'PATCH')
    await page.mouse.move(start.x + 60, start.y + start.height / 2)
    await page.mouse.down()
    await page.mouse.move(end.x + 60, end.y + end.height / 2, { steps: 12 })
    await page.mouse.up()
    await heldAt('leaving')
  }
  /* first round: Ben renames the destination, so the server refuses, and writes in the source */
  const [from1, to1] = [await add('From one', 500, 0, '<h1>Source title</h1><p>Layer one</p>'), await add('To one', 1000, 0, '<h2>Target one</h2>')]
  await dragLayer(from1, to1)
  await ben.json('PATCH', `/api/frames/${to1}`, { name: 'To one, renamed' })
  await benWrites(from1, 'Source title', 'Source title, by Ben')
  await until("Ben's words in the source", async () => (await seen('Source title')).includes('by Ben'))
  await letGo()
  await heldAt('answered 409')
  await pause(1500)
  await letGo()
  await pause(500)
  const back = await seen('Source title')
  say(back.includes('Layer one'), `Move, source edited: the layer is still in its frame, "${back}"`)
  await reads('Move, source edited', from1, 'Layer one', 'Source title, by Ben')

  /* second round: Ben writes in the destination, the server refuses, and he writes again before the refusal is read */
  const [from2, to2] = [await add('From two', 500, 350, '<h1>Other title</h1><p>Layer two</p>'), await add('To two', 1000, 350, '<h2>Target two</h2><h3>Last line</h3>')]
  await dragLayer(from2, to2)
  await benWrites(to2, 'Target two', 'Target two, once')
  await letGo()
  await heldAt('answered 409')
  await benWrites(to2, 'once', 'twice by Ben')
  await until("Ben's words in the destination", async () => (await seen('Last line')).includes('twice by Ben'))
  await pause(1500)
  await letGo()
  await reads('Move, destination edited', to2, 'Last line', 'Target two, twice by Ben')
} finally {
  await browser.close()
  await model.stop()
}
console.log(bad ? 'something is wrong' : 'all right')
process.exit(bad ? 1 : 0)
