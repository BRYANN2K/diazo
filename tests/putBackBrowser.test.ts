import type { Page } from 'puppeteer-core'
import { beforeEach, describe, expect, it } from 'vitest'
import type { PutBackFacts } from '../shared/putBack'
import type { ElementComment, Frame } from '../shared/types'
import { findBrowserPath } from '../server/screenshot'
import { fixtureUrl, nextFrames, pagePerTest } from './browser'
import { canvasFrame, prepareCanvasPage } from './canvasPageFixture'

/* "Look at before" and "Put it back" (src/components/PutBackLines.tsx), in the page of the canvas
   with a real pointer, a real finger and real keys. The menu of the comment opens on a button
   (tests/fixtures/putBackDoor.html), and the server is stubbed: what it does is proven in
   tests/reviewLoop.test.ts, and the menu of the pin in tests/solvedPinBrowser.test.ts. */

const doc = (title: string) =>
  `<!doctype html><html><head><style>body { margin: 0 } h1 { margin: 40px; height: 80px }</style></head><body><h1>${title}</h1></body></html>`
const FRAMES: Frame[] = [
  { ...canvasFrame({ id: 'one', name: 'One', x: 0, y: 0, width: 600, height: 400 }), html: doc('After') },
  { ...canvasFrame({ id: 'two', name: 'Made', x: 700, y: 0, width: 300, height: 400 }), html: doc('Made') },
]
const ink = [
  { x: 60, y: 200 },
  { x: 260, y: 230 },
]
const inkBox = { x: 60, y: 200, width: 200, height: 30 }
const COMMENT: ElementComment = {
  id: 'bigger',
  canvasId: 'c',
  from: 'Tester',
  text: 'Bigger',
  snippet: '',
  at: 1,
  claimedBy: 'Claude Code',
  resolvedBy: 'Claude Code',
  resolvedAt: 2,
  ink: {
    frameId: 'one',
    strokes: [{ kind: 'pen', points: ink }],
    bbox: inkBox,
    local: [ink],
    localBbox: inkBox,
    turn: 0,
  },
}
const FACTS: PutBackFacts = {
  told: 'as-told',
  before: [{ frameId: 'one', versionId: 'v1' }, { frameId: 'two' }],
  along: [],
  since: { commentIds: [], agents: [] },
  changedBy: [],
  goingComments: 0,
}
const LOOK = '[data-look-before]'
const PUT = '[data-put-back]'
const MENU = '[role="menu"]'
/* the key of a shortcut, on the computer that runs this */
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'
const DOOR = '[data-menu-door]'
const DIALOG = '[data-slot="confirm-dialog"]'

describe.skipIf(!findBrowserPath())('look at before, and put it back', { timeout: 30_000 }, () => {
  const pages = pagePerTest()
  let page: Page
  let facts: PutBackFacts
  /** what the page asked the server to change */
  let sent: { path: string; body: unknown }[]

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(8_000)
    facts = FACTS
    sent = []
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname
      if (request.method() === 'GET' || !path.startsWith('/api/') || /\/(lint|checks)$/.test(path)) return
      sent.push({ path, body: JSON.parse(request.postData() ?? 'null') as unknown })
    })
    await prepareCanvasPage(page, undefined, (path) => {
      if (path === '/api/frames/one/versions/v1') return { html: doc('Before') }
      if (path === '/api/canvases/c/put-back')
        return {
          facts,
          restored: [{ frame: { ...FRAMES[0]!, html: doc('Before'), updatedAt: 3 }, replaced: { html: doc('After') } }],
          deleted: [],
        }
      return undefined
    })
    await page.setViewport({ width: 1440, height: 900, hasTouch: true })
    await page.goto(fixtureUrl('putBackDoor.html?comment=bigger'))
    await page.waitForFunction(() => !!window.canvasPageHarness && !!document.querySelector('.stage'))
    await page.evaluate(
      (frames, comment) => {
        window.canvasPageHarness.set({ columnOpen: false, rightColumnOpen: false })
        window.canvasPageHarness.seed(frames)
        window.canvasPageHarness.set({ comments: [comment] })
      },
      FRAMES,
      COMMENT,
    )
    await expect.poll(() => title('One')).toBe('After')
    await expect.poll(() => title('Made')).toBe('Made')
  })

  const documentOf = async (name: string) => (await (await page.$(`iframe[title="${name}"]`))!.contentFrame())!
  const title = async (name: string) =>
    (await documentOf(name)).evaluate(() => document.querySelector('h1')?.textContent)
  const isThere = (name: string) =>
    page.$eval(`iframe[title="${name}"]`, (el) => getComputedStyle(el).visibility === 'visible')
  const inkShown = () => page.$$eval('[data-ink-sheet] path', (all) => all.length)
  const places = () =>
    page.$$eval('[data-frame-surface], [role="menu"]', (all) =>
      all.map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect()
        /* the menu grows in: a part of a pixel is no move */
        return [x, y, width, height].map(Math.round)
      }),
    )
  const ready = () => page.waitForSelector(`${LOOK}:not([aria-disabled])`)
  async function openMenu() {
    await page.click(DOOR, { button: 'right' })
    await ready()
    await nextFrames(page)
  }
  async function middle(selector: string) {
    const box = (await (await page.$(selector))!.boundingBox())!
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  async function shows(which: 'before' | 'now') {
    await expect.poll(() => title('One')).toBe(which === 'before' ? 'Before' : 'After')
    await expect.poll(() => isThere('Made')).toBe(which === 'now')
    await expect.poll(async () => (await inkShown()) > 0).toBe(which === 'before')
  }

  it('the two lines stand first and last, and the pointer held shows the page as it was', async () => {
    await openMenu()
    const lines = await page.$$eval(`${MENU} [role="menuitem"]`, (all) => all.map((el) => el.textContent))
    expect(lines).toEqual([
      'Look at beforeAs long as you press',
      'Open again',
      'Go to it',
      'Copy the link',
      'Put it back',
    ])
    await shows('now')
    /* the same document, not one loaded again */
    await (await documentOf('One')).evaluate(() => Object.assign(window, { kept: true }))
    const before = await places()

    const at = await middle(LOOK)
    await page.mouse.move(at.x, at.y)
    await page.mouse.down()
    await shows('before')
    expect(await places()).toEqual(before)
    /* the pointer wanders off the menu and off the line: the press goes on */
    await page.mouse.move(1200, 800)
    await nextFrames(page)
    await shows('before')
    /* somebody changes the page meanwhile: it shows when one lets go */
    await page.evaluate(
      (html) =>
        window.canvasPageHarness
          .get()
          .upsertFrame({ ...window.canvasPageHarness.get().canvas!.frames[0]!, html, updatedAt: 2 }),
      doc('Meanwhile'),
    )
    await nextFrames(page)
    await shows('before')
    await page.mouse.up()
    await expect.poll(() => title('One')).toBe('Meanwhile')
    await expect.poll(() => isThere('Made')).toBe(true)
    await expect.poll(inkShown).toBe(0)
    expect(await places()).toEqual(before)
    expect(await (await documentOf('One')).evaluate(() => (window as unknown as { kept?: boolean }).kept)).toBe(true)
    expect(sent).toEqual([])
  })

  it('a press that began elsewhere and ends on the line shows nothing', async () => {
    const trigger = await middle(DOOR)
    await page.mouse.move(trigger.x, trigger.y)
    await page.mouse.down({ button: 'right' })
    await ready()
    await nextFrames(page)
    const at = await middle(LOOK)
    await page.mouse.move(at.x, at.y)
    await page.mouse.up({ button: 'right' })
    await nextFrames(page)
    await shows('now')
  })

  it('a finger held shows it, and lifted gives the page of now back', async () => {
    await openMenu()
    const at = await middle(LOOK)
    const finger = await page.touchscreen.touchStart(at.x, at.y)
    await shows('before')
    await finger.end()
    await shows('now')
    expect(await page.$(MENU)).not.toBeNull()
    expect(sent).toEqual([])
  })

  it('Enter and the space bar held show it, one press however often the key repeats', async () => {
    await openMenu()
    await page.keyboard.press('ArrowDown')
    await page.waitForFunction(() => document.activeElement?.matches('[data-look-before]'))
    for (const key of ['Enter', 'Space'] as const) {
      await page.keyboard.down(key)
      await shows('before')
      await page.keyboard.down(key)
      await nextFrames(page)
      await shows('before')
      await page.keyboard.up(key)
      await shows('now')
      expect(await page.$(MENU)).not.toBeNull()
    }
    await page.keyboard.down('Enter')
    await shows('before')
    await page.keyboard.press('Escape')
    await shows('now')
    await page.keyboard.up('Enter')
    expect(sent).toEqual([])
  })

  it('the page of now is back when the window or the tab is left, and a screen reader presses twice', async () => {
    await openMenu()
    const at = await middle(LOOK)
    for (const leave of ['blur', 'visibilitychange']) {
      await page.mouse.move(at.x, at.y)
      await page.mouse.down()
      await shows('before')
      await page.evaluate((type) => {
        if (type === 'blur') return window.dispatchEvent(new Event('blur'))
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
        document.dispatchEvent(new Event('visibilitychange'))
        Reflect.deleteProperty(document, 'hidden')
      }, leave)
      await shows('now')
      await page.mouse.up()
      await nextFrames(page)
      await shows('now')
      /* the menu may have closed by itself, which gives the page of now back too */
      if (!(await page.$(MENU))) await openMenu()
    }
    /* a screen reader cannot hold: its press is a click and no more */
    await page.$eval(LOOK, (el) => (el as HTMLElement).click())
    await shows('before')
    expect(await page.$eval(LOOK, (el) => el.textContent)).toContain('Press again to come back')
    await page.$eval(LOOK, (el) => (el as HTMLElement).click())
    await shows('now')
  })

  it('asks by name before it takes a change away, then puts back, and ⌘Z brings the work back', async () => {
    facts = { ...FACTS, changedBy: [{ name: 'Inès', isYou: false }] }
    await openMenu()
    await page.click(PUT)
    await page.waitForSelector(DIALOG)
    const asked = await page.$eval(DIALOG, (el) => el.textContent)
    expect(asked).toContain('Inès changed this frame since. Putting it back takes that away too.')
    const buttons = () => page.$$(`${DIALOG} button:not([data-slot="confirm-dialog-close"])`)
    expect(await Promise.all((await buttons()).map((b) => b.evaluate((el) => el.textContent)))).toEqual([
      'Cancel',
      'Put it back',
    ])
    await (await buttons())[0]!.click()
    await page.waitForSelector(DIALOG, { hidden: true })
    expect(sent).toEqual([])

    await openMenu()
    await page.click(PUT)
    await page.waitForSelector(DIALOG)
    await (await buttons())[1]!.click()
    await expect.poll(() => title('One')).toBe('Before')
    expect(sent).toEqual([
      { path: '/api/canvases/c/put-back', body: expect.objectContaining({ commentIds: ['bigger'], told: 'as-told' }) },
    ])
    await page.waitForSelector(DIALOG, { hidden: true })
    await page.keyboard.down(MOD)
    await page.keyboard.press('z')
    await page.keyboard.up(MOD)
    await expect.poll(() => title('One')).toBe('After')
    await expect.poll(() => sent.map((s) => s.path)).toContain('/api/frames/one')
  })

  it('"Put it back" is off while an agent is on the page, its tip says why, and one may still look', async () => {
    facts = { ...FACTS, busy: 'Claude Code' }
    await openMenu()
    expect(await page.$eval(PUT, (el) => el.getAttribute('aria-disabled'))).toBe('true')
    await page.hover(PUT)
    await page.waitForSelector('[data-slot="tooltip"]')
    expect(await page.$eval('[data-slot="tooltip"]', (el) => el.textContent)).toContain(
      'Claude Code is still on this page.',
    )
    await page.click(PUT)
    await nextFrames(page)
    expect(await page.$(DIALOG)).toBeNull()
    expect(sent).toEqual([])
    const at = await middle(LOOK)
    await page.mouse.move(at.x, at.y)
    await page.mouse.down()
    await shows('before')
    await page.mouse.up()
    await shows('now')
  })
})
