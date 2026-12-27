/* Throwaway. Leaving an automation that is not saved, on the demo: real pages, real keys, the real server. Demo data only. */
import puppeteer, { type Page } from 'puppeteer-core'
import { DEMO_EMAIL, DEMO_PASSWORD, WEB } from '../../scripts/seed-demo.ts'

type Any = Record<string, any>
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
let bad = 0
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH,
  headless: true,
  args: ['--no-sandbox'],
})
const api = (page: Page, method: string, url: string, data?: object): Promise<Any> =>
  page.evaluate(
    async (m, u, d) => {
      const res = await fetch(u, {
        method: m,
        headers: { 'content-type': 'application/json' },
        ...(d ? { body: JSON.stringify(d) } : {}),
      })
      if (!res.ok) throw new Error(`${m} ${u}: ${res.status} ${await res.text()}`)
      return res.json()
    },
    method,
    url,
    data,
  )

const DIALOG = '[role="dialog"]'
const FIELD = '[data-pan-node] textarea'
const EN = [
  'Save your changes first?',
  'The next run still uses the old version.',
  'Save and leave',
  'Leave without',
  'Cancel',
]
const PT = [
  'Salvar as alterações antes?',
  'A próxima execução ainda usa a versão antiga.',
  'Salvar e sair',
  'Sair sem salvar',
  'Cancelar',
]

const first = await browser.newPage()
await first.goto(WEB)
await api(first, 'POST', '/api/auth/sign-in/email', { email: DEMO_EMAIL, password: DEMO_PASSWORD })
const session = await browser.defaultBrowserContext().cookies()

/** One section of what follows, in a window and on an automation of its own: they run side by side. */
async function run(n: number) {
  const lines: string[] = []
  const context = await browser.createBrowserContext()
  await context.setCookie(...session)
  const native: string[] = []
  async function check(what: string, read: () => unknown, wanted: unknown) {
    const until = Date.now() + 4000
    let got: unknown
    do {
      got = await Promise.resolve()
        .then(read)
        .catch((error) => String(error).split('\n')[0])
      if (JSON.stringify(got) === JSON.stringify(wanted)) break
      await wait(100)
    } while (Date.now() < until)
    const right = JSON.stringify(got) === JSON.stringify(wanted)
    if (!right) bad++
    lines.push(
      `${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`,
    )
  }

  async function newPage(lang = 'en', shell = false) {
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    await (await page.createCDPSession()).send('Emulation.setFocusEmulationEnabled', { enabled: true })
    await page.setViewport({ width: 1440, height: 900 })
    await page.evaluateOnNewDocument(
      (picked, desktop) => {
        ;(globalThis as Any).__name = (f: unknown) => f
        localStorage.setItem('doop-locale', picked)
        localStorage.setItem('doop:onboarding', '{"dismissed":true}')
        if (!desktop) return
        /* what the desktop app adds to the page; its window writes down that it was closed */
        const w = window as Any
        w.__DOOP_DESKTOP__ = '0.16.0'
        w.windowClosed = 0
        w.__TAURI__ = { window: { getCurrentWindow: () => ({ close: async () => void w.windowClosed++ }) } }
      },
      lang,
      shell,
    )
    page.on('dialog', (dialog) => {
      native.push(dialog.type())
      void dialog.dismiss().catch(() => {})
    })
    return page
  }
  let page = await newPage()
  await page.goto(`${WEB}/automations`)
  const canvas = await api(page, 'POST', '/api/canvases', { name: `Reviews ${n}` })
  const agent = { id: 's1', type: 'agent', title: 'Review', prompt: 'Look', roles: ['doop'], canvasId: canvas.id }
  const NAME = `Friday review ${n}`
  const made = await api(page, 'POST', '/api/automations', { name: NAME, steps: [agent] })
  const HERE = `/automations/${made.id}`

  const path = () => page.evaluate(() => location.pathname)
  const text = () => page.$eval(FIELD, (el) => (el as HTMLTextAreaElement).value)
  const onServer = async () => (await api(page, 'GET', `/api${HERE}`)).steps[0].prompt
  const says = (words: string[]) =>
    page.$eval(DIALOG, (el, list) => list.filter((w) => (el as HTMLElement).innerText.includes(w)), words)
  const open = () => page.$$(DIALOG).then((all) => all.length)
  const click = async (selector: string) => (await page.waitForSelector(selector, { visible: true }))!.click()
  const answer = (words: string) => click(`${DIALOG} button::-p-text(${words})`)
  const tryTo = (act: () => Promise<unknown>) =>
    act().catch((error) => lines.push(`    (${String(error).split('\n')[0]})`))
  const cdp = async <T,>(use: (session: Any) => Promise<T>) => {
    const session = await page.createCDPSession()
    try {
      return await use(session as Any)
    } finally {
      await session.detach()
    }
  }
  const history = () =>
    cdp(async (s) => {
      const { currentIndex, entries } = await s.send('Page.getNavigationHistory')
      return `${currentIndex + 1} of ${entries.length}`
    })
  /** The back (-1) and forward (1) buttons of the browser. */
  const button = (step: number) =>
    cdp(async (s) => {
      const { currentIndex, entries } = await s.send('Page.getNavigationHistory')
      await s.send('Page.navigateToHistoryEntry', { entryId: entries[currentIndex + step].id })
    })
  /** The automation, opened from the list; `words` typed at the end of its task. */
  async function edit(words = ' twice') {
    native.length = 0
    await page.goto(`${WEB}/automations`)
    await click(`::-p-text(${NAME})`)
    await page.waitForSelector(FIELD)
    if (words) await type(words)
  }
  async function type(words: string) {
    await page.waitForSelector(FIELD)
    /* the dev server mounts the page twice, and its second answer would undo what is typed before it */
    await page.waitForNetworkIdle({ idleTime: 500, concurrency: 2 }).catch(() => {})
    await page.click(FIELD)
    await page.keyboard.down('Control')
    await page.keyboard.press('End')
    await page.keyboard.up('Control')
    await page.keyboard.press('End')
    await page.keyboard.type(words)
  }
  const section = async (name: string, act: () => Promise<void>) => {
    if (!name.startsWith(`${n}.`)) return
    lines.push(`-- ${name}`)
    await act().catch((error) => {
      bad++
      lines.push(`NO  stopped: ${String(error).split('\n')[0]}`)
    })
  }

  await section('1. the links of the page', async () => {
    /* Meta is not connected: a run of its step is refused, which gives "Reconnect Meta" */
    const pull = { id: 's1', type: 'pull', provider: 'meta', accountId: 'act_1', filter: 'active', canvasId: canvas.id }
    await api(page, 'PATCH', `/api${HERE}`, { steps: [pull] })
    await api(page, 'POST', `/api${HERE}/run`)
    await api(page, 'PATCH', `/api${HERE}`, { steps: [agent] })
    /* the stand-in model ends no run well, so the page is told of one: the only answer here that is not the server's */
    await page.evaluateOnNewDocument((canvasId) => {
      const real = window.fetch
      window.fetch = async (...args) => {
        const res = await real(...args)
        if (!String(args[0]).endsWith('/runs')) return res
        const runs: Any[] = await res.json()
        return Response.json([...runs, { ...runs[0], id: 'told', status: 'ok', failure: null, error: null, canvasId }])
      }
    }, canvas.id)
    await edit()
    const stays: [string, () => Promise<unknown>][] = [
      ['Cancel', () => answer('Cancel')],
      ['Esc', () => page.keyboard.press('Escape')],
      ['a click beside', () => page.mouse.click(30, 880)],
      ['the cross', () => click(`${DIALOG} [aria-label="Close"]`)],
    ]
    const doors: [string, string][] = [
      ['the mark', 'header button[aria-label="Automations"]'],
      ['the word Automations', 'header button:not([aria-label])::-p-text(Automations)'],
      ['Open Reviews 1, in the runs', '::-p-text(Open Reviews 1)'],
      ['Reconnect Meta, in the runs', '::-p-text(Reconnect Meta)'],
      ['Connect Linear', '::-p-text(Connect Linear)'],
      ['Connect Meta', 'button::-p-text(Connect Meta)'],
    ]
    for (const [i, [door, selector]] of doors.entries()) {
      const [how, stay] = stays[i % stays.length]!
      await tryTo(async () => {
        if (door === 'Connect Linear') {
          await click('::-p-text(+ Add step)')
          await click('::-p-text(Create Linear ticket)')
        }
        if (door === 'Connect Meta') {
          await click('::-p-text(+ Add step)')
          await click('::-p-text(Meta Ads)')
        }
        await click(selector)
      })
      await check(`${door} asks, with three answers`, () => says(EN), EN)
      if (i === 0) {
        const foot = await page
          .$eval('[data-slot="modal-actions"]', (el) => {
            const boxes = Array.from(el.children, (b) => b.getBoundingClientRect())
            const used = boxes.reduce((sum, b) => sum + b.width, 8 * (boxes.length - 1))
            return { lines: new Set(boxes.map((b) => Math.round(b.y))).size, used, room: el.clientWidth }
          })
          .catch(() => null)
        await check(`the three buttons hold on one line (${foot?.used} of ${foot?.room}px)`, () => foot?.lines, 1)
      }
      await tryTo(stay)
      await check(`${how} stays`, async () => [await open(), await path(), await text()], [0, HERE, 'Look twice'])
      if ((await path()) !== HERE) await edit()
    }
    await check('nothing was saved', onServer, 'Look')
  })

  await section('2. back and forward', async () => {
    await edit('')
    await click('header button:not([aria-label])::-p-text(Automations)')
    await check('at the list', path, '/automations')
    await button(-1)
    await page.waitForSelector(FIELD)
    await type(' twice')
    const before = await history()
    for (const [name, step] of [
      ['back', -1],
      ['back again', -1],
      ['forward', 1],
      ['forward again', 1],
    ] as const) {
      await tryTo(() => button(step))
      await check(`${name} asks`, () => says(EN), EN)
      await check(`${name}: the address and the history are as before`, async () => [await path(), await history()], [
        HERE,
        before,
      ])
      await page.keyboard.press('Escape')
      await check(
        `${name}, then Esc: one stays, the keyboard in its field`,
        async () => [
          await open(),
          await path(),
          await history(),
          await text(),
          await page.evaluate(() => document.activeElement?.tagName),
        ],
        [0, HERE, before, 'Look twice', 'TEXTAREA'],
      )
      if ((await path()) !== HERE) return
    }
    await button(-1)
    await page.waitForSelector(DIALOG)
    await button(-1)
    await wait(500)
    await check(
      'back pressed on the open question: one question, and still here',
      async () => [await open(), await path()],
      [1, HERE],
    )
    await answer('Leave without')
    await check('Leave without goes back', path, '/automations')
    await check('nothing was saved', onServer, 'Look')
    await button(1)
    await page.waitForSelector(FIELD)
    await type(' again')
    await button(1)
    await answer('Save and leave')
    await check('forward, Save and leave goes forward', path, '/automations')
    await check('and it is saved', onServer, 'Look again')
    await check(
      'the history holds the same places',
      async () => (await history()).split(' of ')[1],
      before.split(' of ')[1],
    )
  })

  await section('3. Save and leave, slowly, then refused', async () => {
    await edit()
    let sent = 0
    await page.setRequestInterception(true)
    page.on('request', (req) => {
      const slow = req.method() === 'PATCH'
      if (slow) sent++
      setTimeout(() => void req.continue().catch(() => {}), slow ? 1000 : 0)
    })
    await click('header button[aria-label="Automations"]')
    await answer('Save and leave')
    const box = await page.$eval('[data-slot="modal-actions"] button', (el) => {
      const r = el.getBoundingClientRect()
      return [r.x + r.width / 2, r.y + r.height / 2]
    })
    await page.mouse.click(box[0]!, box[1]!)
    await page.keyboard.press('Enter')
    await check('while it saves, one is still here', path, HERE)
    await check('then one leaves', path, '/automations')
    await check('it is saved, by one request', async () => [await onServer(), sent], ['Look twice', 1])

    /* the canvas of the task goes away: the server refuses the save */
    await click(`::-p-text(${NAME})`)
    await type(' more')
    await api(page, 'DELETE', `/api/canvases/${canvas.id}`)
    await click('header button[aria-label="Automations"]')
    await answer('Save and leave')
    await check(
      'refused: the line says why',
      () => page.$eval('[data-slot="toast"]', (el) => el.textContent),
      'one of the canvases is not yours',
    )
    await check('one is still here, with the work', async () => [await open(), await path(), await text()], [
      0,
      HERE,
      'Look twice more',
    ])
    await check('the server kept the old one', onServer, 'Look twice')
  })

  await section('4. reload and close', async () => {
    await edit()
    await page.evaluate(() => location.reload())
    await check('a reload: the question of the browser', () => native, ['beforeunload'])
    await page.close({ runBeforeUnload: true })
    await check('closing the tab: the question of the browser', () => native, ['beforeunload', 'beforeunload'])
    await check('one stays, with the work', async () => [page.isClosed(), await text()], [false, 'Look twice'])
  })

  await section('5. what asks nothing', async () => {
    const leavesAtOnce = async (what: string) => {
      await click('header button[aria-label="Automations"]')
      await check(`${what}: one leaves at once`, async () => [await open(), await path()], [0, '/automations'])
    }
    await edit('')
    await leavesAtOnce('nothing changed')
    await edit('')
    await page.reload()
    await check('nothing changed: a reload asks nothing', () => native, [])
    await page.setRequestInterception(true)
    page.on('request', (req) =>
      setTimeout(() => void req.continue().catch(() => {}), req.method() === 'PATCH' ? 1500 : 0),
    )
    await edit('')
    await click('header [role="switch"]')
    await leavesAtOnce('the switch, its save on its way')
    await check('the switch is saved', async () => (await api(page, 'GET', `/api${HERE}`)).enabled, false)
    await edit('')
    await page.click('header input', { count: 3 })
    await page.keyboard.type('Friday review, renamed')
    await page.keyboard.press('Enter')
    await leavesAtOnce('the name, its save on its way')
    await check('the name is saved', async () => (await api(page, 'GET', `/api${HERE}`)).name, 'Friday review, renamed')
  })

  await section('6. in Portuguese', async () => {
    page = await newPage('pt-BR')
    await edit()
    await click('header button[aria-label="Automações"]')
    await check('the words', () => says(PT), PT)
  })

  await section('7. the desktop app (its page, with what the shell adds)', async () => {
    const [one, two] = [
      await api(page, 'POST', '/api/canvases', { name: 'One' }),
      await api(page, 'POST', '/api/canvases', { name: 'Two' }),
    ]
    page = await newPage('en', true)
    const tabs = () => page.$$eval('[data-tauri-drag-region] [role="tab"]', (all) => all.map((el) => el.textContent))
    for (const { id, name } of [one, two]) {
      await page.goto(`${WEB}/c/${id}`)
      await page.waitForSelector(`[role="tab"] ::-p-text(${name})`)
    }
    const menu = async (item: string) => {
      await (await page.waitForSelector('[role="tab"]::-p-text(Two)'))!.click({ button: 'right' })
      await click(`[role="menuitem"]::-p-text(${item})`)
    }
    await edit()
    const doors: [string, () => Promise<unknown>][] = [
      ['another tab', () => click('[role="tab"]::-p-text(One)')],
      ['Close other tabs', () => menu('Close other tabs')],
      ['Close all tabs', () => menu('Close all tabs')],
      [
        'Ctrl+W',
        async () => {
          await page.keyboard.down('Control')
          await page.keyboard.press('w')
          await page.keyboard.up('Control')
        },
      ],
    ]
    for (const [door, act] of doors) {
      await tryTo(act)
      await check(`${door} asks`, () => says(EN), EN)
      await tryTo(() => answer('Cancel'))
      await check(
        `${door}, Cancel: the page, the tabs and the window stay`,
        async () => [await open(), await path(), await tabs(), await page.evaluate(() => (window as Any).windowClosed)],
        [0, HERE, ['One', 'Two'], 0],
      )
      if ((await path()) !== HERE) await edit()
    }
    await tryTo(() => menu('Close other tabs'))
    await tryTo(() => answer('Save and leave'))
    await check('Close other tabs, Save and leave: the tab that is kept', async () => [await path(), await tabs()], [
      `/c/${two.id}`,
      ['Two'],
    ])
    await check('and it is saved', onServer, 'Look twice')
    await edit(' more')
    await tryTo(doors[3]![1])
    await tryTo(() => answer('Leave without'))
    await check('Ctrl+W, Leave without: the window closes', () => page.evaluate(() => (window as Any).windowClosed), 1)
  })
  console.log(lines.join('\n'))
}

await Promise.all([1, 2, 3, 4, 5, 6, 7].map(run))
await browser.close()
console.log(bad ? `${bad} wrong` : 'all right')
process.exit(bad ? 1 : 0)
