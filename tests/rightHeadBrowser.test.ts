import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { entered, nextFrames, pagePerTest } from './browser'
import { openSettings } from './doors'
import { EditorRig, openAgent, type EditorPerson } from './editorRig'
import {
  CLAUDE,
  COMMENTS,
  FACES,
  FLOATING,
  HEAD,
  INES,
  PLAY,
  RUI,
  SHARE,
  ZOOM,
  boxOf,
  crowd,
  headOf,
  room,
  thread,
  threads,
  type Box,
} from './rightHeadRig'
import { RunBoard } from './runRig'

const FOLD = `${HEAD} [data-right-toggle]`
const FOLDED = { 'doop:right-column': 'closed' }

/* The head at the top right of the editor (docs/design/interface.md, "The
   editor"): the button of the column, who is here, the zoom, the comments, Play and
   Share. It never moves, nothing in it is cut, and only the faces fold
   (headFacesBrowser.test.ts). */

describe.skipIf(!findBrowserPath())('the head at the right', { timeout: 30_000 }, () => {
  const pages = pagePerTest()
  let page: Page
  let head: ReturnType<typeof headOf>

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(5_000)
    head = headOf(page)
  })

  describe('its place', () => {
    it.each([
      [1440, 320, 320],
      [1024, 320, 320],
      /* the rulers take 20px of the smallest window */
      [901, 317, 297],
    ])('at %ipx is %i by 48 at the top right corner, whatever opens', async (width, wide, ruled) => {
      await head.open({ width })
      const place = { left: width - wide, top: 0, right: width, bottom: 48 }
      const parts = () =>
        page.$$eval(`${HEAD} button`, (all) => all.map((el) => el.getBoundingClientRect().toJSON() as DOMRect))
      const before = await parts()
      const still = async () => {
        await nextFrames(page)
        expect(await boxOf(page, HEAD)).toEqual(place)
        expect(await parts()).toEqual(before)
      }
      await still()
      await page.keyboard.press('l')
      await still()
      await page.click('[data-frame-title]')
      await openSettings(page)
      await page.waitForSelector('[data-right-column="frame"]')
      await still()
      await page.click(FOLD)
      await page.waitForSelector('[data-right-column]', { hidden: true })
      await still()
      await page.keyboard.press('l')
      await still()
      await page.click('[data-ask]')
      await still()
      await openAgent(page)
      await page.waitForSelector('[data-ask-field]')
      await still()
      await head.set({ rulers: true })
      expect(await boxOf(page, HEAD)).toEqual({ ...place, left: width - ruled })
      expect(before.at(-1)!.right).toBe(width - 12)
    })

    it('has 12px of air when it floats, and steps in past the rulers', async () => {
      await head.open({ storage: FLOATING })
      expect(await boxOf(page, HEAD)).toEqual({ left: 1108, top: 12, right: 1428, bottom: 60 })
      await page.click('[data-frame-title]')
      await nextFrames(page)
      expect(await boxOf(page, HEAD)).toEqual({ left: 1108, top: 12, right: 1428, bottom: 60 })
      await head.set({ rulers: true })
      expect(await boxOf(page, HEAD)).toEqual({ left: 1108, top: 32, right: 1428, bottom: 80 })
    })

    it('starts under the strip that pushes the app down', async () => {
      await head.open()
      await page.evaluate(() => document.documentElement.style.setProperty('--app-inset', '40px'))
      expect((await boxOf(page, HEAD)).top).toBe(40)
    })

    it.each([
      ['docked', {}, { left: 1120, top: 0, right: 1440, bottom: 900 }],
      ['floating', FLOATING, { left: 1108, top: 12, right: 1428, bottom: 888 }],
    ] as [string, Record<string, string>, Partial<Box>][])(
      'has the paper of the settings behind it, and their first row under it, %s',
      async (_, storage, paper) => {
        await head.open({ storage })
        await page.click('[data-frame-title]')
        await page.waitForFunction(() => document.querySelectorAll('[data-slot="panel"]').length === 2)
        await nextFrames(page)
        const seen = await page.evaluate((head) => {
          const box = (el: Element) => el.getBoundingClientRect().toJSON() as DOMRect
          const settings = [...document.querySelectorAll('[data-slot="panel"]')].find((el) => box(el).left > 400)!
          const rows = [...settings.children].filter((el) => box(el).height > 0 && !el.matches('[role]'))
          return {
            settings: box(settings),
            first: Math.min(...rows.map((el) => box(el).top)),
            head: box(document.querySelector(head)!).bottom,
          }
        }, HEAD)
        expect(seen.settings).toMatchObject(paper)
        expect(seen.first).toBe(seen.head)
      },
    )
  })

  describe('with nothing under it', () => {
    it('has no background, and lets the pointer press and drag the canvas in its empty part', async () => {
      await head.open({ storage: FOLDED })
      expect(await page.$eval(HEAD, (el) => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)')
      const face = await boxOf(page, `${FACES} button`)
      const zoom = await boxOf(page, ZOOM)
      const empty = { x: (face.right + zoom.left) / 2, y: 24 }
      expect(zoom.left - face.right).toBeGreaterThan(20)
      await page.keyboard.press('h')
      const before = await boxOf(page, '[data-frame-surface]')
      await page.mouse.move(empty.x, empty.y)
      await page.mouse.down()
      await page.mouse.move(empty.x - 60, empty.y + 90, { steps: 5 })
      await page.mouse.up()
      await nextFrames(page)
      const after = await boxOf(page, '[data-frame-surface]')
      expect([after.left - before.left, after.top - before.top].map(Math.round)).toEqual([-60, 90])
    })

    it.each([
      ['a light page', '#ffd400', 'rgb(255, 212, 0)', 'rgb(11, 11, 12)'],
      ['a dark page', '#101820', 'rgb(16, 24, 32)', 'rgb(255, 255, 255)'],
    ])('lies on the colour of %s, in ink that shows there', async (_, background, ground, ink) => {
      await head.open({ storage: FOLDED })
      await head.canvas({ pages: [{ id: 'c:page1', name: 'Home', background }] })
      await head.set({ ...room(RUI, INES), comments: threads(6) })
      for (const one of [FOLD, FACES, ZOOM, COMMENTS, PLAY, SHARE]) await entered(page, one)
      const looks = await page.evaluate(
        (selectors) =>
          selectors.map((selector) => {
            let el: Element | null = document.querySelector(selector)!
            const colour = getComputedStyle(el).color
            while (el && getComputedStyle(el).backgroundColor === 'rgba(0, 0, 0, 0)') el = el.parentElement
            return [getComputedStyle(el!).backgroundColor, colour, !!el!.closest('[data-people-head]')]
          }),
        [FOLD, ZOOM, COMMENTS, PLAY, SHARE],
      )
      for (const look of looks) expect(look).toEqual([ground, ink, true])
    })
  })

  describe('the rest', () => {
    /** Each thing of the head, in order: where it is, and whether its words fit. */
    const parts = () =>
      page.evaluate((head) => {
        const el = document.querySelector(head)!
        return [...el.querySelectorAll('button')].map((button) => {
          const range = document.createRange()
          range.selectNodeContents(button)
          const [box, inside] = [button.getBoundingClientRect(), range.getBoundingClientRect()]
          return {
            ...{ left: box.left, right: box.right, words: button.textContent },
            fits: inside.left >= box.left - 0.5 && inside.right <= box.right + 0.5,
          }
        })
      }, HEAD)

    it.each([
      ['en', 99, '99'],
      ['pt-BR', 99, '99'],
      ['pt-BR', 100, '99+'],
      ['en', 6, '6'],
      ['pt-BR', 6, '6'],
    ])('is never cut, in %s at 1600%% with %i comments', async (locale, count, figure) => {
      await head.open({ storage: { 'doop-locale': locale } })
      await head.set({ ...room(RUI, INES, CLAUDE), comments: threads(count) })
      await head.at(16)
      const all = await parts()
      const box = await boxOf(page, HEAD)
      expect(all.slice(-4).map((part) => part.words)).toEqual([
        '1600%',
        figure,
        '',
        locale === 'en' ? 'Share' : 'Compartilhar',
      ])
      for (const [index, part] of all.entries()) {
        expect(part.fits, part.words!).toBe(true)
        expect(part.left).toBeGreaterThanOrEqual(index ? all[index - 1]!.right : box.left + 10)
      }
      expect(all.at(-1)!.right).toBe(box.right - 12)
    })

    /* the smallest head there is: 268px, in a floating window of 901px with the rulers */
    it.each(['en', 'pt-BR'].flatMap((locale) => ['edit', 'comment', 'view', 'guest'].map((role) => [locale, role])))(
      'is whole at its smallest, in %s for "%s", at 1600%% with 100 comments and five people',
      async (locale, role) => {
        const guest = role === 'guest'
        await head.open({ width: 901, guest, storage: { ...FLOATING, 'doop-locale': locale! } })
        await head.set({ rulers: true })
        await head.canvas({ role: guest ? 'view' : role })
        /* where each thing ends: the comments grow to their left */
        const places = async () => (await parts()).map((part) => part.right)
        const box = await boxOf(page, HEAD)
        expect(box.right - box.left).toBe(268)
        const one = await places()
        await head.set({ ...room(RUI, INES, CLAUDE, ...crowd(1)), comments: threads(100) })
        await head.at(16)
        const all = await parts()
        for (const [index, part] of all.entries()) {
          expect(part.fits, part.words!).toBe(true)
          expect(part.left).toBeGreaterThanOrEqual(index ? all[index - 1]!.right : box.left + 10)
          expect(part.right).toBeLessThanOrEqual(box.right - 12)
        }
        expect(!!(await page.$(FOLD))).toBe(!guest)
        /* nothing after the faces slides when the zoom, the comments and the people change */
        const after = guest ? 1 : 3
        expect((await places()).slice(-after)).toEqual(one.slice(-after))
        if (guest) return
        const word = locale === 'en' ? 'Share' : 'Compartilhar'
        expect(await page.$eval(SHARE, (el) => el.textContent || el.getAttribute('aria-label'))).toBe(word)
        if (locale !== 'en') {
          expect(all.at(-1)!.words).toBe('')
          expect(await head.tip(SHARE)).toBe(word)
        }
      },
    )

    it.each(['en', 'pt-BR'])('is never cut at any width between its two, in %s', async (locale) => {
      await head.open({ width: 901, storage: { ...FLOATING, 'doop:rulers': '1', 'doop-locale': locale } })
      await head.set({ ...room(RUI, INES), comments: threads(100) })
      await head.at(16)
      const widths = new Set<number>()
      for (let width = 901; width <= 976; width += 3) {
        await page.setViewport({ width, height: 900 })
        await nextFrames(page)
        const box = await boxOf(page, HEAD)
        widths.add(box.right - box.left)
        for (const [index, part] of (await parts()).entries()) {
          expect(part.fits, `${part.words} at ${width}`).toBe(true)
          if (index) continue
          expect(part.left).toBe(box.left + 10)
        }
        expect((await parts()).at(-1)!.right, `${width}`).toBeCloseTo(box.right - 12, 1)
      }
      expect(Math.min(...widths)).toBe(268)
      expect(Math.max(...widths)).toBe(320)
    })

    it.each(['en', 'pt-BR'])('holds still while somebody zooms with the wheel, in %s', async (locale) => {
      await head.open({ storage: { 'doop-locale': locale } })
      await head.set({ ...room(RUI, INES), comments: threads(12) })
      await head.at(0.08)
      await page.evaluate(
        (head, zoom) => {
          const seen = { places: new Set<string>(), figures: new Set<string>() }
          const read = () => {
            const all = [...document.querySelectorAll(`${head} button`)].map((el) => {
              const { left, right } = el.getBoundingClientRect()
              /* the figure ends at one place, and grows to its left */
              return el.matches(zoom) ? `${right}` : `${left} ${right} ${el.textContent}`
            })
            seen.places.add(all.join(' | '))
            seen.figures.add(document.querySelector(zoom)!.textContent!)
            requestAnimationFrame(read)
          }
          Object.assign(window, { seen })
          read()
        },
        HEAD,
        ZOOM,
      )
      await page.mouse.move(700, 450)
      await page.keyboard.down('Control')
      for (let step = 0; step < 40; step++) await page.mouse.wheel({ deltaY: -120 })
      await page.keyboard.up('Control')
      await page.waitForFunction((zoom) => document.querySelector(zoom)!.textContent === '1600%', {}, ZOOM)
      const seen = await page.evaluate(() => {
        const { places, figures } = (window as unknown as { seen: { places: Set<string>; figures: Set<string> } }).seen
        return { places: [...places], figures: figures.size }
      })
      expect(seen.places).toHaveLength(1)
      expect(seen.figures).toBeGreaterThan(5)
    })

    it('opens the menu of the zoom downwards, inside a window of 600px, with what it had', async () => {
      await head.open({ height: 600 })
      await page.click(ZOOM)
      const menu = '[data-slot=dropdown-menu-content]'
      await page.waitForSelector(menu)
      const box = await boxOf(page, menu)
      expect(box.top).toBeGreaterThanOrEqual((await boxOf(page, ZOOM)).bottom)
      expect(box.bottom).toBeLessThanOrEqual(600)
      expect(await page.$$(`${menu} [role=menuitem]`)).toHaveLength(11)
      expect(await page.$eval(`${menu} input`, (el) => (el as HTMLInputElement).value)).toBe('36%')
      await page.keyboard.type('250')
      await page.keyboard.press('Enter')
      await page.waitForFunction((zoom) => document.querySelector(zoom)!.textContent === '250%', {}, ZOOM)
    })

    it('keeps the figure right through ⌘. and across the width of a phone', async () => {
      await head.open()
      const figure = (selector: string) => page.$eval(selector, (el) => el.textContent)
      const hide = async () => {
        await page.keyboard.down('Meta')
        await page.keyboard.press('.')
        await page.keyboard.up('Meta')
        await nextFrames(page)
      }
      await hide()
      expect(await page.$eval(HEAD, (el) => el.checkVisibility())).toBe(false)
      await head.at(0.5)
      await hide()
      expect(await page.$eval(HEAD, (el) => el.checkVisibility())).toBe(true)
      expect(await figure(ZOOM)).toBe('50%')
      await page.setViewport({ width: 800, height: 900 })
      await page.waitForSelector(HEAD, { hidden: true })
      expect(await figure('[data-zoom-controls] button')).toBe('50%')
      await head.at(0.75)
      await page.setViewport({ width: 1440, height: 900 })
      await page.waitForSelector(ZOOM)
      expect(await figure(ZOOM)).toBe('75%')
    })

    it.each(['edit', 'comment', 'view'])(
      'opens the comments in the right column and closes them, with how many are open, for "%s"',
      async (role) => {
        await head.open()
        await head.canvas({ role })
        expect(await page.$eval(COMMENTS, (el) => el.textContent)).toBe('')
        await head.set({ comments: [...threads(3), thread(3, { resolvedAt: 5 })] })
        expect(await page.$eval(COMMENTS, (el) => el.textContent)).toBe('3')
        expect(await head.tip(COMMENTS)).toBe('Comments · 3 open')
        /* it keeps a fill while they are in view */
        const lit = async () => {
          await page.mouse.move(700, 450)
          await entered(page, COMMENTS)
          return page.$eval(COMMENTS, (el) => [
            el.ariaPressed,
            getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)',
          ])
        }
        expect(await lit()).toEqual(['false', false])
        await page.click(COMMENTS)
        await page.waitForSelector('::-p-text(Note 2)')
        expect(await lit()).toEqual(['true', true])
        await page.click(COMMENTS)
        await page.waitForSelector('::-p-text(Note 2)', { hidden: true })
        expect(await lit()).toEqual(['false', false])
        expect(await page.$(SHARE)).not.toBeNull()
      },
    )

    it('plays from what is picked, and says why it is off with no frame', async () => {
      await head.open()
      expect(await head.tip(PLAY)).toMatch(/^Present the prototype · /)
      await page.click('[data-frame-title]')
      await nextFrames(page)
      expect(await head.tip(PLAY)).toMatch(/^Present from this frame · /)
      await head.set({ selectedId: null, selectedIds: [] })
      await head.canvas({}, [])
      expect(await page.$eval(PLAY, (el) => (el as HTMLButtonElement).disabled)).toBe(true)
      const off = await boxOf(page, PLAY)
      await page.mouse.move(700, 450, { steps: 4 })
      await page.waitForSelector('[data-slot=tooltip]', { hidden: true })
      await page.mouse.move(off.left + 14, off.top + 14)
      const shown = await page.waitForSelector('[data-slot=tooltip]')
      expect(await shown!.evaluate((el) => el.firstChild!.textContent)).toBe('Add a frame to present')
    })

    it.each([false, true])(
      'has Share outlined, or for a guest Play with its word, no more (guest: %s)',
      async (guest) => {
        await head.open({ guest })
        const paper = 'rgb(255, 255, 255)'
        await entered(page, PLAY)
        const look = (selector: string) =>
          page.$eval(selector, (el) => {
            const css = getComputedStyle(el)
            return [css.backgroundColor, css.boxShadow.includes('inset'), el.textContent]
          })
        if (!guest) {
          expect(await look(SHARE)).toEqual([paper, true, 'Share'])
          expect(await look(PLAY)).toEqual(['rgba(0, 0, 0, 0)', false, ''])
          return
        }
        expect(await look(PLAY)).toEqual([paper, true, 'Play'])
        expect(await page.$$eval(`${HEAD} button`, (all) => all.map((el) => el.textContent))).toEqual(['36%', 'Play'])
      },
    )

    it('is reached by Tab in the order of the screen, and everything in it has a name', async () => {
      await head.open()
      await head.set({ ...room(RUI), comments: threads(2) })
      await page.focus(FOLD)
      const names: string[] = []
      for (let step = 0; step < 7; step++) {
        const name = await page.evaluate((head) => {
          const el = document.activeElement!
          return el.closest(head) ? (el.getAttribute('aria-label') ?? el.textContent!) : '(out)'
        }, HEAD)
        names.push(name)
        await page.keyboard.press('Tab')
      }
      expect(names).toEqual([
        ...['Fold the right column', 'Change your display name', 'Follow Rui Costa', 'Zoom level'],
        ...['Comments · 2 open', 'Present prototype', 'Share'],
      ])
    })
  })

  it.each([1440, 1200, 1024, 901])('leaves the notices at their corner, above the bar, at %ipx', async (width) => {
    /* the line that asks was opened once: nothing stands above the bar for what is picked */
    await head.open({ width, storage: { ...FOLDED, 'doop:beside-opened': '1' } })
    await page.click('[data-frame-title]')
    await head.set({ notice: { text: 'Saved to the library of the team', at: Date.now(), busy: false } })
    const notice = await page.waitForSelector('::-p-text(Saved to the library of the team)')
    await entered(page, '[data-slot=toast]')
    const box = await notice!.evaluate(
      (el) => el.closest('[data-slot=toast]')!.getBoundingClientRect().toJSON() as DOMRect,
    )
    expect([width - box.right, 900 - box.bottom].map(Math.round)).toEqual([24, 60])
    expect(box.bottom).toBeLessThanOrEqual((await boxOf(page, '[data-editor-bar]')).top)
  })

  it.each([900, 390])('is not there at %ipx: the islands and the zoom above the bar are', async (width) => {
    await head.open({ width, height: 844 })
    expect(await page.$(HEAD)).toBeNull()
    expect(await page.$('[data-top-island="right"] [data-share]')).not.toBeNull()
    const zoom = await boxOf(page, '[data-zoom-controls]')
    expect(zoom.right).toBe(width - 12)
    expect(zoom.bottom).toBe(844 - 60)
  })
})

/* a guest and the person they look at, over the real server */
describe.skipIf(!findBrowserPath())('the head and the others', { timeout: 60_000 }, () => {
  const SOON = { timeout: 15_000 }
  let rig: EditorRig
  let maya: EditorPerson
  let visitor: EditorPerson
  let board: RunBoard

  beforeAll(async () => {
    rig = await EditorRig.start()
    maya = await rig.signUp('maya-head@test.dev', 'Maya Olsen')
    visitor = await rig.guest()
    board = await RunBoard.open(maya.client, 'Shared')
    await board.addFrame('Pricing')
    expect((await maya.client.patch(`/api/canvases/${board.canvasId}`, { linkAccess: 'view' })).ok).toBe(true)
  }, 120_000)
  afterEach(() => rig?.closePages())
  afterAll(() => rig?.stop())

  it('shows a guest who is here, to follow', async () => {
    const mine = await maya.open(board.canvasId)
    const theirs = await visitor.open(board.canvasId)
    await theirs.locator(`${FACES} button[aria-label="Follow Maya Olsen"]`).click()
    await theirs.waitForSelector('[data-follow-frame]')
    await mine.mouse.move(800, 500)
    const figure = (page: Page) => page.$eval(ZOOM, (el) => parseInt(el.textContent!))
    const before = await figure(theirs)
    await mine.keyboard.down('Control')
    for (let step = 0; step < 6; step++) await mine.mouse.wheel({ deltaY: -120 })
    await mine.keyboard.up('Control')
    await expect.poll(() => figure(theirs), SOON).toBeGreaterThan(before)
    expect(await theirs.$(`${COMMENTS}, ${SHARE}`)).toBeNull()
  })
})
