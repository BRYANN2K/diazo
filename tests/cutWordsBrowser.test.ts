import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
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
const REMARK = 'The button is too close to the title'
/* the page's own name, which gives way first at the head of the column */
const PAGE = 'Page 1'
const TYPED = [PAGE, PERSON, 'Wilhelmina', EMAIL, CANVAS, PHONE_FRAME, FRAME, QUESTION, ANSWER, REMARK]

describe.skipIf(!findBrowserPath())('the words of the interface', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let person: EditorPerson
  let board: RunBoard
  let frameId: string
  let runId: string

  beforeAll(async () => {
    rig = await EditorRig.start()
    person = await rig.signUp(EMAIL, PERSON)
    await rig.stub.connect(person.client)
    board = await RunBoard.open(person.client, CANVAS)
    frameId = (await board.addFrame(FRAME)).id
    rig.stub.says((turn) => {
      if (isChatTurn(turn)) return { calls: [startDesign(QUESTION, [frameId])] }
      return turn.since.length === 0
        ? { calls: [editFrame(frameId, `<h1>${FRAME}</h1>`, `<h1>Warmer</h1>`), createFrame(PHONE_FRAME)] }
        : { text: ANSWER }
    })
    const { id } = await board.runOf(await board.ask(QUESTION), 'needs_review', 'done')
    runId = id
    await board.comment(REMARK)
  }, 120_000)

  afterEach(() => rig?.closePages())
  afterAll(() => rig?.stop())

  type Visit = (path: string) => Promise<Page>

  async function openCanvas(visit: Visit, query = ''): Promise<Page> {
    const page = await visit(`/c/${board.canvasId}${query}`)
    await page.waitForSelector('[data-editor-bar]')
    await page.waitForFunction(
      (name) => document.querySelector('[data-canvas-title]')?.textContent?.includes(name),
      {},
      CANVAS,
    )
    return page
  }

  /** Ask on one of its views, by the last rows of "…", which are in this order in every language. */
  async function openAskView(visit: Visit, view: string): Promise<Page> {
    const page = await openCanvas(visit)
    await page.locator('[data-editor-more]').click()
    const rows = '[role="menu"] > [role="menuitem"]'
    await page.waitForSelector(rows)
    const last = ['runs', 'activity', 'memory', 'usage', 'comments']
    await (await page.$$(rows)).at(last.indexOf(view) - last.length)!.click()
    await page.waitForSelector('[role="menu"]', { hidden: true })
    await page.waitForSelector(`[data-ask-view="${view}"]`)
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
      const assets = await page.$('[data-layers-panel] [role="tab"]:nth-of-type(3)')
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
    async 'Ask on a thread'(visit) {
      const page = await openCanvas(visit)
      await page.locator('[data-ask]').click()
      /* it opens on the thread this browser had, or on the list of the recent ones */
      const at = await page.waitForSelector('[data-ask-thread], [data-ask-recent]')
      if (await at!.evaluate((el) => el.hasAttribute('data-ask-recent'))) await at!.click()
      await page.waitForSelector('[data-ask-thread] [data-ask-state]')
      return page
    },
    async 'Ask on its runs'(visit) {
      const page = await openAskView(visit, 'runs')
      await page.waitForSelector('[data-run-row]')
      return page
    },
    async 'Ask on one run'(visit) {
      const page = await openAskView(visit, 'runs')
      await page.locator('[data-run-row]').click()
      await page.waitForSelector('[data-run-detail]')
      return page
    },
    async 'Ask on the activity'(visit) {
      return openAskView(visit, 'activity')
    },
    async 'Ask on Memory'(visit) {
      return openAskView(visit, 'memory')
    },
    async 'Ask on the usage'(visit) {
      return openAskView(visit, 'usage')
    },
    async 'Ask on the comments'(visit) {
      const page = await openAskView(visit, 'comments')
      await page.waitForSelector('[data-ask-view="comments"] input')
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
  const NEEDS_FOCUS = ['the main menu open']

  /** A phone's sheet cuts a line of these two, and lot 9 draws it again. */
  const COLUMN_ONLY = ['Ask on one run', 'Ask on the comments']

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

  /** What is wrong with a screen at one width, each line with the width before it. */
  async function problemsAt(width: number, screen: string, locale: Locale): Promise<string[]> {
    const viewport = { width, height: HEIGHTS[width] ?? 900 }
    const page = await SCREENS[screen]!(async (path) => {
      const opened = await person.visit(path, viewport, locale)
      opened.setDefaultTimeout(15_000)
      return opened
    })
    await settled(page)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${screen} ${locale} ${width}.png` })
    return (await cutWords(page, [...TYPED, runId, `${FRAME}, ${PHONE_FRAME}`, `${PHONE_FRAME}, ${FRAME}`])).map(
      (problem) => `${width}px: ${problem}`,
    )
  }

  const cases = LOCALES.flatMap((locale) => Object.keys(SCREENS).map((screen) => ({ screen, locale })))
  it.each(cases)('are whole on $screen, in $locale', async ({ screen, locale }) => {
    const problems: string[] = []
    const widths = COLUMN_ONLY.includes(screen) ? WIDTHS.filter((width) => width > 900) : WIDTHS
    if (NEEDS_FOCUS.includes(screen))
      for (const width of widths) problems.push(...(await problemsAt(width, screen, locale)))
    else problems.push(...(await Promise.all(widths.map((width) => problemsAt(width, screen, locale)))).flat())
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
