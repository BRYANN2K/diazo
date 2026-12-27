import { beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { entered, nextFrames, pagePerTest } from './browser'
import { BAR, COMMENT_LINE, boxesOf, still } from './barStackRig'
import { cutWords } from './cutWords'
import { canvasFrame } from './canvasPageFixture'
import { COMMENTS, FLOATING, boxOf, headOf } from './rightHeadRig'

/* What somebody who cannot edit may do here (docs/design/interface.md, "The
   editor"): at the foot of the left column, or above the bar for a guest who
   closed it and for a commenter. */

const COLUMN = '[data-layers-panel]'
const FOOT = `${COLUMN} [data-access-note]`
const ABOVE = '[data-bar-dock] [data-access-note]'
const SAID = '[data-access-said]'
const GUEST = 'You can look around. Sign up to comment, ask and edit.'
const VIEWER = 'You can look at this canvas. To comment or change something, you need more than a link.'
/* the names somebody typed, which may end in "…" */
const TYPED = ['Website', 'Home', 'One', 'Two', 'Tester']
const MANY = Array.from({ length: 50 }, (_, at) =>
  canvasFrame({ id: `f${at}`, name: `Frame ${at}`, x: at * 900, y: 0, width: 800, height: 500 }),
)

describe.skipIf(!findBrowserPath())('what one may do here', { timeout: 30_000 }, () => {
  const pages = pagePerTest()
  let page: Page
  let head: ReturnType<typeof headOf>

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(5_000)
    head = headOf(page)
  })

  async function openAs(who: 'guest' | 'view' | 'comment' | 'edit', options: Parameters<typeof head.open>[0] = {}) {
    await head.open({ ...options, guest: who === 'guest' })
    await head.canvas({ role: who === 'guest' ? 'view' : who }, options.frames)
  }
  const text = (selector: string) => page.$eval(`${selector} p`, (el) => el.textContent)
  const buttons = (selector: string) =>
    page.$$eval(`${selector} button`, (all) =>
      all.map((el) => [el.textContent, getComputedStyle(el).backgroundColor === 'rgb(11, 11, 12)']),
    )
  /** The words of a note a person sees, wherever they are. */
  const shown = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('p, span')]
        .filter((el) => !el.children.length && el.checkVisibility() && el.getBoundingClientRect().width > 1)
        .map((el) => el.textContent!)
        .filter((one) => /^You can (look|only|comment)/.test(one)),
    )

  it.each([
    ['docked', {}],
    ['floating', FLOATING],
  ])('stands at the foot of the column on each tab, for a guest and for a viewer, %s', async (_, storage) => {
    for (const who of ['guest', 'view'] as const) {
      await openAs(who, { storage })
      for (const tab of [1, 2]) {
        await page.click(`${COLUMN} [role="tab"]:nth-of-type(${tab})`)
        await nextFrames(page)
        const [note, column] = [await boxOf(page, FOOT), await boxOf(page, COLUMN)]
        expect(note.left).toBeGreaterThan(column.left)
        expect(note.right).toBeLessThan(column.right)
        expect(column.bottom - note.bottom).toBeGreaterThanOrEqual(8)
        expect(column.bottom - note.bottom).toBeLessThanOrEqual(14)
        expect(await text(FOOT)).toBe(who === 'guest' ? GUEST : VIEWER)
        /* Sign up is the black one; a viewer has no button at all */
        expect(await buttons(FOOT)).toEqual(
          who === 'guest'
            ? [
                ['Sign up', true],
                ['Sign in', false],
              ]
            : [],
        )
        /* once on the screen, and nothing above the bar */
        expect(await shown()).toHaveLength(1)
        expect(await boxesOf(page, '[data-bar-dock] > *')).toHaveLength(1)
      }
    }
  })

  it('leaves the last row of a long list in reach above it, on each tab', async () => {
    for (const height of [900, 600]) {
      await openAs('guest', { frames: MANY, height })
      const reached = await page.evaluate(async (foot) => {
        const row = [...document.querySelectorAll('[data-layers-panel] *')].filter(
          (el) => !el.children.length && el.textContent === 'Frame 0',
        )[0]!
        row.scrollIntoView({ block: 'end' })
        await new Promise((done) => requestAnimationFrame(done))
        const { left, bottom, top } = row.getBoundingClientRect()
        return {
          under: bottom <= document.querySelector(foot)!.getBoundingClientRect().top,
          hit: document.elementFromPoint(left + 4, (top + bottom) / 2) === row,
        }
      }, FOOT)
      expect(reached).toEqual({ under: true, hit: true })
      await page.click(`${COLUMN} [role="tab"]:nth-of-type(2)`)
      await nextFrames(page)
      const panels = await boxesOf(page, `${COLUMN} [role="tabpanel"]`)
      const note = await boxOf(page, FOOT)
      for (const panel of panels) expect(panel.bottom).toBeLessThanOrEqual(note.top)
    }
  })

  it('stands above the bar for a guest who closed the column, 12px up, and goes back with it', async () => {
    await openAs('guest')
    await page.keyboard.press('l')
    await page.waitForSelector(ABOVE)
    const [note, bar] = [await boxOf(page, ABOVE), await boxOf(page, BAR)]
    expect(bar.top - note.bottom).toBe(12)
    expect(Math.abs(note.left + note.right - bar.left - bar.right)).toBeLessThan(2)
    expect(await text(ABOVE)).toBe(GUEST)
    expect(await buttons(ABOVE)).toEqual([
      ['Sign up', true],
      ['Sign in', false],
    ])
    /* the canvas is under the air beside it */
    const beside = await page.evaluate(
      ({ left, bottom }) =>
        [
          [left - 8, bottom - 10],
          [left + 40, bottom + 6],
        ].map(([x, y]) => !!document.elementFromPoint(x!, y!)?.closest('.stage')),
      note,
    )
    expect(beside).toEqual([true, true])
    await page.keyboard.press('l')
    await page.waitForSelector(FOOT)
    expect(await page.$(ABOVE)).toBeNull()
  })

  it('says it in the head alone to a viewer who closed the column', async () => {
    await openAs('view')
    await page.keyboard.press('l')
    await page.waitForSelector(COLUMN, { hidden: true })
    expect(await shown()).toEqual([])
    expect(await page.$eval('[data-canvas-head]', (el) => el.textContent)).toContain('View only')
  })

  const comments = () => page.$eval(COMMENT_LINE, (el) => el.textContent).catch(() => null)
  /** The column at the right, by its door at the top: it opens the comments and closes them. */
  async function openComments() {
    await page.click(COMMENTS)
    await page.waitForSelector('[data-right-column] [data-ask-view="comments"]')
  }
  async function closeComments() {
    await page.click(COMMENTS)
    await page.waitForSelector('[data-right-column]', { hidden: true })
  }
  const COMMENTER = 'You can comment hereDraw on the page, say what you think.'

  it.each(['light', 'dark'])(
    'gives a commenter one line, white on black, 32px, 12px over the bar, in %s',
    async (theme) => {
      for (const width of [1440, 901]) {
        await openAs('comment', { width, storage: { 'doop-theme': theme } })
        await still(page)
        expect(await page.$('[data-access-note], [data-bar-dock] > [role="status"]')).toBeNull()
        const [line, bar] = [await boxOf(page, COMMENT_LINE), await boxOf(page, BAR)]
        expect([line.bottom - line.top, bar.top - line.bottom]).toEqual([32, 12])
        expect(Math.abs(line.left + line.right - bar.left - bar.right)).toBeLessThan(2)
        expect(await comments()).toBe(COMMENTER)
        const look = await page.$eval(COMMENT_LINE, (el) => {
          const [name, how] = [...el.children].map((one) => getComputedStyle(one))
          return [getComputedStyle(el).backgroundColor, name!.color, name!.fontWeight, how!.fontWeight]
        })
        expect(look).toEqual(['rgb(11, 11, 12)', 'rgb(255, 255, 255)', '500', '400'])
        /* the canvas is under its words, and its cross alone takes the pointer */
        const hit = await page.evaluate(
          ({ left, right, top }) =>
            [left + 40, right - 16].map((x) => {
              const under = document.elementFromPoint(x, top + 16)
              return under?.closest('button')?.ariaLabel ?? !!under?.closest('.stage')
            }),
          line,
        )
        expect(hit).toEqual([true, 'Dismiss'])
      }
    },
  )

  it.each(['en', 'pt-BR'])('cuts the sentence of a commenter alone when the room is short, in %s', async (locale) => {
    for (const { width, layout } of [{ width: 1440 }, { width: 901 }, { width: 901, layout: FLOATING }].map((one) => ({
      layout: {},
      ...one,
    }))) {
      await openAs('comment', { width, storage: { 'doop-locale': locale, ...layout } })
      await still(page)
      const cut = () =>
        page.$eval(COMMENT_LINE, (el) => [...el.children].map((one) => one.scrollWidth > one.clientWidth))
      /* since DIA-100 the bar of a commenter is small: at 901px it fits between the two
         columns and keeps its place there when one closes. The line is on its middle, so it
         has the room of that place alone */
      expect(await cut(), `${width}`).toEqual([false, width === 901, false])
      /* a commenter has no settings at the right, so the room is made short here */
      await page.$eval(COMMENT_LINE, (el) => ((el as HTMLElement).style.maxWidth = '260px'))
      expect(await cut()).toEqual([false, true, false])
      const [line, cross] = [await boxOf(page, COMMENT_LINE), await boxOf(page, `${COMMENT_LINE} button`)]
      expect(line.right - line.left).toBe(260)
      expect(cross.right).toBeLessThanOrEqual(line.right)
    }
  })

  it.each(['the pointer', 'Enter', 'Space'])(
    'puts the line of a commenter away by %s, until the next visit',
    async (by) => {
      await openAs('comment')
      await still(page)
      if (by === 'the pointer') await page.click(`${COMMENT_LINE} button`)
      else {
        await page.focus(`${COMMENT_LINE} button`)
        await page.keyboard.press(by as 'Enter' | 'Space')
      }
      await page.waitForSelector(COMMENT_LINE, { hidden: true })
      /* not after a tool, the columns, or as the note of a phone */
      for (const key of ['m', 'v', 'l', 'l'] as const) {
        await page.keyboard.press(key)
        await nextFrames(page)
        expect(await shown(), key).toEqual([])
      }
      await openComments()
      await closeComments()
      expect(await comments()).toBeNull()
      await page.setViewport({ width: 390, height: 900 })
      await nextFrames(page)
      expect(await shown()).toEqual([])
      await openAs('comment')
      expect(await comments()).toBe(COMMENTER)
    },
  )

  it('gives the place of a commenter’s line to what says how a tool works, and not to the comments', async () => {
    await openAs('comment')
    /* the tools with a line are not a commenter's: their keys do nothing */
    for (const key of ['f', 'r', 'o', 'p', 't', 'c', 'h', 'v'] as const) {
      await page.keyboard.press(key)
      await nextFrames(page)
      expect(await page.$('[data-tool-line]'), key).toBeNull()
      expect(await comments(), key).toBe(COMMENTER)
    }
    /* so the rule is held with a tool put in the hand by the test */
    await head.set({ tool: 'frame' })
    expect(await page.$$eval('[data-tool-line], [data-comment-line]', (all) => all.length)).toBe(1)
    expect(await comments()).toBeNull()
    await page.keyboard.press('v')
    await nextFrames(page)
    expect(await comments()).toBe(COMMENTER)
    /* Mark is a commenter's, and says how it works in the same place */
    await page.keyboard.press('m')
    await nextFrames(page)
    expect(await comments()).toBeNull()
    await entered(page, '[data-tool-line="mark"]')
    const [line, bar] = [await boxOf(page, '[data-tool-line="mark"]'), await boxOf(page, '[data-editor-bar]')]
    expect(bar.top - line.bottom).toBe(12)
    await page.keyboard.press('Escape')
    await nextFrames(page)
    expect(await comments()).toBe(COMMENTER)
    /* they open beside the canvas, and cover nothing of it */
    await openComments()
    expect(await comments()).toBe(COMMENTER)
    await closeComments()
    expect(await comments()).toBe(COMMENTER)
  })

  it('has nothing for who can edit', async () => {
    await openAs('edit')
    expect(await page.$('[data-access-note], [data-comment-line]')).toBeNull()
    expect(await shown()).toEqual([])
    expect(await page.$eval(SAID, (el) => el.textContent)).toBe('')
  })

  it.each([
    ['guest', GUEST, ['l', 'l']],
    ['comment', 'You can comment here. Draw on the page, say what you think.', ['m', 'v', 'l', 'l']],
  ] as const)('is said once to a %s, and not again when it moves or comes back', async (who, said, keys) => {
    await openAs(who)
    expect(await page.$eval(SAID, (el) => [el.getAttribute('role'), el.textContent])).toEqual(['status', said])
    await page.$eval(SAID, (el) => {
      const seen = { changes: 0 }
      Object.assign(window, { seen })
      new MutationObserver(() => seen.changes++).observe(el, { childList: true, characterData: true, subtree: true })
    })
    for (const key of keys) {
      await page.keyboard.press(key)
      await nextFrames(page)
    }
    expect(await page.evaluate(() => (window as unknown as { seen: { changes: number } }).seen.changes)).toBe(0)
    /* the words one sees are not read a second time */
    const words = await page.$$eval('[data-access-note] p, [data-comment-line] > span', (all) =>
      all.map((el) => el.ariaHidden),
    )
    expect(new Set(words)).toEqual(new Set(['true']))
  })

  it('has its words in Portuguese', async () => {
    await openAs('guest', { storage: { 'doop-locale': 'pt-BR' } })
    expect(await text(FOOT)).toBe('Você pode explorar. Cadastre-se para comentar, pedir e editar.')
    expect((await buttons(FOOT)).map(([word]) => word)).toEqual(['Criar conta', 'Entrar'])
    await openAs('view', { storage: { 'doop-locale': 'pt-BR' } })
    expect(await text(FOOT)).toBe(
      'Você pode ver este canvas. Para comentar ou mudar algo, é preciso mais do que um link.',
    )
    await openAs('comment', { storage: { 'doop-locale': 'pt-BR' } })
    expect(await comments()).toBe('Você pode comentar aquiDesenhe na página, diga o que acha.')
    expect(await page.$eval(`${COMMENT_LINE} button`, (el) => el.ariaLabel)).toBe('Dispensar')
  })

  /** What is cut on the page of the words the note has. */
  async function cutInNote() {
    const own = await page.$$eval('[data-access-note] p, [data-access-note] button', (all) =>
      all.map((el) => el.textContent!),
    )
    return (await cutWords(page, TYPED)).filter((problem) => own.some((one) => problem.includes(one.slice(0, 20))))
  }
  it.each(['en', 'pt-BR'])('cuts no word of it, in %s', async (locale) => {
    for (const width of [1440, 901])
      for (const who of ['guest', 'view'] as const) {
        await openAs(who, { width, storage: { 'doop-locale': locale } })
        expect(await cutInNote()).toEqual([])
        await page.keyboard.press('l')
        await nextFrames(page)
        expect(await cutInNote()).toEqual([])
      }
  })

  it.each([900, 390])('leaves a phone of %ipx its note above the bar, for each of the three', async (width) => {
    for (const who of ['guest', 'view', 'comment'] as const) {
      await openAs(who, { width })
      expect(await page.$('[data-access-note], [data-access-said], [data-comment-line]')).toBeNull()
      const note = (await boxesOf(page, '[data-bar-dock] [role="status"]'))[0]!
      expect((await boxOf(page, BAR)).top - note.bottom).toBe(8)
    }
  })
})
