import { beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { entered, pagePerTest } from './browser'
import { FACES, FLOATING, INES, CLAUDE, LIST, NUMBER, RUI, boxOf, crowd, headOf, room, threads } from './rightHeadRig'

/* Who is here, at the head of the right column (docs/design/interface.md, "Who is
   here"): the faces, and the number that opens the list of everybody. */

/* the head at its smallest, 268px: at 320 fewer people fold into the number */
const SMALL = { width: 901, storage: { ...FLOATING, 'doop:rulers': '1' } }
const YELLOW = 'rgb(255, 255, 45)'
const CYAN = 'rgb(16, 203, 255)'
const PINK = 'rgb(243, 196, 212)'

describe.skipIf(!findBrowserPath())('who is here, at the right', { timeout: 30_000 }, () => {
  const pages = pagePerTest()
  let page: Page
  let head: ReturnType<typeof headOf>

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(5_000)
    head = headOf(page)
  })

  describe('the faces', () => {
    it.each([
      [1, 0, ['T']],
      [2, 6, ['T', 'RC']],
      [3, 6, ['T', '+2']],
      [6, 6, ['T', '+5']],
      [6, 99, ['T', '+5']],
      [6, 99, ['6'], SMALL],
      [2, 99, ['2'], SMALL],
      [1, 99, ['T'], SMALL],
    ])(
      'for %i here and %i comments are you, then the others, then a number',
      async (count, comments, shown, size: Partial<typeof SMALL> = {}) => {
        await head.open(size)
        await head.set({ ...room(...[RUI, INES, ...crowd(3)].slice(0, count - 1)), comments: threads(comments) })
        expect(await head.faces()).toEqual(shown)
        const sizes = await page.$$eval(`${FACES} [data-slot=avatar]`, (all) =>
          all.map((el) => [el.getBoundingClientRect().width, el.getBoundingClientRect().height]),
        )
        for (const size of sizes) expect(size).toEqual([24, 24])
      },
    )

    it('are four at most, for a guest, who has none of their own', async () => {
      await head.open({ guest: true })
      expect(await page.$(`${FACES} button`)).toBeNull()
      await head.set(room(RUI))
      expect(await head.faces()).toEqual(['RC'])
      await head.set(room(RUI, INES, ...crowd(1)))
      expect(await head.faces()).toEqual(['RC', 'ID', 'P1'])
      await head.set(room(RUI, INES, ...crowd(2)))
      expect(await head.faces()).toHaveLength(4)
      await head.set(room(RUI, INES, ...crowd(3)))
      expect((await head.faces()).at(-1)).toMatch(/^\+\d$/)
      await page.click(`${FACES} button`)
      expect(await head.following()).toBe('Rui Costa')
    })

    it('follow on a click and let go on another, say who, and yours changes your name', async () => {
      await head.open()
      await head.set(room(RUI))
      const rui = `${FACES} button[aria-pressed]`
      expect(await head.tip(rui)).toBe('Follow Rui Costa')
      await page.click(rui)
      await page.waitForSelector('[data-follow-frame]')
      expect(await head.following()).toBe('Rui Costa')
      expect(await page.$eval(rui, (el) => el.getAttribute('aria-label'))).toBe('Stop following Rui Costa')
      await page.click(rui)
      await page.waitForSelector('[data-follow-frame]', { hidden: true })
      await page.click(`${FACES} button`)
      await page.waitForSelector('[data-slot=modal] input')
    })

    it('of an agent says whose it is and what it does', async () => {
      await head.open()
      await head.set(room(CLAUDE))
      expect(await head.tip(`${FACES} button[aria-pressed]`)).toBe(
        "Claude Code (Rui's agent) — Drawing the pricing page — click to follow it as it works",
      )
    })
  })

  describe('the number', () => {
    const rows = () =>
      page.$$eval(`${LIST} [role^=menuitem]`, (all) =>
        all.map((el) => ({
          words: el.querySelector('[data-slot=avatar] ~ span')!.textContent,
          mark: getComputedStyle(el.querySelector('[data-slot=row-mark]')!).backgroundColor,
          followed: el.getAttribute('aria-checked'),
        })),
      )

    /** The row the keyboard is on, once it is there. */
    const lit = (name: string) => page.waitForSelector(`${LIST} [data-highlighted] ::-p-text(${name})`)

    it('opens the list of everybody: you first, whose they are, what they do, and whom you follow', async () => {
      await head.open(SMALL)
      await head.set(room(RUI, CLAUDE))
      await page.click(NUMBER)
      await page.waitForSelector(LIST)
      expect(await rows()).toEqual([
        { words: 'Tester(you)Change your display name', mark: YELLOW, followed: null },
        { words: 'Rui Costa', mark: PINK, followed: 'false' },
        { words: "Claude CodeRui's agent · Drawing the pricing page", mark: CYAN, followed: 'false' },
      ])
      await page.click(`${LIST} [role^=menuitem]:nth-of-type(2)`)
      await page.waitForSelector('[data-follow-frame]')
      expect(await head.following()).toBe('Rui Costa')

      /* the face is folded, so the number has its ring and says so */
      const number = await page.$eval(NUMBER, (el) => ({
        label: el.getAttribute('aria-label'),
        ring: getComputedStyle(el.querySelector('[data-slot=avatar]')!).boxShadow,
      }))
      expect(number.label).toBe('Everybody here: 3. You follow Rui Costa')
      expect(number.ring).toContain('0px 0px 0px 3.5px')
      await page.click(NUMBER)
      await page.waitForSelector(LIST)
      expect((await rows())[1]).toEqual({ words: 'Rui CostaFollowing', mark: PINK, followed: 'true' })
      await page.keyboard.press('Escape')
      await page.waitForSelector(LIST, { hidden: true })
      expect(await head.following()).toBe('Rui Costa')
    })

    it('works with the keyboard alone, and changes your name from there', async () => {
      await head.open(SMALL)
      await head.set(room(RUI, INES))
      await page.focus(NUMBER)
      await page.keyboard.press('Enter')
      await page.waitForSelector(`${LIST} [data-highlighted]`)
      for (const name of ['Rui Costa', 'Inès Duarte']) {
        await page.keyboard.press('ArrowDown')
        await lit(name)
      }
      await page.keyboard.press('Enter')
      await page.waitForSelector('[data-follow-frame]')
      expect(await head.following()).toBe('Inès Duarte')
      await page.waitForFunction((number) => document.activeElement === document.querySelector(number), {}, NUMBER)
      await page.keyboard.press('Space')
      await page.waitForSelector(LIST)
      await page.keyboard.press('Home')
      await lit('Tester')
      await page.keyboard.press('Enter')
      await page.waitForSelector('[data-slot=modal] input')
      await page.waitForSelector('[data-slot=tooltip]', { hidden: true })
      await page.keyboard.type(' Costa')
      expect(await page.$eval('[data-slot=modal] input', (el) => (el as HTMLInputElement).value)).toContain('Costa')
    })

    it('agrees with the list while somebody arrives or leaves', async () => {
      await head.open(SMALL)
      await head.set(room(RUI, INES))
      await page.click(NUMBER)
      await page.waitForSelector(LIST)
      for (const people of [[RUI, INES, CLAUDE], [RUI], [RUI, INES], []]) {
        await head.set(room(...people))
        const here = people.length + 1
        const listed = await rows()
        expect(listed).toHaveLength(here)
        const label = await page.$eval(NUMBER, (el) => el.getAttribute('aria-label'))
        expect(label).toBe(`Everybody here: ${here}`)
        /* the faces and the number, together, are everybody */
        const shown = await head.faces()
        const last = shown.at(-1)!
        expect(last.startsWith('+') ? shown.length - 1 + Number(last) : Number(last)).toBe(here)
      }
      await page.keyboard.press('Escape')
      await page.waitForSelector(LIST, { hidden: true })
      expect(await head.faces()).toEqual(['T'])
    })

    it('scrolls a list of thirty inside the window, to the last of them', async () => {
      await head.open({ ...SMALL, height: 600 })
      await head.set(room(...crowd(29)))
      expect(await head.faces()).toEqual(['T', '+29'])
      await page.click(NUMBER)
      await page.waitForSelector(LIST)
      await entered(page, LIST)
      const list = await boxOf(page, LIST)
      expect(list.bottom).toBeLessThanOrEqual(600)
      expect(await page.$eval(LIST, (el) => el.scrollHeight > el.clientHeight)).toBe(true)
      await page.keyboard.press('End')
      await lit('Person 29')
      const last = await boxOf(page, `${LIST} [role^=menuitem]:last-of-type`)
      expect(last.bottom).toBeLessThanOrEqual(list.bottom)
      await page.keyboard.press('Enter')
      await page.waitForSelector('[data-follow-frame]')
      expect(await head.following()).toBe('Person 29')
      /* and the canvas did not take the keys of the list */
      expect(await page.$('.pick-square')).toBeNull()
    })
  })
})
