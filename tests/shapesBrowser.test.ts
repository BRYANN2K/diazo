import { beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { entered, fixtureUrl, pagePerTest } from './browser'

/* The measures and the states of "The shared pieces" (docs/design/interface.md),
   read on the screen: what a browser draws, not the names of the classes. */

const WIDE = { width: 1440, height: 1400 }
const PHONE = { width: 390, height: 1400 }

const THEMES = {
  light: {
    ink: '#0b0b0c',
    soft: '#66666b',
    paper: '#ffffff',
    onInk: '#ffffff',
    edge: '#c9c9cf',
    line: '#e2e2e4',
    danger: '#b4232c',
  },
  dark: {
    ink: '#f4f4f5',
    soft: '#a4a4ab',
    paper: '#1a1a1c',
    onInk: '#0b0b0c',
    edge: '#4a4a51',
    line: '#2c2c30',
    danger: '#ff8a8f',
  },
} as const
type Theme = keyof typeof THEMES
const BLACK = '#0b0b0c'
const WHITE = '#ffffff'

/* the looks that share one drawing (the names are older than the drawings) */
const LOOKS = {
  main: ['primary', 'solid', 'action'],
  outlined: ['default', 'clear', 'glass', 'agent'],
  plain: ['ghost', 'bare'],
  deletes: ['danger', 'danger-solid'],
}

describe.skipIf(!findBrowserPath())('the shapes of the shared pieces', { timeout: 30_000 }, () => {
  const pages = pagePerTest()
  let page: Page

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(5_000)
    await page.setViewport(WIDE)
    await page.goto(fixtureUrl('shapes.html'))
    await page.waitForFunction(() => 'shapes' in window)
  })

  type Shapes = { shapes: { pieces(scale: string): void; dialog(size: string): void } }

  async function show(scale: 'page' | 'editor', { theme = 'light' as Theme, viewport = WIDE } = {}) {
    await page.setViewport(viewport)
    await page.evaluate(
      async (scale, dark) => {
        document.documentElement.classList.toggle('dark', dark)
        ;(window as unknown as Shapes).shapes.pieces(scale)
        await document.fonts.ready
      },
      scale,
      theme === 'dark',
    )
    await still()
  }

  /** nothing eases any more: a hover, a focus, an entrance */
  const still = () =>
    page.evaluate(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      await Promise.allSettled(document.getAnimations().map((one) => one.finished))
    })

  const piece = (name: string) => `[data-p="${name}"]`

  /** what one sees of an element: colours as #rrggbb, sizes in px. `line` is the
   *  line round it that takes no room (a ring, or a border), with its width */
  const look = (selector: string) =>
    page.$eval(selector, (el) => {
      const hex = (colour: string) => {
        const [r = 0, g = 0, b = 0, a = 1] = (colour.match(/[\d.]+/g) ?? []).map(Number)
        const rgb = `#${[r, g, b].map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`
        return a === 0 ? 'none' : a === 1 ? rgb : `${rgb} ${Math.round(a * 100)}%`
      }
      const css = getComputedStyle(el)
      const box = el.getBoundingClientRect()
      const ring = [...css.boxShadow.matchAll(/(rgba?\([^)]*\)) 0px 0px 0px ([\d.]+)px/g)].find((m) => Number(m[2]) > 0)
      const border = parseFloat(css.borderTopWidth)
      return {
        height: box.height,
        width: box.width,
        corner: parseFloat(css.borderTopLeftRadius),
        air: parseFloat(css.paddingLeft) + border,
        fill: hex(css.backgroundColor),
        words: hex(css.color),
        size: parseFloat(css.fontSize),
        weight: css.fontWeight,
        underlined: css.textDecorationLine === 'underline' && hex(css.textDecorationColor),
        line: ring ? `${ring[2]}px ${hex(ring[1]!)}` : border ? `${border}px ${hex(css.borderTopColor)}` : 'none',
        outline:
          css.outlineStyle === 'none' ? 'none' : `${css.outlineWidth} ${hex(css.outlineColor)} ${css.outlineOffset}`,
      }
    })

  /** the pointer on a piece; false in a browser that has no mouse */
  async function point(name: string): Promise<boolean> {
    await page.hover(piece(name))
    await still()
    return page.evaluate(() => matchMedia('(hover: hover)').matches)
  }

  const middle = (selector: string) =>
    page.$eval(selector, (el) => {
      const { x, y, width, height } = el.getBoundingClientRect()
      return { x: x + width / 2, y: y + height / 2 }
    })

  it.each([
    { scale: 'page', tall: { height: 36, corner: 8, air: 14 } },
    { scale: 'editor', tall: { height: 28, corner: 6, air: 11 } },
  ] as const)('gives a button and a field their height by the place they are in: $scale', async ({ scale, tall }) => {
    await show(scale)
    const small = { height: 28, corner: 6 }
    for (const size of ['md', 'bar', 'lg']) expect(await look(piece(`size-${size}`)), size).toMatchObject(tall)
    for (const size of ['pill', 'sm'])
      expect(await look(piece(`size-${size}`)), size).toMatchObject({ ...small, air: 11 })
    for (const glyph of ['size-icon-sm', 'glyph-sm', 'glyph-md', 'glyph-lg'])
      expect(await look(piece(glyph)), glyph).toMatchObject({ ...small, width: 28 })
    expect(await look(piece('size-icon'))).toMatchObject({
      height: tall.height,
      width: tall.height,
      corner: tall.corner,
    })
    for (const size of ['inline', 'auto']) expect((await look(piece(`size-${size}`))).corner, size).toBe(6)

    const field = { height: tall.height, corner: tall.corner, air: scale === 'page' ? 10 : 8 }
    expect(await look(piece('input'))).toMatchObject(field)
    expect(await look(piece('select-md'))).toMatchObject(field)
    for (const name of ['input-sm', 'select-sm'])
      expect(await look(piece(name)), name).toMatchObject({ ...small, air: 8 })
    for (const plain of LOOKS.plain) expect((await look(piece(`look-${plain}`))).air, plain).toBe(8)
  })

  it('keeps the heights of a phone, with corners of 6 up to 30px and 8 above', async () => {
    await show('page', { viewport: PHONE })
    const heights = {
      'size-pill': 22,
      'size-sm': 28,
      'size-md': 32,
      'size-bar': 32,
      'size-lg': 36,
      'size-icon': 32,
      'size-icon-sm': 26,
      'glyph-sm': 24,
      'glyph-md': 30,
      'glyph-lg': 32,
      input: 32,
      'input-sm': 30,
      'select-md': 32,
      'select-sm': 30,
    }
    const seen = Object.fromEntries(
      await Promise.all(
        Object.keys(heights).map(async (name) => {
          const { height, corner } = await look(piece(name))
          return [name, `${height}px, corners of ${corner}`]
        }),
      ),
    )
    expect(seen).toEqual(
      Object.fromEntries(
        Object.entries(heights).map(([name, height]) => [name, `${height}px, corners of ${height > 30 ? 8 : 6}`]),
      ),
    )
  })

  it.each(['light', 'dark'] as const)('draws the three looks of a button, and what deletes: %s', async (theme) => {
    const c = THEMES[theme]
    await show('page', { theme })
    for (const name of LOOKS.main)
      expect(await look(piece(`look-${name}`)), name).toMatchObject({ fill: c.ink, words: c.onInk, line: 'none' })
    for (const name of LOOKS.outlined)
      expect(await look(piece(`look-${name}`)), name).toMatchObject({
        fill: c.paper,
        words: c.ink,
        line: `1px ${c.edge}`,
      })
    for (const name of LOOKS.plain)
      expect(await look(piece(`look-${name}`)), name).toMatchObject({ fill: 'none', words: c.soft, line: 'none' })
    for (const name of LOOKS.deletes)
      expect(await look(piece(`look-${name}`)), name).toMatchObject({
        fill: c.paper,
        words: c.danger,
        line: `1px ${c.edge}`,
      })
    expect(await look(piece('look-bare-danger'))).toMatchObject({ fill: 'none', words: c.danger, line: 'none' })
    expect(await look(piece('look-link'))).toMatchObject({ fill: 'none', words: c.ink, underlined: c.edge })
    for (const name of ['off', 'off-primary']) {
      const off = await look(piece(name))
      expect(off, name).toMatchObject({ words: c.soft, line: 'none' })
      expect(off.fill, name).toMatch(theme === 'light' ? /^#0b0b0c 8%$/ : /^#ffffff 7%$/)
    }
    /* the square of an agent stands before the words of what it will do */
    const square = await page.$eval(piece('look-agent'), (el) => {
      const css = getComputedStyle(el, '::before')
      return [css.width, css.height, css.backgroundColor, css.borderTopWidth]
    })
    expect(square).toEqual(['10px', '10px', 'rgb(16, 203, 255)', '1px'])
  })

  it.each(['light', 'dark'] as const)('shows that a glyph alone is off: %s', async (theme) => {
    const c = THEMES[theme]
    await show('page', { theme })
    const plain = ['ghost', 'bare'].flatMap((look) => ['icon', 'icon-sm', 'inset'].map((size) => `${look}-${size}`))
    for (const name of [...plain, 'quiet', 'danger', 'toolbar', 'bar']) {
      expect(await look(piece(`${name}-rest`)), name).toMatchObject({ fill: 'none', words: c.ink })
      expect(await look(piece(`${name}-off`)), name).toMatchObject({ fill: 'none', words: c.soft })
    }
  })

  it.each(['light', 'dark'] as const)('answers the pointer and the keyboard: %s', async (theme) => {
    const c = THEMES[theme]
    await show('page', { theme })
    if (await point('look-default')) {
      expect((await look(piece('look-default'))).line).toBe(`1px ${c.ink}`)
      await point('look-danger')
      expect((await look(piece('look-danger'))).line).toBe(`1px ${c.danger}`)
      await point('look-ghost')
      expect((await look(piece('look-ghost'))).fill).toMatch(/ (8|7)%$/)
      await point('select-md')
      expect((await look(piece('select-md'))).line).toBe(`1px ${c.ink}`)
    }
    await page.focus(piece('look-solid'))
    await page.keyboard.press('Tab')
    await still()
    expect((await look(piece('look-action'))).outline).toBe(`2px ${c.ink} 2px`)
    await page.focus(piece('danger-rest'))
    for (const tool of ['toolbar-rest', 'bar-rest']) {
      await page.keyboard.press('Tab')
      await still()
      expect((await look(piece(tool))).outline, tool).toBe(`2px ${c.ink} 2px`)
    }
    await page.click(piece('input'))
    await still()
    expect((await look(piece('input'))).line).toBe(`2px ${c.ink}`)
  })

  it.each(['light', 'dark'] as const)('turns a switch, a tick, a radio and a segment on: %s', async (theme) => {
    const c = THEMES[theme]
    await show('page', { theme })
    const thumb = `${piece('switch')} [data-slot="switch-thumb"]`
    const inside = async () => {
      const [outer, inner] = await Promise.all(
        [piece('switch'), thumb].map((s) => page.$eval(s, (el) => el.getBoundingClientRect().toJSON() as DOMRect)),
      )
      return { left: inner!.left - outer!.left, right: outer!.right - inner!.right, top: inner!.top - outer!.top }
    }
    expect(await look(piece('switch'))).toMatchObject({
      width: 36,
      height: 22,
      corner: 6,
      fill: c.paper,
      line: `1px ${c.soft}`,
    })
    expect(await look(thumb)).toMatchObject({ width: 16, height: 16, corner: 3 })
    expect(await inside()).toEqual({ left: 3, right: 17, top: 3 })

    const tick = `${piece('tick')} [data-slot="checkbox-control"] > span`
    const radio = (name: string) => `${piece(`radio-${name}`)} [data-slot="radio-mark"]`
    expect(await look(tick)).toMatchObject({ width: 18, height: 18, corner: 4, fill: c.paper, line: `1px ${c.soft}` })
    expect(await look(radio('one'))).toMatchObject({ width: 18, height: 18, line: `5px ${c.ink}` })
    expect(await look(radio('two'))).toMatchObject({ width: 18, height: 18, line: `1px ${c.soft}` })
    expect((await look(radio('two'))).corner).toBeGreaterThanOrEqual(9)

    for (const name of ['switch', 'tick', 'radio-two', 'segment-right']) {
      const { x, y } = await middle(piece(name))
      await page.mouse.click(x, y)
    }
    await page.mouse.move(0, 0)
    await still()
    expect((await look(piece('switch'))).fill).toBe(c.ink)
    expect((await look(thumb)).fill).toBe(c.onInk)
    expect(await inside()).toEqual({ left: 17, right: 3, top: 3 })
    expect(await look(tick)).toMatchObject({ fill: c.ink, words: c.onInk })
    expect((await look(radio('one'))).line).toBe(`1px ${c.soft}`)
    expect((await look(radio('two'))).line).toBe(`5px ${c.ink}`)

    expect(await look(piece('segments'))).toMatchObject({ height: 36, corner: 8, air: 2 })
    expect(await look(piece('segment-right'))).toMatchObject({ height: 32, air: 14, weight: '500', words: c.ink })
    expect(await look(piece('segment-left'))).toMatchObject({ height: 32, air: 14, weight: '500', words: c.soft })
    const sheet = `${piece('segments')} > span`
    expect(await look(sheet)).toMatchObject({ corner: 6, fill: c.paper, line: `1px ${c.line}` })
    await show('editor', { theme })
    expect((await look(piece('segments'))).height).toBe(28)
    for (const name of ['segment-left', 'segment-right'])
      expect(await look(piece(name)), name).toMatchObject({ height: 24, air: 10, weight: '500' })
  })

  it.each(['light', 'dark'] as const)('says under a field why it is wrong: %s', async (theme) => {
    const c = THEMES[theme]
    await show('page', { theme })
    const reason = `${piece('field')} [data-slot="field-error"] p`
    expect((await look(piece('key'))).line).toBe(`1px ${c.edge}`)
    expect(await page.$(reason)).toBeNull()
    await page.click(piece('send'))
    await page.waitForSelector(reason)
    await page.mouse.move(0, 0)
    await still()
    expect((await look(piece('key'))).line).toBe(`2px ${c.danger}`)
    expect((await look(reason)).words).toBe(c.danger)
    const gap = await page.evaluate(
      (above, under) =>
        document.querySelector(under)!.getBoundingClientRect().top -
        document.querySelector(above)!.getBoundingClientRect().bottom,
      piece('key'),
      reason,
    )
    expect(gap).toBe(6)
    /* and a screen reader reads both with the field: what helps, then what is wrong */
    const field = await page.$(piece('key'))
    const heard = await page.accessibility.snapshot({ root: field! })
    expect(heard).toMatchObject({ role: 'textbox', name: 'Key', invalid: 'true' })
    expect(heard!.description).toBe('You find it in your account. This key has expired.')
  })

  it.each(['light', 'dark'] as const)('opens a menu with lines of 28px: %s', async (theme) => {
    const c = THEMES[theme]
    await show('page', { theme })
    await page.click(piece('menu-trigger'))
    await entered(page, piece('menu'))
    await still()
    expect(await look(piece('menu'))).toMatchObject({ corner: 10, air: 4, fill: c.paper })
    /* one of its lines carries a key, and only a label may widen it, not a sentence */
    expect(await page.$eval(piece('menu'), (el) => (el as HTMLElement).offsetWidth)).toBe(220)
    expect(await look(piece('menu-line'))).toMatchObject({ height: 28, corner: 6, words: c.ink })
    expect(await look(piece('menu-key'))).toMatchObject({ size: 12, words: c.soft })
    expect((await look(piece('menu-off'))).words).toBe(c.soft)
    expect((await look(piece('menu-delete'))).words).toBe(c.danger)
    await page.keyboard.press('End')
    await still()
    expect((await look(piece('menu-delete'))).fill).toMatch(/ (8|7)%$/)
  })

  it.each([
    ['confirm', 400],
    ['sm', 520],
    ['md', 520],
    ['lg', 720],
    ['xl', 720],
    ['code', 980],
  ] as const)('opens a dialog (%s) %ipx wide, with the sizes of a page over the editor', async (size, width) => {
    await page.evaluate((size) => (window as unknown as Shapes).shapes.dialog(size), size)
    const dialog = '[role="dialog"], [role="alertdialog"]'
    await entered(page, dialog)
    await still()
    expect(await look(dialog)).toMatchObject({ width, corner: 16, air: 20 })
    /* the buttons at the bottom right, the main one last */
    const at = await page.$eval(dialog, (el) => {
      const box = el.getBoundingClientRect()
      const buttons = [...el.querySelectorAll('button')].map((b) => ({
        words: b.textContent,
        box: b.getBoundingClientRect(),
      }))
      const foot = buttons.filter((b) => b.words).sort((a, b) => a.box.left - b.box.left)
      return {
        foot: foot.map((b) => `${b.words} ${b.box.height}`),
        last: [box.right - foot.at(-1)!.box.right, box.bottom - foot.at(-1)!.box.bottom],
      }
    })
    expect(await head(dialog)).toEqual({
      title: '24px, 20px from the top',
      cross: '28px, 14px from the edge',
      apart: 0,
    })
    expect(at.foot).toEqual(['Cancel 36', size === 'confirm' ? 'Delete 36' : 'Save 36'])
    expect(at.last).toEqual([20, 20])
    if (size === 'confirm') {
      const words = await page.$$eval(`${dialog.split(',')[1]} button`, (els) =>
        els.map((el) => [el.textContent, getComputedStyle(el).color]),
      )
      expect(words).toContainEqual(['Delete', 'rgb(180, 35, 44)'])
    } else expect((await look(piece('title'))).size).toBe(16)
  })

  /** the title of a dialog and its cross; `apart`, from the middle of one to the middle of the other */
  const head = (dialog: string) =>
    page.$eval(dialog, (el) => {
      const box = el.getBoundingClientRect()
      const title = el.querySelector('h2')!.getBoundingClientRect()
      const cross = [...el.querySelectorAll('button')].find((b) => !b.textContent)!.getBoundingClientRect()
      return {
        title: `${title.height}px, ${title.top - box.top}px from the top`,
        cross: `${cross.height}px, ${box.right - cross.right}px from the edge`,
        apart: title.top + title.height / 2 - (cross.top + cross.height / 2),
      }
    })

  it.each(['confirm', 'md'])('keeps the cross of a dialog level with its title on a phone: %s', async (size) => {
    await page.setViewport(PHONE)
    await page.evaluate((size) => (window as unknown as Shapes).shapes.dialog(size), size)
    const dialog = '[role="dialog"], [role="alertdialog"]'
    await entered(page, dialog)
    await still()
    expect(await head(dialog)).toEqual({
      title: '24px, 20px from the top',
      cross: '30px, 13px from the edge',
      apart: 0,
    })
  })

  it.each(['light', 'dark'] as const)('writes a tip and a notice in white on black: %s', async (theme) => {
    await show('page', { theme })
    await page.focus(piece('menu-trigger'))
    await page.keyboard.press('Tab')
    await page.waitForSelector('[data-slot="tooltip"]')
    await still()
    const line = `1px ${THEMES[theme].line}`
    const tip = await look('[data-slot="tooltip"]')
    expect(tip).toMatchObject({ height: 24, corner: 6, air: 8, size: 12, fill: BLACK, words: WHITE, line })
    expect(await look('[data-slot="tooltip"] [data-slot="kbd"]')).toMatchObject({ words: '#a4a4ab', fill: 'none' })

    const notice = await look(piece('notice'))
    expect(notice).toMatchObject({ height: 36, corner: 8, air: 14, size: 13, fill: BLACK, words: WHITE, line })
    expect(await look(piece('notice-action'))).toMatchObject({
      words: WHITE,
      underlined: WHITE,
      weight: '500',
      size: 13,
    })
    expect((await look(`${piece('notice')} > span`)).fill).toBe('#ff8a8f')
  })
})
