import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import { en } from '../src/lib/i18n/en/index.ts'
import { ptBR } from '../src/lib/i18n/pt-BR/index.ts'
import type { Locale } from '../src/lib/i18n/locale.ts'
import { nextFrames, pagePerTest } from './browser.ts'
import { cutWords } from './cutWords.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { createFrame, editFrame, isChatTurn, RunBoard, startDesign } from './runRig.ts'

/* No word of the interface is cut, and nothing sticks out of its row or of the
   window, on the screens people open every day, in both languages and at three
   widths. tests/cutWords.ts says what counts as cut. To cover a new screen, add
   it to SCREENS; what the test types into the app goes in TYPED. */

const LOCALES: Locale[] = ['en', 'pt-BR']
const WIDTHS = [1440, 1024, 375]
const HEIGHTS: Record<number, number> = { 375: 812 }

/** A window, and what this browser keeps about the layout. */
interface View {
  width: number
  kept?: Record<string, string>
}
const VIEWS: View[] = WIDTHS.map((width) => ({ width }))
/* the column at the right and its head give way in a small window: 317px, 294px,
   then the least there is, 268px */
const FLOATING = { 'doop:panel-layout': 'floating' }
const NARROW: View[] = [
  { width: 901 },
  { width: 926, kept: FLOATING },
  { width: 901, kept: { ...FLOATING, 'doop:rulers': '1' } },
]
/** The screens that show that column, or its head at its fullest. */
const AT_THE_RIGHT = /settings of|prototype of|frame picked|frames picked|hint of|1600%/

/* a folder to leave a picture of every screen in */
const SHOTS = process.env.CUT_SHOTS

/* what a person or an agent wrote here: a name, a message. It may end in "…" */
const PERSON = 'Wilhelmina Featherstonehaugh'
const EMAIL = 'wilhelmina.featherstonehaugh@test.dev'
const CANVAS = 'Quarterly marketing site for the northern region'
const FRAME = 'Landing page with the long hero and two calls to action'
const PHONE_FRAME = `${FRAME}, on a phone`
const QUESTION = 'Make the landing page warmer and keep one call to action'
const ANSWER = 'The landing page is warmer.'
/* the page's own name, which gives way first at the head of the column */
const PAGE = 'Page 1'
/* a second canvas, with 99 comments */
const BUSY = 'Ninety-nine notes'
/* a third canvas: what the settings of an element have to say at their longest */
const SETTINGS = 'Settings at their longest'
const WRAPPER = 'a-class-name-that-goes-on-and-on'
const TOKEN = 'color-primary-call-to-action-warm'
const FACES: Record<string, string> = {
  'a text with borders': `<h1 data-doop-id="eltext" data-doop-name="${FRAME}" style="font:800 128px/1.05 Geist;border:100px dashed #aa3311;border-bottom-width:1px;padding:10px 200px 30px 1000px;color:var(--${TOKEN})">Hello</h1>`,
  'an image': `<div class="${WRAPPER}"><img data-doop-id="elpict" data-doop-name="${FRAME}" style="width:1440.55px;height:120px;object-fit:cover;background:rgb(1,2,3)" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></div>`,
  'a column of boxes': `<div data-doop-id="elflex" style="display:flex;flex-direction:column-reverse;flex-wrap:wrap;gap:1000px 1200px;overflow:hidden"><p>One</p><p>Two</p></div>`,
  'a grid': `<div data-doop-id="elgrid" style="display:grid;grid-template-columns:1fr 1fr;gap:1000px 1200px"><p>One</p><p>Two</p></div>`,
}
const WIRES = [
  { on: 'key:ArrowRight', action: 'scroll-to:#one' },
  { on: 'delay:600000', action: 'overlay:gone', transition: 'push-right', duration: 5000 },
  { on: 'press', action: 'url:https://test.dev' },
  { on: 'hover', action: 'close-overlay' },
]
const LONGEST = `<!doctype html><html><head></head><body style="margin:0;display:flex;flex-direction:column;gap:1000px 20px">${Object.values(FACES).join('')}<a data-doop-id="elwire" data-doop-interactions='${JSON.stringify(WIRES)}'>Wired</a></body></html>`
/* the sentence of a tool's line, the one text of ours that ends in "…" when the room is
   short: its own words alone are let be, so the name, the key and the buttons are not */
const TOOL_SENTENCES = [en.stage.howPathDrawn, ptBR.stage.howPathDrawn]
/* what an agent may call its sliders, and the longest values with their units */
const SLIDERS = ['Height of the water at the foot of the mountain', 'Zeit']
/* four options of a frame that is really made, and one as long as an option may be */
const SEASONS = ['Late summer', 'Early spring', 'First snow', 'Golden autumn']
const WEATHERS = ['Snow on the mountain top', 'Clear sky']
const TUNED = `<!doctype html><html><head>
<style data-doop-slider="${SLIDERS[0]}" data-min="0" data-max="100000000" data-step="0.5" data-unit=" millimetres" data-left="16" data-set-by="nobody" data-by="${PERSON}">:root{--water:98765432.5}</style>
<style data-doop-slider="${SLIDERS[1]}" data-min="0" data-max="24" data-step="0.25" data-unit="time">:root{--time:18.75}</style>
<style data-doop-slider="Colour of the water in the evening" data-kind="colour" data-options="#1F5C43,#ffffff,#000000,#1F5C44,#E8C46A,#8A3324" data-set-by="nobody" data-left="#000000">:root{--paint:#1F5C43}</style>
<style data-doop-slider="Colour" data-kind="colour" data-options="#1F5C43,#ffffff,#000000,#1F5C44,#E8C46A,#8A3324">:root{--ink:#1F5C43}</style>
<style data-doop-slider="Season" data-kind="choice" data-options="${SEASONS}">:root{--season:late-summer}</style>
<style data-doop-slider="Weather" data-kind="choice" data-options="${WEATHERS}">:root{--weather:clear-sky}</style>
<style data-doop-slider="${PERSON}" data-kind="switch" data-set-by="nobody" data-left="off">:root{--birds:on}</style>
<style data-doop-slider="Name on the sign over the door" data-kind="word">:root{--sign:"${PERSON} and daughters"}</style>
</head><body><p>Boats</p></body></html>`
/* the longest reason, and an agent with a long name that would like something else for two of them */
const REASON =
  'The mountain and its reflection show best at this height, and boats at the far end of the pier stay above the waterline.'
const asks = (html: string, slider: string, from: string, to: string) =>
  html.replace(`="${slider}"`, `$& data-why="${REASON}"`).replace(from, to)
const ASKED = asks(
  asks(TUNED, SLIDERS[0]!, '98765432.5', '87654321.5'),
  'Colour of the water in the evening',
  '--paint:#1F5C43',
  '--paint:#8A3324',
)
/* two frames that share all of them, and no value. Two numbers with a unit as long as the one above end in "…", and are
   whole under the pointer */
const TUNED_ONE = TUNED.replace(' millimetres', ' mm')
const TUNED_TOO = TUNED_ONE.replace('--water:98765432.5', '--water:12.5')
  .replace('--time:18.75', '--time:6.25')
  .replaceAll('--paint:#1F5C43', '--paint:#8A3324')
  .replace('--ink:#1F5C43', '--ink:#8A3324')
  .replace('--season:late-summer', '--season:first-snow')
  .replace('--weather:clear-sky', '--weather:snow-on-the-mountain-top')
  .replace('--birds:on', '--birds:off')
  .replace(`${PERSON} and daughters`, 'Boats')
const TYPED = [
  ...SLIDERS,
  'Colour of the water in the evening',
  'Name on the sign over the door',
  ...WEATHERS,
  ...TOOL_SENTENCES,
  SETTINGS,
  WRAPPER,
  TOKEN,
  PAGE,
  BUSY,
  PERSON,
  'Wilhelmina',
  EMAIL,
  CANVAS,
  PHONE_FRAME,
  /* the same, as Layers shortens it for the name of an element */
  `${FRAME}, …`,
  FRAME,
  QUESTION,
  ANSWER,
]

describe.skipIf(!findBrowserPath())('the words of the interface', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let person: EditorPerson
  let board: RunBoard
  let frameId: string
  let busy: RunBoard
  let longest: RunBoard
  let longestId: string
  let tunedId: string
  let shared: RunBoard

  beforeAll(async () => {
    rig = await EditorRig.start()
    person = await rig.signUp(EMAIL, PERSON)
    await rig.stub.connect(person.client)
    board = await RunBoard.open(person.client, CANVAS)
    frameId = (await board.addFrame(FRAME)).id
    busy = await RunBoard.open(person.client, BUSY)
    await Promise.all(Array.from({ length: 99 }, (_, at) => busy.comment(`${QUESTION} ${at}`)))
    longest = await RunBoard.open(person.client, SETTINGS)
    const frames = `/api/canvases/${longest.canvasId}/frames`
    const made = await person.client.post(frames, { name: FRAME, width: 1440, height: 900, html: LONGEST })
    longestId = ((await made.json()) as { id: string }).id
    const { user } = (await (await person.client.get('/api/auth/get-session')).json()) as { user: { id: string } }
    /* the first slider was set by this person, the third by somebody who has left */
    const html = TUNED.replace('data-set-by="nobody"', `data-set-by="${user.id}"`)
    const tuned = await person.client.post(frames, { name: FRAME, width: 1440, height: 900, html })
    tunedId = ((await tuned.json()) as { id: string }).id
    await askAbout(tunedId)
    shared = await RunBoard.open(person.client, SETTINGS)
    for (const html of [TUNED_ONE, TUNED_TOO])
      await person.client.post(`/api/canvases/${shared.canvasId}/frames`, {
        name: FRAME,
        width: 1440,
        height: 900,
        html,
      })
    await person.client.post(`/api/canvases/${longest.canvasId}/tokens`, {
      tokens: [{ name: TOKEN, type: 'color', value: '#aa3311' }],
    })
    rig.stub.says((turn) => {
      if (isChatTurn(turn)) return { calls: [startDesign(QUESTION, [frameId])] }
      return turn.since.length === 0
        ? { calls: [editFrame(frameId, `<h1>${FRAME}</h1>`, `<h1>Warmer</h1>`), createFrame(PHONE_FRAME)] }
        : { text: ANSWER }
    })
    await board.runOf(await board.ask(QUESTION), 'needs_review', 'done')
  }, 120_000)

  afterEach(() => rig?.closePages())
  afterAll(() => rig?.stop())

  /** An agent of this person writes the frame with other values and its reasons: two questions wait. */
  async function askAbout(frame: string) {
    const key = (await (await person.client.post('/api/agent-keys', { name: 'drawer' })).json()) as { secret: string }
    const args = { frame_id: frame, html: ASKED, agent_name: PERSON }
    const res = await person.client.req('/mcp', {
      method: 'POST',
      headers: { Accept: 'application/json, text/event-stream', Authorization: `Bearer ${key.secret}` },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'set_frame_html', arguments: args },
      }),
    })
    expect(await res.text()).toContain('waits for an answer')
  }

  type Visit = (path: string) => Promise<Page>

  async function openCanvas(visit: Visit, query = '', on = board, name = CANVAS): Promise<Page> {
    const page = await visit(`/c/${on.canvasId}${query}`)
    await page.waitForSelector('[data-editor-bar]')
    await page.waitForFunction(
      (name) => document.querySelector('[data-canvas-title]')?.textContent?.includes(name),
      {},
      name,
    )
    return page
  }

  /** The settings of one thing on the canvas of the longest ones, once they have read it. */
  async function openSettings(visit: Visit, query: string, ready: string): Promise<Page> {
    const page = await openCanvas(visit, `?frame=${longestId}${query}`, longest, SETTINGS)
    /* a phone has those of a frame alone, in a sheet */
    if (page.viewport()!.width > 900) await page.waitForSelector(`[data-right-column] ${ready}`)
    return page
  }

  /** The rows for several frames, whose two numbers are whole. */
  async function readShared(page: Page): Promise<Page> {
    await page.waitForSelector('[data-tune="shared"]')
    const values = await page.$$eval('[data-tune-number]', (all) =>
      all.map((el) => (el.scrollWidth > el.clientWidth ? `${el.textContent} is cut` : el.textContent)),
    )
    expect(values).toEqual([
      expect.stringMatching(/^12\.5 (to|a) 98765432\.5 mm$/),
      expect.stringMatching(/^6:15 (to|a) 18:45$/),
    ])
    return page
  }

  const SCREENS: Record<string, (visit: Visit) => Promise<Page>> = {
    async Home(visit) {
      const page = await visit('/')
      await page.waitForSelector(`::-p-text(${CANVAS})`)
      return page
    },
    async 'a canvas with a frame picked'(visit) {
      const page = await openCanvas(visit, `?frame=${frameId}`)
      await page.waitForSelector('[data-frame-touched]')
      return page
    },
    async 'the assets of a canvas'(visit) {
      const page = await openCanvas(visit)
      /* a tab of the column on a computer, a view of the sheet on a phone */
      const assets = await page.$('[data-layers-panel] [role="tab"]:nth-of-type(2)')
      if (assets) {
        await assets.click()
        await page.waitForSelector('[data-layers-panel] [role="tablist"] ~ [role="tabpanel"] [role="tablist"]')
        return page
      }
      await page.keyboard.press('l')
      await page.locator('[data-layers-view]').click()
      await page.locator('[role="menuitemradio"]:nth-of-type(2)').click()
      await page.waitForSelector('[role="menu"]', { hidden: true })
      return page
    },
    /* with nothing picked: on a phone, the sheet of what is picked lies over the menu */
    async 'the main menu open'(visit) {
      const page = await openCanvas(visit)
      await page.locator('[data-canvas-title] [aria-haspopup="menu"]').click()
      await page.waitForSelector('[role="menu"]')
      return page
    },
    /* the head at the top right with all it may have to say */
    async '1600% with 99 comments'(visit) {
      const page = await openCanvas(visit, '', busy, BUSY)
      await page.waitForFunction(() => {
        const comments = document.querySelector('[data-head-comments]')
        return !comments || comments.textContent === '99'
      })
      await page.locator('[data-zoom-controls] [aria-haspopup="menu"]').click()
      const level = await page.waitForSelector('[role="menu"] input')
      await level!.click({ count: 3 })
      await page.keyboard.type('1600')
      await page.keyboard.press('Enter')
      await page.waitForSelector('[role="menu"]', { hidden: true })
      await page.waitForFunction(() =>
        [...document.querySelectorAll('[data-zoom-controls] span')].some(
          (el) => el.textContent === '1600%' && el.checkVisibility({ visibilityProperty: true }),
        ),
      )
      return page
    },
    /* on a computer a frame is picked, so the settings take their room at 1024 */
    async 'a path being drawn'(visit) {
      const page = await openCanvas(visit)
      if (page.viewport()!.width > 900) {
        await page.locator('[data-frame-title]').click()
        await page.waitForSelector('[data-frame-touched]')
      }
      await page.keyboard.press('p')
      const middle = await page.$eval('[data-editor-bar]', (el) => {
        const { left, right } = el.getBoundingClientRect()
        return (left + right) / 2
      })
      await page.mouse.click(middle - 30, 200)
      await page.mouse.click(middle + 30, 240)
      await page.waitForSelector('[data-tool-line] button:enabled, [data-drawing-hint] button:enabled')
      return page
    },
    async 'Ask on a thread'(visit) {
      const page = await openCanvas(visit)
      await page.locator('[data-ask]').click()
      /* it opens on the thread this browser had, or on the list of the recent ones */
      const at = await page.waitForSelector('[data-ask-thread], [data-ask-recent]')
      if (await at!.evaluate((el) => el.hasAttribute('data-ask-recent'))) await at!.click()
      await page.waitForSelector('[data-ask-thread] [data-ask-state]')
      return page
    },
    async 'the settings of a frame'(visit) {
      const page = await openSettings(visit, '', '[data-frame-touched]')
      await page.locator('[data-quality-summary]').click()
      return page
    },
    async 'the settings of a frame with sliders'(visit) {
      const page = await openCanvas(visit, `?frame=${tunedId}`, longest, SETTINGS)
      if (page.viewport()!.width <= 900) return page
      const values = await page
        .waitForSelector('[data-tune]')
        .then(() =>
          page.$$eval('[data-tune-number]', (all) =>
            all.map((el) => (el.scrollWidth > el.clientWidth ? `${el.textContent} is cut` : el.textContent)),
          ),
        )
      expect(values).toEqual(['98765432.5 millimetres', '18:45'])
      expect(await page.$$eval('[data-tune-question]', (all) => all.length)).toBe(2)
      /* of the options, the one that is longer than half the group gives way, and no other */
      const cut = await page.$$eval('[data-tune] [role="radio"]', (all) =>
        all.flatMap((el) => (el.scrollWidth > el.clientWidth ? [el.textContent] : [])),
      )
      expect(cut).toEqual([WEATHERS[0]])
      /* and the line above the bar that counts them */
      await page.waitForSelector('[data-tune-says]')
      return page
    },
    ...Object.fromEntries(
      Object.entries(FACES).map(([face, html]) => [
        `the settings of ${face}`,
        (visit: Visit) => openSettings(visit, `&element=${/data-doop-id="([^"]+)"/.exec(html)![1]}`, 'select'),
      ]),
    ),
    async 'the prototype of an element'(visit) {
      const page = await openSettings(visit, '&element=elwire', '[role="tab"]')
      const tab = await page.$('[data-right-column] [role="tab"]:nth-of-type(3)')
      await tab?.click()
      if (tab) await page.waitForSelector('[data-interactions]')
      return page
    },
    async 'the settings of the page'(visit) {
      const page = await openCanvas(visit, '', longest, SETTINGS)
      const tab = await page.$('[data-layers-panel] [role="tab"]:nth-of-type(1)')
      if (!tab) return page
      await tab.click()
      await page.locator('[data-page-id] > [aria-current="page"]').click()
      await page.waitForSelector('[data-right-column="page"]')
      return page
    },
    async 'several frames picked'(visit) {
      const page = await openCanvas(visit)
      if (page.viewport()!.width <= 900) return page
      await page.waitForSelector('[data-right-column="page"]')
      const mod = await page.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))
      await page.keyboard.down(mod)
      await page.keyboard.press('a')
      await page.keyboard.up(mod)
      await page.waitForSelector('[data-right-column="frames"]')
      return page
    },
    async 'the settings of the page with sliders'(visit) {
      const page = await openCanvas(visit, '', shared, SETTINGS)
      return page.viewport()!.width <= 900 ? page : readShared(page)
    },
    async 'several frames picked, with sliders'(visit) {
      const page = await openCanvas(visit, '', shared, SETTINGS)
      if (page.viewport()!.width <= 900) return page
      await page.waitForSelector('[data-tune="shared"]')
      const mod = await page.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))
      await page.keyboard.down(mod)
      await page.keyboard.press('a')
      await page.keyboard.up(mod)
      await page.waitForSelector('[data-right-column="frames"]')
      return readShared(page)
    },
    async 'the hint of a review, columns open'(visit) {
      const page = await openCanvas(visit)
      if (page.viewport()!.width <= 900) return page
      await page.keyboard.press('m')
      await page.waitForSelector('[data-review-hint]')
      return page
    },
    async 'Settings on General'(visit) {
      const page = await visit('/settings?pane=general')
      await page.waitForSelector('[data-slot="settings-card"]')
      return page
    },
    async Share(visit) {
      const page = await openCanvas(visit)
      await page.locator('[data-share]').click()
      await page.waitForSelector('[data-slot="modal"]')
      return page
    },
    async Export(visit) {
      const page = await openCanvas(visit)
      const mod = await page.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))
      await page.keyboard.down(mod)
      await page.keyboard.down('Shift')
      await page.keyboard.press('e')
      await page.keyboard.up('Shift')
      await page.keyboard.up(mod)
      await page.waitForSelector('[data-slot="modal"]')
      return page
    },
  }

  /** A menu closes when its page loses the focus, and a page that opens takes it: these are read one at a time. */
  const NEEDS_FOCUS = ['the main menu open', '1600% with 99 comments']

  /** The faces are in, what enters has entered, and the page holds still. */
  async function settled(page: Page): Promise<void> {
    await page.waitForNetworkIdle({ idleTime: 300, concurrency: 2 })
    await page.evaluate(async () => {
      await document.fonts.ready
      const entrances = document
        .getAnimations()
        .filter((one) => Number.isFinite(one.effect?.getComputedTiming().endTime ?? Infinity))
      await Promise.allSettled(entrances.map((one) => one.finished))
    })
    await nextFrames(page)
  }

  /** The figures of the settings that their field hides: a name or an address may be longer than its field. */
  const cutFigures = (page: Page) =>
    page.$$eval('[data-right-column] input:not([type="color"])', (all) =>
      (all as HTMLInputElement[])
        .filter((el) => /^[-#\d.]/.test(el.value) && el.scrollWidth > el.clientWidth + 1)
        .map((el) => `"${el.value}" is cut in ${el.getAttribute('aria-label')}`),
    )

  /** What is wrong with a screen in one window, each line with its width before it. */
  async function problemsAt({ width, kept }: View, screen: string, locale: Locale): Promise<string[]> {
    const viewport = { width, height: HEIGHTS[width] ?? 900 }
    const page = await SCREENS[screen]!(async (path) => {
      const opened = await person.visit(path, viewport, locale, kept)
      opened.setDefaultTimeout(15_000)
      return opened
    })
    await settled(page)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${screen} ${locale} ${width}${kept ? ' floating' : ''}.png` })
    return [...(await cutWords(page, TYPED)), ...(await cutFigures(page))].map((problem) => `${width}px: ${problem}`)
  }

  const cases = LOCALES.flatMap((locale) => Object.keys(SCREENS).map((screen) => ({ screen, locale })))
  it.each(cases)('are whole on $screen, in $locale', async ({ screen, locale }) => {
    const problems: string[] = []
    const views = AT_THE_RIGHT.test(screen) ? [...VIEWS, ...NARROW] : VIEWS
    if (NEEDS_FOCUS.includes(screen))
      for (const view of views) problems.push(...(await problemsAt(view, screen, locale)))
    else problems.push(...(await Promise.all(views.map((view) => problemsAt(view, screen, locale)))).flat())
    expect(problems, problems.join('\n')).toEqual([])
  })
})

/* the measure itself: what it catches, and what it lets be */
describe.skipIf(!findBrowserPath())('what counts as a cut word', () => {
  const pages = pagePerTest()
  const ELLIPSIS = 'overflow:hidden;white-space:nowrap;text-overflow:ellipsis'

  async function read(body: string) {
    const page = await pages.open()
    await page.setViewport({ width: 600, height: 400 })
    await page.setContent(`<body style="margin:0;font:13px/18px sans-serif">${body}</body>`)
    return cutWords(page, ['Wilhelmina'])
  }

  it.each([
    ['a word that ends in an ellipsis', `<p style="width:40px;${ELLIPSIS}">Appearance settings</p>`],
    ['a word a box hides', '<p style="width:40px;overflow:hidden;white-space:nowrap">Appearance settings</p>'],
    ['a typed name with no ellipsis', '<p style="width:30px;overflow:hidden">Wilhelmina</p>'],
    [
      'a word of ours cut beside a typed name',
      `<button style="display:block;width:150px;${ELLIPSIS}">Wilhelmina <span>Appearance settings</span></button>`,
    ],
    ['a word of ours cut after a typed name', `<p style="width:90px;${ELLIPSIS}">Wilhelmina, who can edit</p>`],
    ['a word of ours cut before a typed name', `<p style="width:40px;${ELLIPSIS}">Everyone in Wilhelmina</p>`],
    ['a word out of its row', '<p style="width:40px;white-space:nowrap">Appearance settings</p>'],
    ['a button out of its row', '<div style="width:40px"><button style="width:90px">Save</button></div>'],
    ['two lines in a row made for one', '<p style="width:70px;height:18px">Appearance settings</p>'],
    ['a menu out of the window', '<p style="position:fixed;left:560px;white-space:nowrap">Appearance settings</p>'],
    [
      'a list that also scrolls sideways',
      '<div style="width:60px;height:80px;overflow:auto"><p style="white-space:nowrap">Appearance settings</p></div>',
    ],
    ['a placeholder', '<input style="width:40px" placeholder="Search your canvases" />'],
    ['the choice of a select', '<select style="width:40px"><option>Portuguese, Brazil</option></select>'],
  ])('reports %s', async (_what, body) => {
    expect(await read(body)).not.toEqual([])
  })

  it.each([
    ['a word with room', '<p style="width:200px">Appearance settings</p>'],
    ['a typed name that ends in an ellipsis', `<p style="width:40px;${ELLIPSIS}">Wilhelmina</p>`],
    ['a typed name cut after a word of ours', `<p style="width:110px;${ELLIPSIS}">Everyone in Wilhelmina</p>`],
    [
      'a typed name that comes as a node for each letter',
      `<p style="width:40px;${ELLIPSIS}"><span>Wilhel</span><span>mina</span></p>`,
    ],
    ['a list that scrolls down', '<div style="height:40px;overflow-y:auto"><p>One</p><p>Two</p><p>Three</p></div>'],
    [
      'a row that scrolls sideways on purpose',
      '<div style="width:60px;overflow-x:auto;scrollbar-width:none"><span style="white-space:nowrap">Appearance settings</span></div>',
    ],
    [
      'words for a screen reader',
      '<p style="position:absolute;width:1px;height:1px;overflow:hidden;white-space:nowrap">Appearance</p>',
    ],
  ])('lets be %s', async (_what, body) => {
    const problems = await read(body)
    expect(problems, problems.join('\n')).toEqual([])
  })
})
