import { beforeEach, describe, expect, it } from 'vitest'
import type { KeyInput, Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import type { Locale } from '../src/lib/i18n/locale'
import { aPlan, aRun, asked, told } from './askRows'
import { nextFrames, pagePerTest } from './browser'
import { openAgentTab, openSettings } from './doors'
import { installEar, listens } from './fakeEar'
import { boxOf, FLOATING, headOf } from './rightHeadRig'

/* The bar at the bottom of the editor on a computer (DIA-100): what each role finds in
   it and where, what is lit, what shows of it in a small room, and when Ask is outlined.
   Real pointer, real keys, and what is on the screen. How its cuts are worked out:
   tests/barTools.test.ts. What left it: tests/barDoorsBrowser.test.ts. */

const BAR = '[data-editor-bar]'
const STRIP = `${BAR} [data-bar-tools]`
const ASK = `${BAR} [data-ask]`
const PROTOTYPE = `${BAR} [data-prototype-switch]`
const MENU = '[role="menu"]'
const tool = (id: string) => `${BAR} [data-tool="${id}"]`

const BLACK = 'rgb(11, 11, 12)'
const WHITE = 'rgb(255, 255, 255)'
const YELLOW = 'rgb(255, 255, 45)'
const DRAWS = ['Select', 'Hand', 'Mark', 'Frame', 'Rectangle', 'Circle', 'Vector path', 'Text']
/** The two signs that the screens draw for the app alone (screen 512). */
const TWO_POINTS = 'M4.5 4h3.5v3.5H4.5zM16 16.5h3.5V20H16zM8 5.7h4.7a5 5 0 0 1 5 5v5.8'
const TWO_FRAMES = 'M4 7h5.5v10H4zM14.5 7H20v10h-5.5zM9.5 12h5'
/** Every tool of an editor by the name a screen reader says, and its keys. */
const KEYS = {
  Select: 'V',
  Hand: 'H',
  Mark: 'MC',
  Frame: 'F',
  Rectangle: 'R',
  Circle: 'O',
  'Vector path': 'P',
  Text: 'T',
}

type Role = 'edit' | 'comment' | 'view' | 'guest'

describe.skipIf(!findBrowserPath())('the bar of the tools', { timeout: 60_000 }, () => {
  const pages = pagePerTest()
  let page: Page
  let head: ReturnType<typeof headOf>

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(8_000)
    head = headOf(page)
  })

  async function open(role: Role = 'edit', options: { width?: number; storage?: Record<string, string> } = {}) {
    await head.open({ ...options, guest: role === 'guest' })
    await head.canvas({ role: role === 'guest' ? 'view' : role })
  }
  const press = async (key: KeyInput, ...held: KeyInput[]) => {
    for (const one of held) await page.keyboard.down(one)
    await page.keyboard.press(key)
    for (const one of held) await page.keyboard.up(one)
    await nextFrames(page)
  }
  const resize = async (width: number) => {
    await page.setViewport({ width, height: 900 })
    await nextFrames(page)
    await nextFrames(page)
  }
  const get = <T>(read: (s: ReturnType<Window['canvasPageHarness']['get']>) => T) =>
    page.evaluate(`(${read})(window.canvasPageHarness.get())`) as Promise<T>

  /** What the bar holds, left to right, and where: from its own left edge. */
  const bar = () =>
    page.$eval(BAR, (bar) => {
      const from = bar.getBoundingClientRect()
      const at = (el: Element) => {
        const { left, right, top, bottom, width, height } = el.getBoundingClientRect()
        return { left: left - from.left, right: right - from.left, top: top - from.top, bottom, width, height }
      }
      return {
        ...{ width: from.width, height: from.height, bottom: innerHeight - from.bottom },
        middle: from.left + from.width / 2,
        buttons: [...bar.querySelectorAll('button')].map((el) => ({
          ...{ name: el.ariaLabel ?? el.textContent, lit: el.ariaPressed === 'true', ...at(el) },
          glyph: el.querySelector('svg')?.getBoundingClientRect().width,
          drawing: el.querySelector('svg path')?.getAttribute('d'),
        })),
        lines: [...bar.querySelectorAll('span')].map(at).filter(({ width, height }) => width === 1 && height > 9),
      }
    })
  const lit = async () => (await bar()).buttons.filter((one) => one.lit).map((one) => one.name)

  it('holds the tools of each role, in their groups, and Ask for an editor alone', async () => {
    const HOLDS: Record<Role, string[]> = {
      edit: [...DRAWS, 'Prototype mode', 'Ask/'],
      comment: ['Select', 'Hand', 'Mark'],
      view: ['Select', 'Hand'],
      guest: ['Select', 'Hand'],
    }
    for (const [role, holds] of Object.entries(HOLDS) as [Role, string[]][]) {
      await open(role)
      const { buttons, lines, ...box } = await bar()
      expect(
        buttons.map(({ name }) => name),
        role,
      ).toEqual(holds)
      expect([box.height, box.bottom], role).toEqual([44, 16])
      /* the middle of the room between the two columns, also for who has none at the right */
      expect(Math.abs(box.middle - (292 + 1440 - 320) / 2), role).toBeLessThanOrEqual(0.5)

      const tools = buttons.filter(({ name }) => name !== 'Ask/')
      for (const one of tools) expect([one.width, one.height, one.top, one.glyph], one.name).toEqual([36, 36, 4, 18])
      const steps = tools.slice(1).map((one, i) => one.left - tools[i]!.right)
      if (role === 'edit') {
        const drawing = (name: string) => tools.find((one) => one.name === name)!.drawing
        expect([drawing('Vector path'), drawing('Prototype mode')]).toEqual([TWO_POINTS, TWO_FRAMES])
        /* a line in the middle of the air, on the two sides of what draws, and none by Ask */
        expect(steps).toEqual([2, 2, 17, 2, 2, 2, 2, 17])
        expect(lines.map(({ left }) => left)).toEqual([tools[2]!.right + 8, tools[7]!.right + 8])
        const ask = buttons.at(-1)!
        expect([ask.left - tools.at(-1)!.right, box.width - ask.right, ask.top, ask.height]).toEqual([8, 4, 4, 36])
      } else {
        expect(
          steps.every((step) => step === 2),
          role,
        ).toBe(true)
        expect(lines, role).toEqual([])
        expect(box.width - tools.at(-1)!.right, role).toBe(4)
      }
      expect(tools[0]!.left, role).toBe(4)
      /* there is room: nothing scrolls */
      expect(await page.$eval(STRIP, (el) => el.scrollWidth - el.clientWidth), role).toBe(0)
      expect(await page.$('[data-talk], [data-editor-more]'), role).toBeNull()
    }
  })

  it('says the name and the keys of each tool under the pointer, and no key for Prototype mode', async () => {
    await open()
    for (const [name, key] of Object.entries(KEYS))
      expect(await head.tip(`${BAR} [aria-label="${name}"]`), name).toBe(`${name}${key}`)
    expect(await head.tip(PROTOTYPE)).toBe('Prototype mode')
    expect(await head.tip(ASK)).toMatch(/\/$/)
    expect(await page.$eval(ASK, (el) => el.getAttribute('aria-keyshortcuts'))).toBe('/')
  })

  it('lights the tool in use with one fill that moves, and Prototype mode beside it', async () => {
    await open()
    const fill = () => boxOf(page, `${BAR} [data-slot="toolbar-highlight"]`)
    const colour = (selector: string) => page.$eval(selector, (el) => getComputedStyle(el).backgroundColor)
    const under = async (selector: string) => {
      const box = await boxOf(page, selector)
      await expect.poll(fill, { message: selector }).toEqual(box)
    }
    expect(await lit()).toEqual(['Select'])
    const off = await colour(PROTOTYPE)
    await page.click(PROTOTYPE)
    await page.mouse.move(700, 450)
    expect(await get((s) => s.prototypeMode)).toBe(true)
    expect(await lit()).toEqual(['Select', 'Prototype mode'])
    await under(tool('select'))
    await expect.poll(() => colour(PROTOTYPE)).not.toBe(off)
    /* a click, then a key: the switch stays as it was */
    await page.click(tool('path'))
    expect(await lit()).toEqual(['Vector path', 'Prototype mode'])
    await under(tool('path'))
    await press('t')
    expect(await lit()).toEqual(['Text', 'Prototype mode'])
    await under(tool('text'))
    await page.click(PROTOTYPE)
    expect([await get((s) => s.prototypeMode), await lit()]).toEqual([false, ['Text']])
  })

  it('lights nothing for the Zoom tool, which the pointer and the menu of the zoom tell', async () => {
    await open()
    await press('z')
    if ((await get((s) => s.tool)) !== 'zoom') await head.set({ tool: 'zoom' })
    expect(await lit()).toEqual([])
    /* it fades out */
    await expect
      .poll(() => page.$eval(`${BAR} [data-slot="toolbar-highlight"]`, (el) => getComputedStyle(el).opacity))
      .toBe('0')
    expect(await page.$eval('.stage', (el) => getComputedStyle(el).cursor)).toBe('zoom-in')
    await page.click('[data-people-head] [data-zoom-controls] button')
    const row = await page.waitForSelector(`${MENU} [role="menuitemcheckbox"]`)
    expect(await row!.evaluate((el) => [el.textContent, el.ariaChecked])).toEqual(['Zoom toolZ', 'true'])
  })

  /* ---- a small room ---- */

  /** The box of the part that scrolls, and of each tool in it, from the left of the window. */
  const strip = () =>
    page.$eval(STRIP, (el) => {
      const { left, right } = el.getBoundingClientRect()
      const tools = [...el.querySelectorAll('button')].map((one) => {
        const box = one.getBoundingClientRect()
        return { name: one.ariaLabel!, left: box.left, right: box.right }
      })
      return { left, right, at: el.scrollLeft, end: el.scrollWidth - el.clientWidth, tools }
    })
  /** The tool that an edge cuts in half, if one does. */
  const cutAt = async (edge: 'left' | 'right') => {
    const { tools, ...box } = await strip()
    return tools.find((one) => Math.abs((one.left + one.right) / 2 - box[edge]) < 0.6)?.name
  }
  /** Whole, with 4px of air for the ring. */
  const whole = async (name: string) => {
    const { left, right, tools } = await strip()
    const one = tools.find((tool) => tool.name === name)!
    return one.left - 4 >= left - 0.6 && one.right + 4 <= right + 0.6
  }
  const isWhole = (name: string, message = name) => expect.poll(() => whole(name), { message }).toBe(true)

  it.each([
    [901, {}, 'en'],
    [901, { ...FLOATING, 'doop:rulers': '1' }, 'en'],
    [901, { ...FLOATING, 'doop:rulers': '1' }, 'pt-BR'],
  ] as [number, Record<string, string>, Locale][])(
    'cuts a tool in half at %i with %j, in %s, and Ask is whole at the end',
    async (width, storage, locale) => {
      await open('edit', { width, storage: { ...storage, 'doop-locale': locale } })
      const left = await boxOf(page, '[data-layers-panel]')
      const right = await boxOf(page, '[data-right-column]')
      const all = await boxOf(page, BAR)
      expect(all.left).toBeGreaterThanOrEqual(left.right + 8)
      expect(all.right).toBeLessThanOrEqual(right.left - 8)
      expect(await cutAt('right')).toBeDefined()
      const ask = await boxOf(page, ASK)
      expect(all.right - ask.right).toBeCloseTo(4, 0)
      expect(await page.$eval(ASK, (el) => el.scrollWidth <= el.clientWidth)).toBe(true)
      expect(ask.left).toBeGreaterThanOrEqual((await strip()).right)
      /* every tool, by the keyboard: whole when it has it, ring included */
      await page.focus(tool('select'))
      for (const { name } of (await strip()).tools) {
        expect(await page.evaluate(() => document.activeElement!.ariaLabel)).toBe(name)
        await isWhole(name)
        await press('Tab')
      }
      expect(await page.evaluate((ask) => !!document.activeElement?.matches(ask), ASK)).toBe(true)
      expect(await cutAt('left')).toBeDefined()
      /* and none of it moved the page */
      expect(await page.evaluate(() => [document.scrollingElement!.scrollLeft, scrollX])).toEqual([0, 0])
    },
  )

  it('scrolls with a wheel, from one cut to the next, and the canvas does not move', async () => {
    await open('edit', { width: 901 })
    const camera = () => get((s) => s.viewport)
    const before = await camera()
    const start = await strip()
    expect(start.at).toBe(0)
    /* over Ask too: it is the wheel of the whole bar */
    const seen: (string | undefined)[] = []
    for (const over of [tool('hand'), ASK]) {
      const box = await boxOf(page, over)
      await page.mouse.move((box.left + box.right) / 2, (box.top + box.bottom) / 2)
      for (let turn = 0; turn < 4; turn++) {
        await page.mouse.wheel({ deltaY: 100 })
        await expect
          .poll(async () => {
            const one = (await strip()).at
            await nextFrames(page)
            return (await strip()).at === one
          })
          .toBe(true)
        const { at, end } = await strip()
        seen.push(at >= end - 0.6 ? await cutAt('left') : await cutAt('right'))
      }
    }
    expect(seen).not.toContain(undefined)
    await expect.poll(async () => (await strip()).at).toBeCloseTo(start.end, 0)
    for (let turn = 0; turn < 8; turn++) await page.mouse.wheel({ deltaY: -100 })
    await expect.poll(async () => (await strip()).at).toBeCloseTo(0, 0)
    /* what goes sideways is the browser's own, and settles on a cut as well */
    await page.mouse.wheel({ deltaX: 45 })
    await expect.poll(() => cutAt('right')).toBeDefined()
    expect(await camera()).toEqual(before)
  })

  it('keeps the tool in use in view, whatever changed it', async () => {
    await open('edit', { width: 901 })
    /* a key; then back to Select, as when a drawing ends */
    await press('t')
    await isWhole('Text')
    expect(await whole('Select')).toBe(false)
    await head.set({ tool: 'select' })
    await isWhole('Select')
    await press('p')
    await isWhole('Vector path')
    /* Prototype mode, from the main menu, changes no tool and moves nothing */
    const { at } = await strip()
    await page.evaluate(() => window.canvasPageHarness.get().setPrototypeMode(true))
    await nextFrames(page)
    expect((await strip()).at).toBe(at)

    /* a tool cut in half is one that can be clicked, and it comes whole */
    await press('v')
    await isWhole('Select')
    const half = (await cutAt('right'))!
    const { right } = await strip()
    const y = (await boxOf(page, BAR)).top + 22
    await page.mouse.click(right - 6, y)
    expect(await lit()).toContain(half)
    await isWhole(half)

    /* the window narrows on it, then a column opens on it */
    await press('Escape')
    await resize(1440)
    await press('t')
    await resize(901)
    await isWhole('Text', 'after the window')
    await head.set({ columnOpen: false, rightColumnOpen: false })
    await isWhole('Select', 'with the two columns closed')
    await isWhole('Text', 'with the two columns closed')
    await head.set({ columnOpen: true })
    await head.set({ rightColumnOpen: true })
    await isWhole('Text', 'after the two columns')
  })

  it('stays with Mark on, and is scrolled as it was after it', async () => {
    await open('edit', { width: 901 })
    await press('t')
    await isWhole('Text')
    const was = [await strip(), await boxOf(page, BAR)]
    await press('m')
    await isWhole('Mark')
    expect(await boxOf(page, BAR)).toEqual(was[1])
    await head.set({ tool: 'text' })
    await isWhole('Text')
    await nextFrames(page)
    expect([await strip(), await boxOf(page, BAR)]).toEqual(was)
  })

  /* ---- Ask ---- */

  it('is a black button with its key on yellow, that opens the line and closes it', async () => {
    await open()
    const look = () =>
      page.$eval(ASK, (el) => {
        const { backgroundColor, color, boxShadow } = getComputedStyle(el)
        const key = getComputedStyle(el.querySelector('[data-slot="tag"]')!)
        return [backgroundColor, color, boxShadow === 'none', key.backgroundColor, key.color]
      })
    await page.mouse.move(700, 450)
    expect(await look()).toEqual([BLACK, WHITE, true, YELLOW, BLACK])
    const opens = () => page.$eval(ASK, (el) => [el.ariaExpanded, el.getAttribute('aria-pressed')])
    expect(await opens()).toEqual(['false', null])
    await page.click(ASK)
    await page.waitForSelector('[data-ask-beside]')
    expect(await opens()).toEqual(['true', null])
    await page.click(ASK)
    await page.waitForSelector('[data-ask-beside]', { hidden: true })
    expect(await opens()).toEqual(['false', null])
    await press('/')
    await page.waitForSelector('[data-ask-beside]')
    expect(await opens()).toEqual(['true', null])
  })

  it('is outlined while Agent shows a black button that asks for a yes, and moves nothing', async () => {
    const plan = (id: string, status: 'proposed' | 'canceled' = 'proposed') =>
      told(id, 'Two screens.', id === 'a' ? 2 : 4, { plan: aPlan({ status }) })
    const run = aRun('needs_input', { waitingFor: 'plan' } as object)
    const chat = (...lines: ReturnType<typeof plan>[]) => ({
      runs: [run],
      chat: [asked('q1', 'Draw a landing page', 1), ...lines],
    })
    await open()
    await openAgentTab(page)
    await head.set({ ...chat(plan('a'), plan('b')), askView: 'ask' })
    /* the tab opened on a new conversation: this one came after */
    await page.click('[data-right-column] [data-ask-recent]')
    const go = '[data-right-column] ::-p-xpath(.//button[contains(.,"Go design")])'
    await page.waitForSelector(go)
    await page.mouse.move(700, 450)
    const outlined = () =>
      page.$eval(ASK, (el) => {
        const { backgroundColor, color, boxShadow } = getComputedStyle(el)
        return backgroundColor === 'rgb(255, 255, 255)' && color === 'rgb(11, 11, 12)' && boxShadow !== 'none'
      })
    const black = () => page.$eval(ASK, (el) => getComputedStyle(el).backgroundColor === 'rgb(11, 11, 12)')
    const isOutlined = (when: string) => expect.poll(outlined, { message: when }).toBe(true)
    const isBlack = (when: string) => expect.poll(black, { message: when }).toBe(true)
    const places = async () => (await bar()).buttons.map(({ name, left, width }) => [name, left, width])

    await isOutlined('a plan waits')
    const still = await places()
    /* wherever the plan cannot be seen */
    await head.set({ rightTab: 'settings' })
    await isBlack('on Design')
    expect(await places()).toEqual(still)
    await head.set({ rightTab: 'agent' })
    await isOutlined('back on Agent')
    await page.click('[data-head-comments]')
    await isBlack('behind the comments')
    await page.click('[data-column-close]')
    await isOutlined('the comments closed')
    await page.click('[data-right-toggle]')
    await isBlack('the column folded')
    await page.click('[data-right-toggle]')
    await isOutlined('the column open')
    await press('.', 'Meta')
    await press('.', 'Meta')
    await isOutlined('hidden, and back')
    await head.canvas({ role: 'edit' })

    /* two plans: outlined until the last one has its answer */
    await head.set(chat(plan('a', 'canceled'), plan('b')))
    await isOutlined('one of the two is answered')
    await head.set(chat(plan('a', 'canceled'), plan('b', 'canceled')))
    await isBlack('both are answered')

    /* Send does not count, nor does a run that only works */
    await head.set({ runs: [aRun('running')], chat: [asked('q1', 'Draw a landing page', 1)] })
    await page.type('[data-ask-field]', 'Hello')
    await nextFrames(page)
    await isBlack('with words to send')
  })

  /* ---- the two bars ---- */

  it('is the one of a phone at 900px, and this one again at 901', async () => {
    await installEar(page)
    await open('edit', { width: 901 })
    await press('p')
    await isWhole('Vector path')
    await resize(900)
    const names = async () => (await bar()).buttons.map(({ name }) => name)
    const PHONE = ['Talk', 'Ask', ...DRAWS.filter((name) => name !== 'Vector path'), 'More']
    expect(await names()).toEqual(PHONE)
    /* Vector path is in "…" there, which is lit for it */
    expect(await lit()).toEqual([])
    expect(await page.$eval('[data-editor-more]', (el) => el.getAttribute('data-lit'))).toBe('')
    await page.click('[data-editor-more]')
    await page.waitForSelector(MENU)
    /* the label alone: a row that is off has its reason under it */
    const rows = await page.$$eval(`${MENU} [role^="menuitem"]`, (els) =>
      els.map((el) => el.querySelector('.flex-1')!.firstChild!.textContent),
    )
    expect(rows).toEqual([
      ...['Undo', 'Redo', 'Vector path', 'Zoom (hold Z)', 'Prototype mode'],
      ...['Layers', 'Present', 'Import…', 'Export…', 'Find…', 'Show version history', 'Canvas info'],
      ...['Connect AI', 'Runs', 'Agent activity', 'Memory', 'Usage', 'Comments'],
    ])
    const signs = await page.$$eval(`${MENU} [role="menuitemcheckbox"]`, (els) =>
      els.map((el) => [el.querySelector('.flex-1')!.textContent, el.querySelector('svg path')?.getAttribute('d')]),
    )
    expect(signs).toContainEqual(['Vector path', TWO_POINTS])
    expect(signs).toContainEqual(['Prototype mode', TWO_FRAMES])
    await resize(901)
    expect(await lit()).toEqual(['Vector path'])
    await isWhole('Vector path')
    expect(await page.$('[data-editor-more], [data-editor-menu]')).toBeNull()

    /* Talk, begun on a phone, goes on in the field of Agent, which shows that it listens */
    await openAgentTab(page)
    await resize(900)
    await page.click('[data-talk]')
    await expect.poll(() => listens(page)).toBe(true)
    await resize(901)
    await page.waitForSelector('[data-right-column] [data-ask-mic][aria-pressed="true"]')
    expect(await listens(page)).toBe(true)
    /* and not where nothing shows it */
    await openSettings(page)
    await expect.poll(() => listens(page)).toBe(false)
    await resize(900)
    await page.click('[data-talk]')
    await expect.poll(() => listens(page)).toBe(true)
    await resize(901)
    await expect.poll(() => listens(page)).toBe(false)
    expect((await names()).at(-1)).toBe('Ask/')
  })
})
