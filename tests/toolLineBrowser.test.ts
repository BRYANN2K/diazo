import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import type { Frame } from '../shared/types'
import { findBrowserPath } from '../server/screenshot'
import { entered, nextFrames, pagePerTest } from './browser'
import { BAR, LINE } from './barStackRig'
import { cutWords } from './cutWords'
import { EditorRig, type EditorPerson } from './editorRig'
import { until } from './harness'
import { FLOATING, boxOf, headOf } from './rightHeadRig'
import { RunBoard } from './runRig'

/* The line that says how a drawing tool works, just above the bar
   (docs/design/interface.md, "The editor"): how it looks, what stays whole when
   the room is short, and that what it says is what the tool does. */

const NAME = `${LINE} [data-tool-name]`
const KEY = `${LINE} [data-slot="tag"]`
const HOW = `${LINE} [data-tool-how]`
const SAID = '[data-tool-said]'
const TOOLS = [
  ['m', 'Mark', 'M'],
  ['f', 'Frame', 'F'],
  ['r', 'Rectangle', 'R'],
  ['o', 'Circle', 'O'],
  ['p', 'Vector path', 'P'],
  ['t', 'Text', 'T'],
] as const

const words = (page: Page, selector: string) => page.$eval(selector, (el) => el.textContent!)
const press = (page: Page, name: string) => page.click(`${LINE} button::-p-text(${name})`)
const pathOf = (page: Page) => page.$eval('[data-path-preview] path', (el) => el.getAttribute('d')!).catch(() => null)
const toolOf = (page: Page) => page.$eval(LINE, (el) => (el as HTMLElement).dataset.toolLine!).catch(() => null)

describe.skipIf(!findBrowserPath())('the line of a tool', { timeout: 30_000 }, () => {
  const pages = pagePerTest()
  let page: Page
  let head: ReturnType<typeof headOf>

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(5_000)
    head = headOf(page)
  })

  /** Room over the frames, where a path can be drawn. */
  const makeRoom = () => head.set({ viewport: { x: 400, y: 500, zoom: 0.36 } })
  async function twoPoints() {
    await page.keyboard.press('p')
    const { left, right } = await boxOf(page, BAR)
    const x = (left + right) / 2
    await page.mouse.click(x - 60, 120)
    await page.mouse.click(x + 60, 160)
    await nextFrames(page)
  }

  it.each(['light', 'dark'])('is white on black, 32px, 12px over the bar and on its middle, in %s', async (theme) => {
    await head.open({ storage: { 'doop-theme': theme } })
    for (const [key, name, shown] of TOOLS) {
      await page.keyboard.press(key)
      await entered(page, LINE)
      const [line, bar] = [await boxOf(page, LINE), await boxOf(page, BAR)]
      expect(line.bottom - line.top).toBe(32)
      expect(bar.top - line.bottom).toBe(12)
      expect(Math.abs(line.left + line.right - bar.left - bar.right)).toBeLessThan(2)
      expect([await words(page, NAME), await words(page, KEY)]).toEqual([name, shown])
      const how = await words(page, HOW)
      expect(how.endsWith('.')).toBe(true)
      const look = await page.evaluate(
        (all) =>
          all.map(
            (one) => [getComputedStyle(document.querySelector(one)!)].map((css) => [css.backgroundColor, css.color])[0],
          ),
        [LINE, NAME, KEY],
      )
      expect(look[0]![0]).toBe('rgb(11, 11, 12)')
      expect(look[1]![1]).toBe('rgb(255, 255, 255)')
      expect(look[2]).toEqual(['rgb(255, 255, 45)', 'rgb(11, 11, 12)'])
    }
    /* nothing is left under the top of the page */
    const high = await page.evaluate(() =>
      [...document.querySelectorAll('body *')]
        .filter((el) => !el.children.length && el.checkVisibility() && el.getBoundingClientRect().width > 1)
        .filter((el) => el.getBoundingClientRect().bottom < innerHeight / 2)
        .map((el) => el.textContent!)
        .filter((text) => /click|drag/i.test(text)),
    )
    expect(high).toEqual([])
  })

  it('has none for Select and Hand, and goes with ⌘.', async () => {
    await head.open()
    for (const key of ['v', 'h'] as const) {
      await page.keyboard.press(key)
      await nextFrames(page)
      expect(await page.$(LINE), key).toBeNull()
    }
    await page.keyboard.press('f')
    await page.waitForSelector(LINE)
    await page.keyboard.down('Meta')
    await page.keyboard.press('.')
    await page.keyboard.up('Meta')
    await page.waitForSelector(LINE, { hidden: true })
  })

  /** The room of the sentence, and what its first letter and the "…" need in this font. */
  const sentence = () =>
    page.$eval(HOW, (el) => {
      const probe = el.cloneNode() as HTMLElement
      probe.textContent = `${el.textContent![0]}…`
      probe.style.cssText = 'position: absolute; min-width: max-content'
      el.parentElement!.append(probe)
      const need = probe.getBoundingClientRect().width
      probe.remove()
      return {
        cut: el.scrollWidth > el.clientWidth,
        ellipsis: getComputedStyle(el).textOverflow === 'ellipsis',
        spare: el.getBoundingClientRect().width - need,
      }
    })

  describe.each([
    ['docked', {}],
    ['floating', FLOATING],
  ])('in the smallest room, between two %s columns', (_, storage) => {
    it.each([
      ['en', false, 'Finish', 'Cancel'],
      ['en', true, 'Finish', 'Cancel'],
      ['pt-BR', false, 'Concluir', 'Cancelar'],
      ['pt-BR', true, 'Concluir', 'Cancelar'],
    ])(
      'cuts the sentence alone, after a letter at least, in %s, rulers: %s',
      async (locale, rulers, finish, cancel) => {
        await head.open({ width: 901, storage: { 'doop-locale': locale, ...storage } })
        await makeRoom()
        await head.set({ rulers, selectedId: 'one', selectedIds: ['one'] })
        await page.keyboard.press('p')
        for (const drawn of [false, true]) {
          if (drawn) {
            await page.mouse.click(400, 130)
            await page.mouse.click(500, 150)
            await nextFrames(page)
          }
          await entered(page, LINE)
          const [line, bar] = [await boxOf(page, LINE), await boxOf(page, BAR)]
          const left = (await boxOf(page, '[data-layers-panel]')).right
          const right = await page.$$eval('[data-slot="panel"]', (all) =>
            Math.max(...all.map((el) => el.getBoundingClientRect().left)),
          )
          expect(line.left - left).toBeGreaterThanOrEqual(8)
          expect(right - line.right).toBeGreaterThanOrEqual(8)
          expect([line.bottom - line.top, bar.top - line.bottom]).toEqual([32, 12])
          expect(Math.abs(line.left + line.right - bar.left - bar.right)).toBeLessThan(2)
          const seen = await sentence()
          expect(seen).toMatchObject({ cut: true, ellipsis: true })
          /* a few pixels over: a word is not as wide on every system */
          expect(seen.spare, drawn ? 'a path begun' : 'no path').toBeGreaterThanOrEqual(4)
          const buttons = await page.$$eval(`${LINE} button`, (all) => all.map((el) => el.textContent))
          expect(buttons).toEqual(drawn ? [finish, cancel] : [])
          /* the sentence is the one text of ours that may end in "…": it is named here
           like a typed name, and whatever else is cut on this page is reported */
          const cut = await cutWords(page, [await words(page, HOW), 'Website', 'Home', 'One', 'Two', 'Tester'])
          expect(cut.filter((one) => one.includes(finish) || one.includes(cancel) || one.includes('tool'))).toEqual([])
          const inside = await page.$eval(LINE, (el) => {
            const box = el.getBoundingClientRect()
            return [...el.querySelectorAll('[data-tool-name], [data-slot="tag"], button')].every((one) => {
              const { left, right } = one.getBoundingClientRect()
              return left >= box.left && right <= box.right && one.scrollWidth <= one.clientWidth + 1
            })
          })
          expect(inside).toBe(true)
        }
      },
    )

    it.each(['en', 'pt-BR'])('has the two sentences of Mark whole, the long one on two rows, in %s', async (locale) => {
      /* the server has what one draws */
      head = headOf(page, (path) => (path.endsWith('/marks') ? { id: 'drawn', canvasId: 'c', text: '' } : undefined))
      await head.open({ width: 901, storage: { 'doop-locale': locale, ...storage } })
      await page.keyboard.press('m')
      await entered(page, LINE)
      const measure = async () => {
        const [line, bar] = [await boxOf(page, LINE), await boxOf(page, BAR)]
        const how = await page.$eval(HOW, (el) => ({
          isWhole: el.scrollWidth <= el.clientWidth,
          high: el.clientHeight,
        }))
        const left = (await boxOf(page, '[data-layers-panel]')).right
        const right = (await boxOf(page, '[data-right-column]')).left
        expect(line.left - left).toBeGreaterThanOrEqual(8)
        expect(right - line.right).toBeGreaterThanOrEqual(8)
        expect(bar.top - line.bottom).toBe(12)
        /* 6px over and under one row or two of 18 */
        expect(line.bottom - line.top).toBe(Math.max(32, how.high + 12))
        return how
      }
      const first = await words(page, HOW)
      expect((await measure()).isWhole).toBe(true)
      await page.mouse.move(420, 700)
      await page.mouse.down()
      await page.mouse.move(520, 700, { steps: 4 })
      await page.mouse.up()
      await page.waitForFunction((how, was) => document.querySelector(how)!.textContent !== was, {}, HOW, first)
      expect(await measure()).toEqual({ isWhole: true, high: 36 })
    })
  })

  it('has every sentence whole at 1440px, in both languages', async () => {
    for (const locale of ['en', 'pt-BR']) {
      await head.open({ storage: { 'doop-locale': locale } })
      for (const [key] of TOOLS) {
        await page.keyboard.press(key)
        await nextFrames(page)
        expect(await page.$eval(HOW, (el) => el.scrollWidth <= el.clientWidth), `${locale} ${key}`).toBe(true)
      }
    }
  })

  it('ends a path with Finish and drops it with Cancel, by the pointer and by the keyboard', async () => {
    await head.open()
    await makeRoom()
    await page.keyboard.press('p')
    await nextFrames(page)
    /* no path yet, nothing to end */
    expect(await page.$(`${LINE} button`)).toBeNull()

    await page.mouse.click(700, 120)
    await nextFrames(page)
    const [finish] = await page.$$(`${LINE} button`)
    expect(await finish!.evaluate((el) => (el as HTMLButtonElement).disabled)).toBe(true)
    /* a press on it while it is off adds no point under it */
    const off = (await finish!.boundingBox())!
    await page.mouse.click(off.x + off.width / 2, off.y + off.height / 2)
    await page.mouse.move(700, 120)
    expect((await pathOf(page))!.split('L')).toHaveLength(2)

    await page.mouse.click(780, 160)
    await nextFrames(page)
    await press(page, 'Cancel')
    await nextFrames(page)
    expect(await page.$('[data-path-preview]')).toBeNull()
    expect(await toolOf(page)).toBe('path')

    await twoPoints()
    await press(page, 'Finish')
    await page.waitForSelector(LINE, { hidden: true })
    expect(await page.$('[data-path-preview]')).toBeNull()

    for (const name of ['Cancel', 'Finish']) {
      await twoPoints()
      await page.focus(`${LINE} button::-p-text(${name})`)
      await page.keyboard.press('Enter')
      await nextFrames(page)
      expect(await page.$('[data-path-preview]')).toBeNull()
      expect(await toolOf(page), name).toBe(name === 'Cancel' ? 'path' : null)
    }
  })

  it('is said once when the tool changes, and not at each move of the pointer', async () => {
    await head.open()
    await makeRoom()
    await page.$eval(SAID, (el) => {
      const said: string[] = []
      Object.assign(window, { said })
      new MutationObserver(() => el.textContent && said.push(el.textContent)).observe(el, {
        ...{ childList: true, characterData: true, subtree: true },
      })
    })
    await page.keyboard.press('f')
    await page.mouse.move(700, 100, { steps: 5 })
    await twoPoints()
    await page.mouse.move(900, 200, { steps: 5 })
    await nextFrames(page)
    const said = await page.evaluate(() => (window as unknown as { said: string[] }).said)
    expect(said).toHaveLength(2)
    expect(said[0]).toMatch(/^Frame, F\. Click for 640 × 480/)
    expect(said[1]).toMatch(/^Vector path, P\. /)
    expect(await page.$eval(SAID, (el) => el.getAttribute('role'))).toBe('status')
    /* the words one sees are not said a second time */
    expect(
      await page.$$eval(`${LINE} > *`, (all) => all.filter((el) => !el.ariaHidden).map((el) => el.textContent)),
    ).toEqual(['FinishCancel'])
  })

  it.each([900, 390])('leaves a phone its hint at the top of the page at %ipx', async (width) => {
    await head.open({ width })
    await head.set({ tool: 'path' })
    const hint = await boxOf(page, '[data-drawing-hint]')
    expect(hint.bottom).toBeLessThan(300)
    expect(await words(page, '[data-drawing-hint]')).toContain('Click for corners · Drag for curves')
    expect(await page.$(LINE)).toBeNull()
  })
})

describe.skipIf(!findBrowserPath())('what the line of a tool says is true', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let person: EditorPerson
  let board: RunBoard
  let page: Page
  let zoom: number

  beforeAll(async () => {
    rig = await EditorRig.start()
    person = await rig.signUp('ann@test.dev', 'Ann')
  }, 120_000)
  afterEach(() => rig?.closePages())
  afterAll(() => rig?.stop())

  beforeEach(async () => {
    board = await RunBoard.open(person.client)
    await board.addFrame('Home')
    page = await person.open(board.canvasId, { width: 1440, height: 900 })
    await page.waitForSelector('[data-frame-surface]')
    /* the frame gets small, so there is empty canvas round it */
    await page.mouse.move(700, 450)
    await page.keyboard.down('Control')
    while ((zoom = (await inFrame(0, 0)).zoom) > 0.4) {
      await page.mouse.wheel({ deltaY: 60 })
      await nextFrames(page)
    }
    await page.keyboard.up('Control')
  })

  /** A point of the frame on the screen. */
  async function inFrame(x: number, y: number) {
    const { left, top, right } = await boxOf(page, '[data-frame-surface]')
    const scale = (right - left) / 800
    return { x: left + x * scale, y: top + y * scale, zoom: scale }
  }
  /** What the tool left: one more frame. */
  const made = (count: number): Promise<Frame> =>
    until(
      async () => {
        const frames = await board.frames()
        return frames.length > count ? frames.at(-1) : undefined
      },
      `${count + 1} frames`,
    )
  async function drag(from: [number, number], to: [number, number]) {
    await page.mouse.move(...from)
    await page.mouse.down()
    await page.mouse.move(...to, { steps: 5 })
    await page.mouse.up()
  }
  const expectSize = (frame: Frame, width: number, height: number) => {
    expect(Math.abs(frame.width - width)).toBeLessThanOrEqual(1)
    expect(Math.abs(frame.height - height)).toBeLessThanOrEqual(1)
  }

  it('Frame: a click makes 640 × 480, a drag the size of the drag', async () => {
    await page.keyboard.press('f')
    expect(await words(page, HOW)).toBe('Click for 640 × 480, or drag for your own size.')
    await page.mouse.click(350, 120)
    expectSize(await made(1), 640, 480)
    await page.keyboard.press('f')
    await drag([1000, 120], [1100, 180])
    expectSize(await made(2), 100 / zoom, 60 / zoom)
  })

  it('Rectangle: a drag draws, Shift makes a square, a click leaves 120 × 120 on the canvas or in the frame', async () => {
    await page.keyboard.press('r')
    expect(await words(page, HOW)).toContain('Drag to draw, Shift for a square. A click leaves 120 × 120')
    await drag([350, 120], [450, 160])
    expectSize(await made(1), 100 / zoom, 40 / zoom)
    await page.keyboard.press('r')
    await page.keyboard.down('Shift')
    await drag([1000, 120], [1100, 160])
    await page.keyboard.up('Shift')
    const square = await made(2)
    expect(square.width).toBe(square.height)
    await page.keyboard.press('r')
    await page.mouse.click(350, 700)
    expectSize(await made(3), 120, 120)
    await page.keyboard.press('r')
    const at = await inFrame(500, 400)
    await page.mouse.click(at.x, at.y)
    const html = await until(async () => {
      const home = (await board.frames()).find((frame) => frame.name === 'Home')!
      return home.html.includes('data-doop-drawing="rectangle"') ? home.html : undefined
    }, 'a rectangle in the frame')
    expect(html).toMatch(/width:\s*120px/)
  })

  it('Circle: it stays round, a click leaves 120 × 120, Esc stops it', async () => {
    await page.keyboard.press('o')
    expect(await words(page, HOW)).toBe('Drag to draw, it stays round. A click leaves 120 × 120, Esc stops.')
    await drag([350, 120], [450, 160])
    const round = await made(1)
    expect(round.width).toBe(round.height)
    await page.keyboard.press('o')
    await page.mouse.click(1000, 120)
    expectSize(await made(2), 120, 120)
    await page.keyboard.press('o')
    await page.mouse.move(350, 700)
    await page.mouse.down()
    await page.mouse.move(420, 760, { steps: 3 })
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await page.waitForSelector(LINE, { hidden: true })
    expect(await board.frames()).toHaveLength(3)
  })

  it('Vector path: corners, curves, the points it snaps to, Backspace and Enter', async () => {
    await page.keyboard.press('p')
    expect(await words(page, HOW)).toBe('Click for corners, drag for curves. It snaps to points, Enter to finish.')
    await page.mouse.click(350, 120)
    await page.mouse.click(450, 120)
    await page.mouse.click(450, 180)
    expect(await words(page, HOW)).toBe('Click for corners, drag for curves. Backspace takes back a point.')
    const points = () => page.$$eval('[data-path-preview] circle', (all) => all.length)
    const before = await points()
    await page.keyboard.press('Backspace')
    await nextFrames(page)
    expect(await points()).toBe(before - 1)
    await page.keyboard.press('Enter')
    const corners = await made(1)
    expect(corners.html).toMatch(/ d="M [\d. ]+ L [\d. ]+"/)

    await page.keyboard.press('p')
    await page.mouse.click(1000, 120)
    await drag([1080, 120], [1110, 150])
    await page.keyboard.press('Enter')
    expect((await made(2)).html).toContain(' C ')

    await page.keyboard.press('p')
    for (const [x, y] of [
      [350, 640],
      [450, 640],
      [450, 720],
    ] as const)
      await page.mouse.click(x, y)
    /* 4px off the first point: it lands on it, and closes the path */
    await page.mouse.click(354, 642)
    expect((await made(3)).html).toMatch(/ Z"/)
  })

  it('Text: a click or a drag, then type; Esc keeps it; a click on a text changes it', async () => {
    await page.keyboard.press('t')
    expect(await words(page, HOW)).toBe('Click or drag, then type. Click a text to change it. Esc when you are done.')
    await page.mouse.click(350, 120)
    await page.waitForSelector('textarea[data-drawing-input]')
    await page.keyboard.type('Hello')
    await page.keyboard.press('Escape')
    expect((await made(1)).html).toContain('Hello')
    await page.keyboard.press('t')
    await drag([1000, 120], [1100, 170])
    await page.waitForSelector('textarea[data-drawing-input]')
    await page.keyboard.type('Wide')
    await page.keyboard.press('Escape')
    const wide = await made(2)
    expect(wide.html).toContain('Wide')
    /* once saved, the new text is picked, and that would end the edit of another one */
    await page.waitForFunction(
      (x) =>
        [...document.querySelectorAll<HTMLElement>('[data-selected]')].some((el) => parseFloat(el.style.left) === x),
      {},
      wide.x,
    )
    await page.keyboard.press('t')
    const title = await inFrame(90, 80)
    await page.mouse.click(title.x, title.y)
    const frame = await (await page.$('iframe[title="Home"]'))!.contentFrame()
    await frame!.waitForSelector('h1[contenteditable]')
    expect(await page.$('textarea[data-drawing-input]')).toBeNull()
  })
})
