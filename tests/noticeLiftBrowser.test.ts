import { appendFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { en } from '../src/lib/i18n/en'
import { findBrowserPath } from '../server/screenshot'
import { entered, nextFrames, pagePerTest } from './browser'
import {
  ASKS,
  CARDS,
  CHIP,
  COMMENT_LINE,
  LINE,
  NOTICE,
  VERSION,
  boxesOf,
  draftReview,
  newVersion,
  runs,
} from './barStackRig'
import { COMPOSITION, headOf, type Box } from './rightHeadRig'

/* The notices and the card of a new version keep the bottom right corner, and
   cover nothing of what stands above the bar: where one would, they go up. */

const NOTE = '[data-access-note="bar"]'
const HINT = '[data-review-hint]'
/** the key of the line that asks, until somebody has opened it */
const KEY = '[data-ask-hint]'
const STANDS = [ASKS, KEY, LINE, COMMENT_LINE, NOTE, HINT, CHIP, CARDS].join(', ')
const SHORT = 'Saved'
/* what a refused drawing says, and an answer of the server as long as a notice gets */
const LONGEST = 'Couldn’t add the drawing: its frame was deleted, locked, or hidden. '.repeat(2).trim()
/** what they stand on in the corner: the top of the bar */
const CORNER = 60

/** Two boxes with something in common. */
const meet = (a: Box, b: Box) =>
  a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5

type Head = ReturnType<typeof headOf>
type State = (head: Head) => Promise<void>
const view = { viewport: { x: 400, y: 700, zoom: 0.36 } }
const ABOVE: Record<string, { guest?: boolean; selector: string; state: State }> = {
  'the line of a tool': { selector: LINE, state: (head) => head.set({ tool: 'rectangle' }) },
  'the key of the line that asks': {
    selector: KEY,
    state: (head) => head.set({ selectedId: 'one', selectedIds: ['one'] }),
  },
  'the line of a commenter': { selector: COMMENT_LINE, state: (head) => head.canvas({ role: 'comment' }) },
  'the note of a guest': { guest: true, selector: NOTE, state: (head) => head.canvas({ role: 'view' }) },
  'the hint of Mark': { selector: HINT, state: (head) => head.set({ tool: 'mark' }) },
  'the chip of a review': { selector: CHIP, state: (head) => head.set({ ...draftReview, ...view }) },
  'two cards': { selector: CARDS, state: (head) => head.set(runs(2)) },
  'all of it': {
    selector: CARDS,
    state: (head) => head.set({ ...draftReview, ...runs(5), ...view, tool: 'rectangle' }),
  },
}
const notice = (text: string) => ({ notice: { text, at: 1 } })
const SAID: Record<string, object> = {
  nothing: {},
  'a short notice': notice(SHORT),
  'the longest notice': notice(LONGEST),
  'two notices': { ...notice(LONGEST), updateReady: true },
}

describe.skipIf(!findBrowserPath())('the notices, beside what stands above the bar', { timeout: 60_000 }, () => {
  const pages = pagePerTest()
  let page: Page

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(5_000)
  })

  /** Where they are once everything has come in and their glide has ended. */
  async function settled(): Promise<{ said: Box[]; stands: Box[] }> {
    await nextFrames(page)
    /* ended by hand: waited for, the hundreds of them would take minutes */
    await page.evaluate(() => {
      for (const one of document.getAnimations())
        if (Number.isFinite(one.effect!.getComputedTiming().endTime)) one.finish()
    })
    await nextFrames(page)
    return { said: await boxesOf(page, `${NOTICE}, ${VERSION}`), stands: await boxesOf(page, STANDS) }
  }
  /** They cover nothing, and they are up only where the corner would cover something. */
  async function expectClear(what: string, height = 900) {
    const { said, stands } = await settled()
    const covers = (boxes: Box[]) => boxes.some((one) => stands.some((other) => meet(one, other)))
    const place = await page.evaluate(() =>
      Number.parseFloat(document.documentElement.style.getPropertyValue('--float-bottom')),
    )
    expect(said.length, what).toBeGreaterThan(0)
    expect(covers(said), what).toBe(false)
    const up = place - CORNER
    const down = said.map((one) => ({ ...one, top: one.top + up, bottom: one.bottom + up }))
    expect(up > 0, `${what}, up ${up}`).toBe(covers(down))
    for (const one of said) expect(one.top, what).toBeGreaterThanOrEqual(0)
    if (up)
      expect(
        said.some((one) => stands.some((other) => Math.abs(other.top - one.bottom - 12) < 0.6)),
        what,
      ).toBe(true)
    expect(Math.min(...said.map((one) => height - one.bottom)), what).toBeGreaterThanOrEqual(CORNER)
    return up
  }

  describe.each(Object.keys(ABOVE))('with %s', (above) => {
    it.each([1440, 1024, 901])('covers nothing at %ipx, the column open or closed', async (width) => {
      const { guest = false, selector, state } = ABOVE[above]!
      const seen: string[] = []
      for (const version of [false, true]) {
        page = await pages.open()
        const head = headOf(page, version ? newVersion : undefined)
        await head.open({ width, guest })
        await state(head)
        for (const column of ['open', 'closed']) {
          if (column === 'closed') await page.keyboard.press('l')
          if (version) await page.waitForSelector(VERSION)
          if (selector !== NOTE || column === 'closed') await page.waitForSelector(selector)
          for (const [said, words] of Object.entries(SAID)) {
            if (!version && said === 'nothing') continue
            await head.set({ notice: null, updateReady: false, ...words })
            const what = `${said}${version ? ' and the card' : ''}, column ${column}`
            seen.push(`${what}: up ${await expectClear(what)}`)
          }
        }
      }
      if (process.env.LIFT_LOG) appendFileSync(process.env.LIFT_LOG, `${above}, ${width}\n  ${seen.join('\n  ')}\n`)
    })
  })

  it('goes up when a card comes under a notice that is there, and comes back down', async () => {
    const head = headOf(page)
    await head.open({ width: 1024 })
    await head.set(notice(LONGEST))
    expect(await expectClear('alone')).toBe(0)
    await head.set(runs(2))
    expect(await expectClear('with two cards')).toBeGreaterThan(0)
    await head.set({ runs: [], tool: 'rectangle' })
    await page.waitForSelector(CARDS, { hidden: true })
    expect(await expectClear('with a line')).toBeGreaterThan(0)
    /* a shorter line is not a change of size for the bar's dock */
    await head.set({ tool: 'select' })
    expect(await expectClear('alone again')).toBe(0)
  })

  it('goes over the line that asks while it stands on the bar, and back down with it', async () => {
    const head = headOf(page)
    for (const width of [1024, 1440]) {
      await head.open({ width })
      await head.set(notice(LONGEST))
      expect(await expectClear('alone')).toBe(0)
      await page.keyboard.press('/')
      await page.waitForSelector(`${ASKS}[data-side="bar"]:not(.opacity-0)`)
      /* at 1440 it is clear of a short one, which stays */
      expect(await expectClear('with the line')).toBeGreaterThan(0)
      if (width === 1440) {
        await head.set(notice(SHORT))
        expect(await expectClear('a short one')).toBe(0)
      }
      await page.keyboard.press('Escape')
      await page.waitForSelector(ASKS, { hidden: true })
      expect(await expectClear('without the line')).toBe(0)
    }
  })

  /* the card of a new version may then lie on the head, and its cross puts it away */
  it('covers nothing above the bar in a low window either', async () => {
    const head = headOf(page, newVersion)
    for (const height of [760, 680, 600]) {
      await head.open({ width: 1024, height })
      await head.set({ ...draftReview, ...runs(5), ...view, tool: 'rectangle', ...notice(SHORT) })
      await page.waitForSelector(VERSION)
      expect(await expectClear(`${height}px`, height), `${height}px`).toBeGreaterThan(0)
    }
  })

  it('stays in the corner of a window too low to go up', async () => {
    const head = headOf(page, newVersion)
    await head.open({ width: 1024, height: 400 })
    await head.set({ ...draftReview, ...runs(5), ...view, tool: 'rectangle', ...notice(LONGEST) })
    await page.waitForSelector(VERSION)
    const { said } = await settled()
    expect(Math.round(400 - said[0]!.bottom)).toBe(CORNER)
  })

  it('keeps the corner of the window with the chrome hidden', async () => {
    const head = headOf(page)
    await head.open()
    await head.set({ ...runs(2), ...notice(LONGEST) })
    await page.keyboard.down('Meta')
    await page.keyboard.press('.')
    await page.keyboard.up('Meta')
    const { said } = await settled()
    expect([1440 - said[0]!.right, 900 - said[0]!.bottom].map(Math.round)).toEqual([12, 12])
  })

  /* read on every animation frame, not once at the end (DIA-180) */
  describe('with the timeline open', () => {
    const HEAD = '[data-slot="motion-timeline"] header'

    /** Reads, on each frame while `act` happens and until all is at rest, which button of
     *  the head has a notice or the card of a new version over it. */
    async function coveredWhile(act: () => Promise<void>): Promise<string[]> {
      await page.evaluate(
        (head, over) => {
          const seen = { on: true, frames: 0, covered: new Set<string>() }
          Object.assign(window, { liftSeen: seen })
          const read = () => {
            if (!seen.on) return
            const notices = [...document.querySelectorAll(over)].map((el) => el.getBoundingClientRect())
            if (notices.length) seen.frames++
            for (const button of document.querySelectorAll(`${head} button`)) {
              const { left, top, right, bottom } = button.getBoundingClientRect()
              for (const one of notices)
                if (one.left < right && left < one.right && one.top < bottom && top < one.bottom)
                  seen.covered.add(button.getAttribute('aria-label') ?? button.textContent!)
            }
            requestAnimationFrame(read)
          }
          requestAnimationFrame(read)
        },
        HEAD,
        `${NOTICE}, ${VERSION}`,
      )
      await act()
      await nextFrames(page)
      await page.evaluate(() =>
        Promise.allSettled(
          document
            .getAnimations()
            .filter((one) => Number.isFinite(one.effect!.getComputedTiming().endTime))
            .map((one) => one.finished),
        ),
      )
      await nextFrames(page)
      const { frames, covered } = await page.evaluate(() => {
        const { liftSeen } = window as unknown as {
          liftSeen: { on: boolean; frames: number; covered: Set<string> }
        }
        liftSeen.on = false
        return { frames: liftSeen.frames, covered: [...liftSeen.covered] }
      })
      expect(frames).toBeGreaterThan(3)
      return covered
    }
    const pressRow = (name: string) =>
      page.locator(`::-p-xpath(//*[starts-with(@role,"menuitem")][starts-with(.,"${name}")])`).click()
    async function openTimeline() {
      await page.click('[data-canvas-title] [aria-haspopup="menu"]')
      for (const name of [en.actions.menuView, en.motion.open]) await pressRow(name)
      await page.waitForSelector(`${HEAD} button:nth-of-type(2):enabled`)
      await entered(page, '[data-slot="motion-timeline"]')
    }

    it.each([901, 1440])('never pass in front of a button of its head, at %ipx', async (width) => {
      const head = headOf(page, (path) =>
        path.endsWith('/composition') ? { composition: COMPOSITION } : newVersion(path),
      )
      await head.open({ width })
      await page.waitForSelector(VERSION)
      const wrong: Record<string, string[]> = {}
      wrong['the timeline opens under a notice'] = await coveredWhile(async () => {
        await head.set(notice(LONGEST))
        await openTimeline()
      })
      const steps: Record<string, Record<string, unknown>> = {
        'another one in its place': { notice: { text: SHORT, at: 2 } },
        'the last one goes': { notice: null },
        'one comes': notice(LONGEST),
        'a second one in front': { updateReady: true },
        'the first one goes': { notice: null },
        'a line comes above the bar': { tool: 'rectangle', ...notice(LONGEST) },
        'the line goes': { tool: 'select' },
      }
      for (const [what, state] of Object.entries(steps)) wrong[what] = await coveredWhile(() => head.set(state))
      wrong['the chrome comes back'] = await coveredWhile(async () => {
        await head.set({ uiHidden: true })
        await head.set({ uiHidden: false })
      })
      expect(Object.entries(wrong).filter(([, covered]) => covered.length)).toEqual([])
    })
  })
})
