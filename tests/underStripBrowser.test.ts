import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { entered, fixtureUrl, nextFrames, pagePerTest } from './browser'
import { EditorRig, type EditorPerson } from './editorRig'
import { RunBoard } from './runRig'

/* What floats over a page stays whole under the strip that lies across the top of the
   window: the tabs of the desktop app, or the banner of a borrowed session (DIA-95). Then
   the menus of the models and of "+", which go with the line beside a thing as the camera moves. */

interface Box {
  left: number
  top: number
  right: number
  bottom: number
}
const boxOf = (page: Page, selector: string): Promise<Box> =>
  page.$eval(selector, (el) => {
    const { left, top, right, bottom } = el.getBoundingClientRect()
    return { left, top, right, bottom }
  })

describe.skipIf(!findBrowserPath())('each shared piece that floats', { timeout: 30_000 }, () => {
  const pages = pagePerTest()

  it.each([0, 40, 56])('is whole under a strip of %ipx, with the air it has from the window', async (strip) => {
    const page = await pages.open()
    page.setDefaultTimeout(8_000)
    await page.setViewport({ width: 1100, height: 480 })
    await page.goto(fixtureUrl(`underStrip.html${strip ? `?strip=${strip}` : ''}`))
    await page.waitForSelector('#popover')

    /** the air over each, and what goes past the foot of the window */
    const seen: Record<string, [over: number, past: number]> = {}
    async function read(name: string, slot: string) {
      const selector = `[data-slot="${slot}"]`
      await entered(page, selector)
      const box = await boxOf(page, selector)
      seen[name] = [Math.round(box.top) - strip, Math.max(0, Math.round(box.bottom) - 472)]
      return selector
    }
    /** its last row can be reached */
    async function scrolls(selector: string) {
      const last = await page.$eval(selector, (el) => {
        el.scrollTop = el.scrollHeight
        return el.lastElementChild!.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom
      })
      expect(last, selector).toBeLessThanOrEqual(0)
    }
    const away = async (selector: string) => {
      await page.keyboard.press('Escape')
      await page.waitForSelector(selector, { hidden: true })
    }

    /* no room over its button: it goes under it */
    await page.focus('#tip')
    await read('tip', 'tooltip')

    await page.click('#popover')
    const popover = await read('popover', 'popover-content')
    await scrolls(popover)
    await away(popover)

    await page.click('#dropdown')
    const dropdown = await read('dropdown', 'dropdown-menu-content')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowRight')
    await scrolls(await read('submenu', 'dropdown-menu-sub-content'))
    await page.keyboard.press('ArrowLeft')
    await scrolls(dropdown)
    await away(dropdown)

    await page.click('#select')
    await away(await read('select', 'select-content'))

    await page.click('#context', { button: 'right' })
    const context = await read('context', 'context-menu-content')
    /* with no strip it has no height of its own, as before: what is too tall goes on */
    if (strip) await scrolls(context)
    else {
      const has = await page.$eval(context, (el) => [getComputedStyle(el).maxHeight, getComputedStyle(el).overflowY])
      expect(has).toEqual(['none', 'visible'])
    }
    await away(context)
    expect(seen).toEqual({
      ...{ tip: [4 + 24 + 7, 0], popover: [12, 0], dropdown: [12, 0], submenu: [12, 0], select: [12, 0] },
      context: [8, strip ? 0 : expect.any(Number)],
    })
  })
})

const LINE = '[data-ask-beside]'
const MENU = '[data-model-menu]'
const MODELS = '[data-model-list]'
const CHIP = `${LINE} [data-model-chip]`
/** the other menu of the line, at its left end */
const PLUS_MENU = '[data-ask-plus-menu]'
const PLUS = `${LINE} [data-ask-plus]`
const STRIP = 40
const GAP = 8
const AIR = 12
/** on the canvas in every window here, beside where the menus open */
const FREE = [340, 500] as const
const FREE_LOW = [340, 200] as const

/* connections and favourites enough for a menu taller than half a window */
const provider = (id: string, name: string, count: number) => ({
  ...{ provider: id, name, model: `${id}-1` },
  models: Array.from({ length: count }, (_, at) => ({ id: `${id}-${at + 1}`, name: `${name} ${at + 1}`, blurb: '' })),
})
const RUNNERS = {
  default: 'anthropic-key',
  favorites: [1, 2, 3, 4].map((at) => ({
    ...{ provider: 'anthropic-key', model: `anthropic-key-${at}`, name: `Claude API ${at}` },
    ...{ connection: 'Claude API', available: true },
  })),
  runners: [provider('anthropic-key', 'Claude API', 11), provider('openai-key', 'OpenAI', 10)],
}

/** What a page showed at each paint while something moved. */
interface Seen {
  /** between the line and its menu, on the side the menu is on */
  gap: number
  side: string
  /** from the row of the connection to the top of its models, and from the menu to them */
  row: number
  beside: number
  /** from the end of the menu to that of its button: the right one, and the left one for "+" */
  across: number
  line: number
}
type Recorder = { seen: Seen[]; on: boolean }

describe.skipIf(!findBrowserPath())('the app with its strip', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let person: EditorPerson
  let page: Page

  beforeAll(async () => {
    rig = await EditorRig.start()
    person = await rig.signUp('strip@test.dev', 'Sam')
  }, 120_000)
  beforeEach(async () => {
    const board = await RunBoard.open(person.client, 'Strip')
    const at = { name: 'Chip', x: 0, y: 0, width: 300, height: 60, html: '<body>Chip</body>' }
    await person.client.post(`/api/canvases/${board.canvasId}/frames`, at)
    page = await person.open(board.canvasId, { width: 1440, height: 900 })
    page.setDefaultTimeout(8_000)
  })
  afterEach(() => rig?.closePages())
  afterAll(() => rig?.stop())

  /** Loads the canvas again with what this browser is told first. */
  async function reload(told: { shell?: boolean; borrowed?: boolean }) {
    await page.evaluateOnNewDocument(
      ({ shell, borrowed }, runners) => {
        /* open, as the first time: a test here folds it, and this browser keeps that */
        localStorage.removeItem('doop:right-column')
        if (shell) Object.assign(window, { __DOOP_DESKTOP__: '0.2.0', __DOOP_DESKTOP_PLATFORM__: 'macos' })
        const send = window.fetch
        window.fetch = async (input, init) => {
          const { pathname } = new URL(input instanceof Request ? input.url : String(input), location.href)
          if (pathname === '/api/agent-runners') return Response.json(runners)
          const answer = await send(input, init)
          if (!borrowed || pathname !== '/api/me') return answer
          return Response.json({ ...(await answer.json()), impersonating: { byName: 'Ann' } })
        }
      },
      told,
      RUNNERS,
    )
    await page.reload()
    await page.waitForSelector('[data-frame-surface]', { timeout: 30_000 })
    await nextFrames(page)
  }
  const thing = () => boxOf(page, '[data-frame-surface]')
  /** Two fingers on the canvas; the line lets them through, a menu does not. */
  async function pan(deltaX: number, deltaY: number) {
    await page.mouse.wheel({ deltaX, deltaY })
    await nextFrames(page)
  }
  /** Brings the top left of the frame there, whatever the camera was. */
  async function bring(left: number, top: number) {
    const now = await thing()
    await pan(Math.round(now.left - left), Math.round(now.top - top))
  }
  /** Picks the frame and opens the line, then its menu. */
  async function openLine() {
    await page.click('[data-frame-title]')
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.keyboard.press('/')
    await page.waitForSelector(`${LINE}[data-side]:not(.opacity-0)`)
    await entered(page, `${LINE} > div`)
  }
  async function openMenu() {
    await page.click(CHIP)
    await entered(page, MENU)
    await page.waitForSelector(`${MENU} [data-provider="openai-key"]`)
    await nextFrames(page)
  }
  async function openPlus() {
    await page.click(PLUS)
    await entered(page, PLUS_MENU)
    await nextFrames(page)
  }
  async function openModels() {
    await page.click(`${MENU} [data-provider="openai-key"] [data-cell="main"]`)
    await entered(page, MODELS)
    await nextFrames(page)
  }
  async function closeMenu() {
    await page.keyboard.press('Escape')
    await page.waitForSelector(MODELS, { hidden: true })
    await page.keyboard.press('Escape')
    await page.waitForSelector(MENU, { hidden: true })
  }
  async function closeAll() {
    await page.keyboard.press('Escape')
    await page.waitForSelector(MENU, { hidden: true })
    await page.keyboard.press('Escape')
    await page.waitForSelector(LINE, { hidden: true })
  }
  /** Reads a menu after each paint while `move` goes on. */
  async function whileMoving(move: () => Promise<void>, menu = MENU): Promise<Seen[]> {
    await page.evaluate(
      (LINE, MENU, MODELS, button, end) => {
        const recorder: Recorder = { seen: [], on: true }
        Object.assign(window, { recorder })
        const box = (selector: string) => document.querySelector(selector)?.getBoundingClientRect()
        const painted = new MessageChannel()
        painted.port1.onmessage = () => {
          const [line, menu, models] = [box(LINE), box(MENU), box(MODELS)]
          const row = box(`${MENU} [data-provider="openai-key"]`)
          if (line && menu)
            recorder.seen.push({
              gap: menu.top > line.top ? menu.top - line.bottom : line.top - menu.bottom,
              side: menu.top > line.top ? 'bottom' : 'top',
              row: models && row ? models.top - row.top : 0,
              beside: models ? (models.left > menu.left ? models.left - menu.right : menu.left - models.right) : 0,
              across: box(button)![end] - menu[end],
              line: line.top,
            })
          if (recorder.on) requestAnimationFrame(() => painted.port2.postMessage(null))
        }
        painted.port2.postMessage(null)
      },
      LINE,
      menu,
      MODELS,
      menu === MENU ? CHIP : PLUS,
      menu === MENU ? ('right' as const) : ('left' as const),
    )
    await move()
    await nextFrames(page)
    return page.evaluate(() => {
      const { recorder } = window as unknown as { recorder: Recorder }
      recorder.on = false
      return recorder.seen
    })
  }
  const furthest = (seen: Seen[], of: 'gap' | 'row' | 'beside' | 'across', from = seen[0]![of]) =>
    Math.max(...seen.map((one) => Math.abs(one[of] - from)))

  /** Whole in the room. Radix rounds a place to the px, so half of one is not a fault. */
  async function whole(selector: string, height: number) {
    const box = await boxOf(page, selector)
    expect(box.top, selector).toBeGreaterThanOrEqual(STRIP + AIR - 0.5)
    expect(box.bottom, selector).toBeLessThanOrEqual(height - AIR + 0.5)
    expect(box.left, selector).toBeGreaterThanOrEqual(AIR)
    return box
  }

  it('has the menu of the models, its list and the menu of "+" whole, wherever the line is', async () => {
    await reload({ shell: true })
    for (const [width, height] of [
      [1440, 900],
      [1100, 700],
      [901, 640],
    ] as const) {
      await page.setViewport({ width, height })
      await nextFrames(page)
      await page.mouse.move(...FREE)
      await bring(420, 300)
      await openLine()
      for (const top of [110, height / 2 - 100, height - 250]) {
        await page.mouse.move(...FREE)
        await bring(310, Math.round(top))
        await openMenu()
        const where = `${width} × ${height}, the frame at ${Math.round(top)}`
        const line = await boxOf(page, LINE)
        const menu = await whole(MENU, height)
        const gap = menu.top > line.top ? menu.top - line.bottom : line.top - menu.bottom
        expect(Math.abs(gap - GAP), where).toBeLessThanOrEqual(1)
        /* its foot too, by the wheel */
        await page.mouse.move((menu.left + menu.right) / 2, (menu.top + menu.bottom) / 2)
        await page.mouse.wheel({ deltaY: 2_000 })
        await page.mouse.wheel({ deltaY: 2_000 })
        await expect
          .poll(() => page.$eval(MENU, (el) => el.scrollHeight - el.clientHeight - Math.ceil(el.scrollTop)), {
            message: where,
          })
          .toBeLessThanOrEqual(1)
        await openModels()
        await whole(MODELS, height)
        await closeMenu()

        await openPlus()
        const plus = await whole(PLUS_MENU, height)
        const off = plus.top > line.top ? plus.top - line.bottom : line.top - plus.bottom
        expect(Math.abs(off - GAP), `"+", ${where}`).toBeLessThanOrEqual(1)
        await page.keyboard.press('Escape')
        await page.waitForSelector(PLUS_MENU, { hidden: true })
      }
      await page.keyboard.press('Escape')
      await page.waitForSelector(LINE, { hidden: true })
    }
  })

  it.each([
    ['the models, with its list beside it', MENU],
    ['"+"', PLUS_MENU],
  ])('has the menu of %s 8px from the line at each paint', async (_, menu) => {
    const list = menu === MENU
    await reload({ shell: true })
    await page.mouse.move(...FREE)
    await bring(420, 300)
    await openLine()
    if (list) {
      await openMenu()
      await openModels()
    } else await openPlus()
    await page.mouse.move(...FREE)

    /* nothing moves: nothing is measured */
    const measured = await page.evaluate(async (own) => {
      const { getBoundingClientRect } = Element.prototype
      let count = 0
      Element.prototype.getBoundingClientRect = function (this: Element) {
        if (this.closest(own)) count++
        return getBoundingClientRect.call(this)
      }
      await new Promise((resolve) => setTimeout(resolve, 500))
      Element.prototype.getBoundingClientRect = getBoundingClientRect
      return count
    }, [LINE, menu, MODELS].join())
    expect(measured).toBe(0)

    const steps = (count: number, move: () => Promise<unknown>) => async () => {
      for (let step = 0; step < count; step++) await move()
    }
    const holds = (seen: Seen[], moved: number) => {
      expect(Math.max(...seen.map(({ line }) => line)) - Math.min(...seen.map(({ line }) => line))).toBeGreaterThan(
        moved,
      )
      expect(furthest(seen, 'gap', GAP)).toBeLessThanOrEqual(1)
      expect(furthest(seen, 'row')).toBeLessThanOrEqual(1)
      expect(furthest(seen, 'beside')).toBeLessThanOrEqual(1)
      expect(furthest(seen, 'across', 0)).toBeLessThanOrEqual(1)
    }
    const panned = await whileMoving(
      steps(20, () => page.mouse.wheel({ deltaX: 5, deltaY: 9 }).then(() => nextFrames(page))),
      menu,
    )
    expect(panned.length).toBeGreaterThanOrEqual(20)
    holds(panned, 100)

    await page.keyboard.down('Control')
    const zoomed = await whileMoving(
      steps(10, () => pan(0, -4)),
      menu,
    )
    await page.keyboard.up('Control')
    holds(zoomed, 10)

    /* the size of the window, a little at a time, with the line above the bar */
    await pan(0, 3_000)
    expect(await page.$eval(LINE, (el) => el.getAttribute('data-side'))).toBe('bar')
    const gone = await whileMoving(
      steps(1, () => nextFrames(page)),
      menu,
    )
    expect(furthest(gone, 'gap', GAP)).toBeLessThanOrEqual(1)
    let height = 900
    const sized = await whileMoving(
      steps(8, async () => {
        await page.setViewport({ width: 1440, height: (height -= 20) })
        await nextFrames(page)
      }),
      menu,
    )
    expect(furthest(sized, 'gap', GAP)).toBeLessThanOrEqual(1)
    await whole(menu, height)
    if (list) await whole(MODELS, height)

    /* the edge of a column: they follow while it is dragged. It is a press outside, so the
       line closes once the pointer is up, and leaves nothing behind */
    const edge = await boxOf(page, '[data-layers-panel] [role="separator"]')
    await page.mouse.move((edge.left + edge.right) / 2, 300)
    await page.mouse.down()
    const dragged = await whileMoving(async () => {
      /* there and back: this browser keeps the width */
      for (const by of [15, 30, 45, 60, 75, 90, 75, 60, 45, 30, 15, 0]) {
        await page.mouse.move((edge.left + edge.right) / 2 + by, 300)
        await nextFrames(page)
      }
    }, menu)
    expect(dragged.length).toBeGreaterThanOrEqual(12)
    expect(furthest(dragged, 'gap', GAP)).toBeLessThanOrEqual(1)
    expect(furthest(dragged, 'row')).toBeLessThanOrEqual(1)
    expect(furthest(dragged, 'across', 0)).toBeLessThanOrEqual(1)
    await page.mouse.up()
    await page.waitForSelector(LINE, { hidden: true })
    expect(await page.$$(`${menu}, ${MODELS}, [data-radix-popper-content-wrapper]`)).toHaveLength(0)
  })

  it('has one menu of the line open at a time, and a press on another button does what it says', async () => {
    await reload({ shell: true })
    await page.mouse.move(...FREE)
    await bring(420, 300)
    await openLine()
    const open = () =>
      page.evaluate(
        (all) => all.filter((one) => document.querySelector(one)),
        [MENU, PLUS_MENU, `${LINE} [data-ask-menu]`],
      )
    const SKILLS = `${LINE} [data-ask-beside-skills]`
    const LIST = `${LINE} [data-ask-menu]`
    /* each button after each other one, and what is open some paints later */
    for (const [button, wanted] of [
      [PLUS, PLUS_MENU],
      [CHIP, MENU],
      [PLUS, PLUS_MENU],
      [SKILLS, LIST],
      [CHIP, MENU],
      [SKILLS, LIST],
      [PLUS, PLUS_MENU],
    ] as const) {
      await page.click(button)
      await page.waitForSelector(wanted)
      await entered(page, wanted)
      await nextFrames(page)
      expect(await open(), button).toEqual([wanted])
    }
    /* the same button closes it, and the line is still there */
    await page.click(PLUS)
    await page.waitForSelector(PLUS_MENU, { hidden: true })
    await nextFrames(page)
    expect(await open()).toEqual([])
    expect(await page.$(LINE)).not.toBeNull()
    /* Esc closes the menu, then the line, also with the tip of "+" over it, and the pick stays */
    await openPlus()
    await page.keyboard.press('Escape')
    await page.waitForSelector(PLUS_MENU, { hidden: true })
    await page.waitForSelector('[role="tooltip"]')
    expect(await page.$(LINE)).not.toBeNull()
    await page.keyboard.press('Escape')
    await page.waitForSelector(LINE, { hidden: true })
    expect(await page.$$('[data-layers-panel] [role="treeitem"][aria-selected="true"]')).toHaveLength(1)
  })

  it('changes side once when it trembles at the limit', async () => {
    await reload({ shell: true })
    await page.mouse.move(...FREE)
    await bring(420, 260)
    await openLine()
    await openMenu()
    await page.mouse.move(...FREE)
    const side = () => page.$eval(MENU, (el) => el.getAttribute('data-side'))
    expect(await side()).toBe('bottom')
    for (let step = 0; step < 60 && (await side()) === 'bottom'; step++) await pan(0, -6)
    expect(await side()).toBe('top')
    const seen = await whileMoving(async () => {
      for (let step = 0; step < 12; step++) await pan(0, step % 2 ? 7 : -7)
    })
    expect(new Set(seen.map((one) => one.side))).toEqual(new Set(['top']))
    expect(furthest(seen, 'gap', GAP)).toBeLessThanOrEqual(1)
    /* with room again, it is away from the thing again */
    await pan(0, 72)
    expect(await side()).toBe('bottom')

    /* the same for the list beside it, with the right column folded: it goes to the left of
       the menu once there is no room at its right */
    await closeAll()
    await page.click('[data-people-head] button')
    await page.waitForSelector('[data-right-column]', { hidden: true })
    await page.mouse.move(...FREE)
    await bring(680, 260)
    await openLine()
    await openMenu()
    await openModels()
    await page.mouse.move(...FREE)
    const listSide = () => page.$eval(MODELS, (el) => el.getAttribute('data-side'))
    expect(await listSide()).toBe('right')
    for (let step = 0; step < 40 && (await listSide()) === 'right'; step++) await pan(-4, 0)
    expect(await listSide()).toBe('left')
    const sides: (string | null)[] = []
    for (let step = 0; step < 12; step++) {
      await pan(step % 2 ? -9 : 9, 0)
      sides.push(await listSide())
    }
    expect(new Set(sides)).toEqual(new Set(['left']))
    await whole(MODELS, 900)
  })

  /** The window at this size. A page that hangs says so in seconds, and is taken down: it
   *  would hold its processor, and the closing of the page. */
  async function resize(width: number, height: number) {
    const session = await page.createCDPSession()
    let late: NodeJS.Timeout | undefined
    const answered = page
      .setViewport({ width, height })
      .then(() => nextFrames(page))
      .then(() => true)
      .catch(() => false)
    const hung = new Promise<boolean>((done) => (late = setTimeout(done, 5_000, false)))
    const isAlive = await Promise.race([answered, hung])
    clearTimeout(late)
    if (!isAlive) void session.send('Page.crash').catch(() => {})
    else await session.detach()
    expect(isAlive, `the page answers at ${width} × ${height}`).toBe(true)
  }
  async function openAll(top = 260) {
    await reload({ shell: true })
    await page.mouse.move(...FREE)
    await bring(420, top)
    await openLine()
    await openMenu()
    await openModels()
    await page.mouse.move(...FREE)
  }

  /* at once, the menu has to change side and its list is past the edge of the window */
  it.each([1000, 1100, 1140])('goes in one step from 1440 × 900 to %i × 700 and back', async (width) => {
    await openAll(300)
    expect(await page.$eval(MENU, (el) => el.getAttribute('data-side'))).toBe('bottom')
    await page.$eval(MODELS, (list) => {
      const flips = { count: 0 }
      Object.assign(window, { flips })
      new MutationObserver((all) => (flips.count += all.length)).observe(list, { attributeFilter: ['data-side'] })
    })
    for (const [wide, high] of [
      [width, 700],
      [1440, 900],
    ] as const) {
      await resize(wide, high)
      await whole(MENU, high)
      expect(await page.$eval(MENU, (el) => el.getAttribute('data-side'))).toBe(high === 700 ? 'top' : 'bottom')
      const list = await whole(MODELS, high)
      expect(list.right).toBeLessThanOrEqual(wide - AIR)
    }
    const flips = await page.evaluate(() => (window as unknown as { flips: { count: number } }).flips.count)
    expect(flips).toBeLessThanOrEqual(2)
  })

  it('has the list of models whole as the window gets low, and high again', async () => {
    await openAll()
    for (const height of [700, 600, 520, 500, 480, 500, 520, 600, 700, 900]) {
      await resize(1440, height)
      await whole(MENU, height)
      await whole(MODELS, height)
      /* its foot too */
      const under = await page.$eval(MODELS, (list) => {
        for (const el of [list, ...list.querySelectorAll('[data-menu-scroll]')]) el.scrollTop = el.scrollHeight
        const rows = [...list.querySelectorAll('[data-row]')]
        const foot = [rows.at(-1)!, list.querySelector('p:last-child')!].map((el) => el.getBoundingClientRect().bottom)
        return Math.max(...foot) - list.getBoundingClientRect().bottom
      })
      expect(under, `the foot at ${height}`).toBeLessThanOrEqual(0)
    }
  })

  it('has the menu of a right click whole under the strip, and under the banner', async () => {
    for (const [told, strip] of [
      [{ shell: true }, 40],
      [{ borrowed: true }, 40],
    ] as const) {
      await reload(told)
      await page.setViewport({ width: 1100, height: 300 })
      await nextFrames(page)
      await page.mouse.move(...FREE_LOW)
      await bring(420, 140)
      await page.click('[data-frame-title]', { button: 'right' })
      await entered(page, '[data-slot="context-menu-content"]')
      const menu = await boxOf(page, '[data-slot="context-menu-content"]')
      expect(menu.top).toBeGreaterThanOrEqual(strip + 8)
      expect(menu.bottom).toBeLessThanOrEqual(300 - 8)
      await page.keyboard.press('Escape')
    }
  })
})
