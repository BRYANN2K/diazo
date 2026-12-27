import { beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { nextFrames, pagePerTest } from './browser'
import { BAR, CARDS, CHIP, COMMENT_LINE, LINE, MORE, draftReview, groupOf, runs, still } from './barStackRig'
import { COMMENTS, FLOATING, HEAD, PLAY, SHARE, ZOOM, boxOf, headOf, type Box } from './rightHeadRig'

/* What stands above the bar of the editor (docs/design/interface.md, "The
   editor"): from the bar up, the line of a tool, the chip of a review, the cards
   of the agents. All of it at once, as high as it gets. Where the notices go is in
   noticeLiftBrowser.test.ts. */

const PARTS = {
  line: LINE,
  comment: COMMENT_LINE,
  chip: CHIP,
  cards: CARDS,
}
type Part = keyof typeof PARTS

describe.skipIf(!findBrowserPath())('what stands above the bar', { timeout: 30_000 }, () => {
  const pages = pagePerTest()
  let page: Page
  let head: ReturnType<typeof headOf>

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(5_000)
    head = headOf(page)
  })

  /** Two points of a path, in the empty canvas over the frames. */
  async function drawPath() {
    await page.keyboard.press('p')
    const { left, right } = await boxOf(page, BAR)
    const x = (left + right) / 2
    await page.mouse.click(x - 60, 90)
    await page.mouse.click(x + 60, 110)
  }
  async function everything(options: Parameters<typeof head.open>[0] = {}, count = 5) {
    await head.open(options)
    /* the page under the pointer is empty at the top: the stack is over the frames */
    await head.set({ ...draftReview, ...runs(count), viewport: { x: 400, y: 700, zoom: 0.36 } })
    await drawPath()
    await still(page)
  }
  /** Each part on the screen, from the bar up. */
  async function stack(): Promise<[Part, Box][]> {
    const all = await Promise.all(
      Object.entries(PARTS).map(async ([part, selector]) => [part, await groupOf(page, selector)] as const),
    )
    return all.filter((one): one is [Part, Box] => !!one[1]).sort((a, b) => b[1].bottom - a[1].bottom)
  }
  /** In this order, 12px apart, on the middle of the bar, and under the heads. */
  async function expectStack(parts: Part[]) {
    const seen = await stack()
    expect(seen.map(([part]) => part)).toEqual(parts)
    const bar = await boxOf(page, BAR)
    let under = bar.top
    for (const [part, box] of seen) {
      expect(under - box.bottom, `under the ${part}`).toBeCloseTo(12, 0)
      expect(Math.abs((box.left + box.right - bar.left - bar.right) / 2), `middle of the ${part}`).toBeLessThan(1)
      under = box.top
    }
    expect(under).toBeGreaterThanOrEqual((await boxOf(page, HEAD)).bottom)
  }

  it.each([1440, 1024])('has everything at once in its order at %ipx, 12px apart, under the heads', async (width) => {
    await everything({ width })
    await expectStack(['line', 'chip', 'cards'])
    expect(await page.$eval(MORE, (el) => el.textContent)).toBe('3 more')
    expect(await page.$$('[data-run-card]')).toHaveLength(2)
  })

  it('has the line of a commenter in the place of a tool’s, under the chip of a review', async () => {
    await head.open()
    await head.canvas({ role: 'comment' })
    await head.set({ ...draftReview, ...runs(5), viewport: { x: 400, y: 700, zoom: 0.36 } })
    await still(page)
    await expectStack(['comment', 'chip', 'cards'])
    await page.click(`${COMMENT_LINE} button`)
    await still(page)
    await expectStack(['chip', 'cards'])
  })

  it('stands on the middle of the room between two open columns, floating or not', async () => {
    for (const storage of [undefined, FLOATING]) {
      await everything({ width: 1100, storage })
      await head.set({ selectedId: 'one', selectedIds: ['one'], tool: 'path' })
      await still(page)
      const bar = await boxOf(page, BAR)
      const seen = await stack()
      /* the settings are open, and the cards stay whole */
      expect(seen.map(([part]) => part)).toEqual(['line', 'chip', 'cards'])
      const [left, right] = [await boxOf(page, '[data-layers-panel]'), await boxOf(page, '[data-right-column]')]
      for (const [part, box] of seen) {
        expect(box.left, part).toBeGreaterThan(left.right)
        expect(box.right, part).toBeLessThan(right.left)
        expect(Math.abs((box.left + box.right - bar.left - bar.right) / 2), part).toBeLessThan(1)
      }
    }
  })

  it('follows what comes and goes under it', async () => {
    /* two cards and no "n more" over them */
    await everything({}, 2)
    await page.keyboard.press('Escape')
    await still(page)
    await expectStack(['chip', 'cards'])
    await head.set({ reviews: [], comments: [] })
    await still(page)
    await expectStack(['cards'])
    await head.set({ runs: [] })
    await page.waitForSelector(CARDS, { hidden: true })
    await expectStack([])
  })

  it('stands over the timeline of a film', async () => {
    await head.open()
    await head.set({ ...draftReview, ...runs(5), viewport: { x: 400, y: 700, zoom: 0.36 } })
    const before = (await boxOf(page, BAR)).bottom
    await page.click(`${BAR} [aria-label="More"]`)
    await page.locator('[role="menuitemcheckbox"]::-p-text(Motion)').click()
    await page.waitForFunction(
      (bar, before) => document.querySelector(bar)!.getBoundingClientRect().bottom < before,
      {},
      BAR,
      before,
    )
    await drawPath()
    await still(page)
    await expectStack(['line', 'chip', 'cards'])
  })

  it('lets the pointer reach the canvas between two things and beside them', async () => {
    await everything()
    const at = (await stack()).map(([, box]) => box)
    const under = await page.evaluate(
      (points) => points.map(([x, y]) => !!document.elementFromPoint(x!, y!)?.closest('.stage')),
      at.flatMap((box, index) => [
        [(box.left + box.right) / 2, box.bottom + 6],
        /* the line lets the pointer through its words too */
        ...(index === 0 ? [[box.left + 40, box.top + 16]] : []),
        [box.left - 6, (box.top + box.bottom) / 2],
        [box.right + 6, (box.top + box.bottom) / 2],
      ]),
    )
    expect(under).not.toContain(false)
  })

  it('gives way to Ask: the line stays under the sheet, in the window', async () => {
    for (const height of [900, 600]) {
      await everything({ height })
      /* its key: the pointer would leave the path */
      await page.click('[data-ask]')
      await page.waitForSelector('[data-ask-sheet]')
      await still(page)
      const [bar, line, sheet] = [
        await boxOf(page, BAR),
        await boxOf(page, LINE),
        await boxOf(page, '[data-ask-sheet]'),
      ]
      expect(bar.top - line.bottom).toBeCloseTo(12, 0)
      expect(line.top - sheet.bottom).toBeCloseTo(12, 0)
      expect(sheet.top).toBeGreaterThanOrEqual(0)
      expect(await stack()).not.toContainEqual(['chip', expect.anything()])
      for (const [part, box] of await stack()) expect(box.top, part).toBeGreaterThanOrEqual(0)
    }
  })

  it('leaves the heads in reach of the pointer', async () => {
    await everything({ width: 1024, height: 600 })
    const inReach = await page.evaluate(
      (all) =>
        all.map((selector) => {
          const el = document.querySelector(selector)!
          const { x, y, width, height } = el.getBoundingClientRect()
          return el.contains(document.elementFromPoint(x + width / 2, y + height / 2))
        }),
      [ZOOM, COMMENTS, PLAY, SHARE],
    )
    expect(inReach).toEqual([true, true, true, true])
    await nextFrames(page)
  })
})
