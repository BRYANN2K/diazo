import { beforeEach, describe, expect, it } from 'vitest'
import type { KeyInput, Page } from 'puppeteer-core'
import type { ElementComment } from '../shared/types'
import type { AskView } from '../src/lib/store'
import type { ViewCommand } from '../src/lib/viewMenu'
import { findBrowserPath } from '../server/screenshot'
import { aPlan, aRun, asked, told } from './askRows'
import { entered, fixtureUrl, nextFrames, pagePerTest } from './browser'
import { canvasFrame, prepareCanvasPage, showCanvasPage } from './canvasPageFixture'

/* Ask in the left column of the editor (docs/design/interface.md, "The editor"):
   its tab, each way to it, what the keys do there, and what it keeps when it is
   not in view. Who has it, over the real server: tests/askTabRolesBrowser.test.ts. */

const COLUMN = '[data-layers-panel]'
const FIELD = `${COLUMN} [data-ask-field] textarea`
const THREAD = `${COLUMN} [data-ask-thread]`
const MENU = '[role="menu"]'
const FLOATING = { 'doop:panel-layout': 'floating' }

const FRAMES = ['One', 'Two', 'Three'].map((name, i) => ({
  ...canvasFrame({ id: name.toLowerCase(), name, x: i * 500, y: 0, width: 400, height: 300 }),
  html: '<body><main data-doop-id="m"><h1 data-doop-id="h">Title</h1></main></body>',
}))
const NO_USAGE = { canvasId: 'c', runs: [], total: {}, members: [], agents: [] }
const TITLE = 'body:nth-of-type(1) > main:nth-of-type(1) > h1:nth-of-type(1)'
const comment = (id: string, text: string, extra: Partial<ElementComment> = {}) =>
  ({ id, canvasId: 'c', frameId: 'one', snippet: '', from: 'Ann', text, at: 1, ...extra }) as ElementComment

/** A conversation that goes past the foot of the window. */
const talk = (at: number) =>
  Array.from({ length: 30 }, (_, i) => [
    asked(i ? `q${i + 1}` : 'q1', `Question ${i + 1}`, at + i * 10, {
      answeredAt: at + i * 10 + 5,
      ...(i ? { threadId: 'q1' } : {}),
    }),
    told(
      `a${i + 1}`,
      `Answer ${i + 1}, on two or three lines of the column, so that the thread is long.`,
      at + i * 10 + 4,
    ),
  ]).flat()

const tab = (name: string) => `::-p-xpath(//*[@data-layers-panel]//*[@role="tab"][.="${name}"])`
const row = (name: string) => `::-p-xpath(//*[starts-with(@role,"menuitem")][.//*[starts-with(.,"${name}")]])`

/** The tabs of the column with the open one marked, or nothing while it is not on the screen. */
const tabs = (page: Page) =>
  page.$$eval(`${COLUMN} [role="tablist"][aria-label="Left column"] [role="tab"]`, (all) =>
    all
      .filter((one) => one.checkVisibility())
      .map((one) => `${one.textContent}${one.getAttribute('aria-selected') === 'true' ? ' (open)' : ''}`),
  )
const ASK_OPEN = ['Ask (open)', 'Layers', 'Assets']

async function press(page: Page, key: KeyInput, ...held: KeyInput[]) {
  for (const one of held) await page.keyboard.down(one)
  await page.keyboard.press(key)
  for (const one of held) await page.keyboard.up(one)
  await nextFrames(page)
}

const seen = (page: Page, selector: string) =>
  page.$$eval(selector, (all) => all.some((el) => el.checkVisibility({ visibilityProperty: true })))
const onField = (page: Page) => page.$eval(FIELD, (el) => el === document.activeElement)
const onCanvas = (page: Page) => page.evaluate(() => document.activeElement === document.body)

describe.skipIf(!findBrowserPath())('Ask in the left column', { timeout: 40_000 }, () => {
  const pages = pagePerTest()
  let page: Page

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(10_000)
  })

  async function open({ width = 1440, height = 900, storage = {} as Record<string, string> } = {}) {
    await page.setViewport({ width, height })
    await prepareCanvasPage(page)
    await page.evaluateOnNewDocument((report) => {
      const send = window.fetch
      window.fetch = (input, init) =>
        String(input).endsWith('/canvases/c/usage') ? Promise.resolve(Response.json(report)) : send(input, init)
    }, NO_USAGE)
    await page.goto(fixtureUrl('canvasPage.html'))
    await page.evaluate((storage) => {
      localStorage.clear()
      for (const [key, value] of Object.entries(storage)) localStorage.setItem(key, value)
    }, storage)
    await show()
  }
  /** The canvas page again, on what this browser has saved. */
  async function show() {
    await showCanvasPage(page, FRAMES, '', 'stored')
    await set({ connected: true })
  }
  /** Asks and answers past the foot of the window, on the screen. */
  async function read(lines = talk(Date.now() - 1000)) {
    await set({ chat: lines })
    /* a canvas that was open before its first line is on a new thread */
    await page.locator('[data-ask-recent]').click()
    await page.waitForSelector(THREAD)
    return lines
  }
  async function set(state: Record<string, unknown>) {
    await page.evaluate((state) => window.canvasPageHarness.set(state as never), state)
    await nextFrames(page)
  }
  const pick = (id: string) => set({ selectedId: id, selectedIds: [id], selectedElement: null })
  const pickTitle = (id: string) =>
    set({ selectedId: id, selectedIds: [id], selectedElement: { frameId: id, selector: TITLE } })
  const viewMenu = async (command: ViewCommand) => {
    await page.evaluate((command) => window.canvasPageHarness.viewCommand(command), command)
    await nextFrames(page)
  }
  /** What the arrows and ⌫ of the canvas would change. */
  const drawn = () => page.evaluate(() => window.canvasPageHarness.frames().map(({ id, html }) => `${id} ${html}`))
  /** The frames with the four squares of what is picked. */
  const picked = () => page.$$eval('[data-ask-field] [data-ask-chip]', (chips) => chips.map((chip) => chip.textContent))
  const settingsOf = (name: string) =>
    page.evaluate((name) => {
      const panel = [...document.querySelectorAll('[data-slot="panel"]:not([data-layers-panel])')].find((el) =>
        el.checkVisibility(),
      )
      return !!panel && [...panel.querySelectorAll('input')].some((input) => input.value === name)
    }, name)
  const choose = async (name: string) => {
    await page.locator(tab(name)).click()
    await page.waitForSelector(tab(name).replace('][.=', '][@aria-selected="true"][.='))
    await nextFrames(page)
  }
  const view = (name: AskView) => `${COLUMN} [data-ask-view="${name}"]`
  async function fromMore(name: string) {
    await page.locator('[data-editor-more]').click()
    await page.locator(row(name)).click()
    await page.waitForSelector(MENU, { hidden: true })
    await nextFrames(page)
  }
  async function fromPalette(words: string) {
    await press(page, 'k', 'Meta')
    await page.waitForSelector('[cmdk-input]')
    await page.keyboard.type(words)
    await press(page, 'Enter')
    await page.waitForSelector('[cmdk-input]', { hidden: true })
    await nextFrames(page)
  }
  async function fromMainMenu() {
    await page.locator('[data-canvas-title] [aria-haspopup="menu"]').click()
    await page.locator(row('View')).hover()
    await page.focus(row('View'))
    await page.keyboard.press('ArrowRight')
    const item = `::-p-xpath(//*[@role="menuitemcheckbox"][starts-with(normalize-space(.),"Ask") and not(contains(.,"layers"))])`
    return (await page.waitForSelector(item))!
  }

  describe('its tab', () => {
    it('is open the first time, then the tab used last is', async () => {
      await open()
      expect(await tabs(page)).toEqual(ASK_OPEN)
      expect(await seen(page, FIELD)).toBe(true)
      await choose('Assets')
      await show()
      expect((await tabs(page)).slice(0, 3)).toEqual(['Ask', 'Layers', 'Assets (open)'])
      await choose('Layers')
      await show()
      expect(await tabs(page)).toEqual(['Ask', 'Layers (open)', 'Assets'])
      await choose('Ask')
      await show()
      expect(await tabs(page)).toEqual(ASK_OPEN)
    })

    it('is open for a browser that chose a tab before there was one', async () => {
      await open({ storage: { 'doop:left-tab': 'assets', 'doop:assets-part': 'tokens' } })
      expect(await tabs(page)).toEqual(ASK_OPEN)
      /* the part of Assets is still the one of before */
      await choose('Assets')
      expect(await seen(page, tab('Tokens').replace('][.=', '][@aria-selected="true"][.='))).toBe(true)
    })

    it('leaves the keyboard to the canvas when one arrives', async () => {
      await open()
      expect(await onCanvas(page)).toBe(true)
      await pickTitle('two')
      const before = await drawn()
      await press(page, 'ArrowRight')
      await expect.poll(async () => (await drawn())[1], { timeout: 5000 }).not.toBe(before[1])
      await press(page, 'r')
      expect(await page.$eval('button[aria-label="Rectangle"]', (el) => el.getAttribute('aria-pressed'))).toBe('true')
      await press(page, 'v')
      await pick('two')
      const deleted = page.waitForRequest((request) => request.method() === 'DELETE')
      await press(page, 'Backspace')
      expect(new URL((await deleted).url()).pathname).toBe('/api/frames/two')
    })

    it('puts nothing over the canvas, not even a shade', async () => {
      await open()
      await read()
      /** The colour of an empty spot of the ground. */
      const ground = async () => {
        await page.screenshot()
        await nextFrames(page)
        const shot = await page.screenshot({ encoding: 'base64', clip: { x: 900, y: 700, width: 4, height: 4 } })
        return page.evaluate(async (data) => {
          const image = new Image()
          image.src = `data:image/png;base64,${data}`
          await image.decode()
          const paint = Object.assign(document.createElement('canvas'), { width: 4, height: 4 }).getContext('2d')!
          paint.drawImage(image, 0, 0)
          return [...paint.getImageData(2, 2, 1, 1).data]
        }, shot)
      }
      const asking = await ground()
      const over = await page.evaluate(() =>
        [
          [720, 450],
          [720, 760],
          [400, 600],
        ].map(([x, y]) => !!document.elementFromPoint(x!, y!)?.closest('.stage')),
      )
      expect(over).toEqual([true, true, true])
      expect(await page.$('[role="dialog"]')).toBeNull()
      await choose('Layers')
      const without = await ground()
      expect(asking.every((part, i) => Math.abs(part - without[i]!) <= 3)).toBe(true)
    })

    it('has one line under the tabs: Runs with its mark, and New thread', async () => {
      await open()
      await read()
      await set({ runs: [aRun('done')] })
      const line = () =>
        page.$eval(`${COLUMN} [role="tablist"]`, (strip) => {
          const { bottom } = strip.getBoundingClientRect()
          const panel = strip.closest('[data-layers-panel]')!
          const thread = panel.querySelector('[data-ask-thread]')!.parentElement!.getBoundingClientRect()
          const buttons = [...panel.querySelectorAll('button')].filter((el) => {
            const box = el.getBoundingClientRect()
            return el.checkVisibility() && box.top >= bottom && box.bottom <= thread.top
          })
          return {
            buttons: buttons.map((el) => (el.textContent || el.getAttribute('aria-label')) ?? ''),
            levels: new Set(buttons.map((el) => Math.round(el.getBoundingClientRect().top))).size,
            headings: [...panel.querySelectorAll('h1, h2, h3')].filter((el) => el.checkVisibility()).length,
            marks: buttons.flatMap((el) => [...el.querySelectorAll('[role="img"]')].map((m) => m.ariaLabel)),
          }
        })
      expect(await line()).toEqual({ buttons: ['Runs', 'New thread'], levels: 1, headings: 0, marks: [] })
      await set({ runs: [aRun('needs_input')] })
      expect((await line()).marks).toEqual([expect.stringMatching(/\w/)])
      /* a new thread is an empty one, the keyboard in its field */
      await page.locator('[data-ask-new]').click()
      await page.waitForSelector(THREAD, { hidden: true })
      expect(await onField(page)).toBe(true)
    })
  })

  /* what is on the screen when a door is used */
  const FROM: Record<string, () => Promise<unknown>> = {
    'a closed column': () => set({ columnOpen: false }),
    Layers: () => set({ columnOpen: true }).then(() => choose('Layers')),
    Assets: () => set({ columnOpen: true }).then(() => choose('Assets')),
  }
  describe.each(Object.keys(FROM))('from %s', (from) => {
    const VIEWS: [string, AskView][] = [
      ['Runs', 'runs'],
      ['Agent activity', 'activity'],
      ['Memory', 'memory'],
      ['Usage', 'usage'],
      ['Comments', 'comments'],
    ]
    it.each(VIEWS)('is opened on its view by %s in "…", twice too, with a way back', async (name, view_) => {
      await open()
      await set({ comments: [comment('k', 'Warmer')] })
      await FROM[from]!()
      await fromMore(name)
      expect(await tabs(page)).toEqual(ASK_OPEN)
      expect(await seen(page, view(view_))).toBe(true)
      await fromMore(name)
      expect(await tabs(page)).toEqual(ASK_OPEN)
      expect(await seen(page, view(view_))).toBe(true)
      await page.locator(`${COLUMN} [data-ask-back]`).click()
      await page.waitForSelector(FIELD)
      expect(await seen(page, view(view_))).toBe(false)
    })

    it('is opened by Ask in the bar, "/", ⌘/ and the palette, the cursor in the field', async () => {
      await open()
      const DOORS: [string, () => Promise<unknown>][] = [
        ['Ask', () => page.locator('[data-ask]').click()],
        ['/', () => press(page, '/')],
        ['⌘/', () => press(page, '/', 'Meta')],
        ['the palette', () => fromPalette('Ask the agent')],
      ]
      for (const [door, go] of DOORS) {
        await page.evaluate(() => (document.activeElement as HTMLElement).blur())
        await set({ askView: 'usage' })
        await FROM[from]!()
        await go()
        await expect.poll(() => tabs(page), { message: door }).toEqual(ASK_OPEN)
        await expect.poll(() => seen(page, FIELD), { message: door }).toBe(true)
        await expect.poll(() => onField(page), { message: door }).toBe(true)
      }
      /* used again, the button closes nothing */
      await page.locator('[data-ask]').click()
      expect(await tabs(page)).toEqual(ASK_OPEN)
    })

    it('is opened by the words of Talk, and hears them behind another tab, not behind a closed column', async () => {
      await page.evaluateOnNewDocument(() => {
        class Ear {
          onresult: ((e: unknown) => void) | null = null
          onend: (() => void) | null = null
          onerror = null
          start() {
            Object.assign(window, { ear: this })
          }
          stop() {
            this.onend?.()
            Object.assign(window, { ear: null })
          }
          abort() {}
        }
        Object.assign(window, { SpeechRecognition: Ear, webkitSpeechRecognition: Ear })
      })
      await open()
      const hear = async (words: string) => {
        const heard = await page.evaluate((transcript) => {
          const { ear } = window as unknown as { ear: { onresult: (e: unknown) => void } | null }
          ear?.onresult({ resultIndex: 0, results: [Object.assign([{ transcript }], { isFinal: true })] })
          return !!ear
        }, words)
        await nextFrames(page)
        return heard
      }
      const draft = () => page.$eval(FIELD, (el) => (el as HTMLTextAreaElement).value)
      await FROM[from]!()
      await page.locator('[data-talk]').click()
      await hear('make it')
      expect(await tabs(page)).toEqual(ASK_OPEN)
      expect(await draft()).toBe('make it')
      await choose('Layers')
      expect(await hear('make it warmer')).toBe(true)
      expect(await tabs(page)).toEqual(['Ask', 'Layers (open)', 'Assets'])
      await choose('Ask')
      expect(await draft()).toBe('make it warmer')
      await set({ columnOpen: false })
      expect(await hear('and more')).toBe(false)
    })

    it('is opened by the suggestion of Memory', async () => {
      await open()
      await set({
        proposals: [
          {
            id: 'p',
            guideName: 'brand',
            rule: 'Use the yellow once',
            rationale: '',
            basedOn: [],
            at: 1,
            status: 'pending',
          },
        ],
      })
      await FROM[from]!()
      const chip =
        '::-p-xpath(//*[@data-chrome-layer]//button[contains(.,"Use the yellow once") or contains(.,"Memory") or contains(.,"rule")])'
      await page.locator(chip).click()
      await page.waitForSelector(view('memory'))
      expect(await tabs(page)).toEqual(ASK_OPEN)
      /* the tab says it now */
      expect(await page.$(chip)).toBeNull()
    })

    it('is ticked in the View menu while in view, which closes the column the second time', async () => {
      await open()
      await FROM[from]!()
      let item = await fromMainMenu()
      expect(await item.evaluate((el) => el.getAttribute('aria-checked'))).toBe('false')
      await item.click()
      await page.waitForSelector(MENU, { hidden: true })
      expect(await tabs(page)).toEqual(ASK_OPEN)
      item = await fromMainMenu()
      expect(await item.evaluate((el) => el.getAttribute('aria-checked'))).toBe('true')
      await item.click()
      await page.waitForSelector(MENU, { hidden: true })
      expect(await page.$(COLUMN)).toBeNull()

      /* the same item in the menu of the desktop app */
      await FROM[from]!()
      await viewMenu('agents')
      expect(await tabs(page)).toEqual(ASK_OPEN)
      await viewMenu('agents')
      expect(await page.$(COLUMN)).toBeNull()
    })
  })

  it('comes back with the interface that ⌘. hid', async () => {
    await open()
    const DOORS: [string, () => Promise<unknown>][] = [
      ['/', () => press(page, '/')],
      ['⌘/', () => press(page, '/', 'Meta')],
      ['the palette', () => fromPalette('Ask the agent')],
      ['View menu', () => viewMenu('agents')],
    ]
    for (const [door, go] of DOORS) {
      await page.evaluate(() => (document.activeElement as HTMLElement).blur())
      await press(page, '.', 'Meta')
      expect(await tabs(page), door).toEqual([])
      expect(await seen(page, '[data-editor-bar]'), door).toBe(false)
      await go()
      await expect.poll(() => tabs(page), { message: door }).toEqual(ASK_OPEN)
      expect(await seen(page, '[data-editor-bar]'), door).toBe(true)
    }
  })

  it('names the row of L "Ask, layers, assets", in "…", the View menu and the palette', async () => {
    await open()
    await page.locator('[data-editor-more]').click()
    await page.waitForSelector(row('Ask, layers, assets'))
    await press(page, 'Escape')
    await page.waitForSelector(MENU, { hidden: true })
    await fromMainMenu()
    await page.waitForSelector(row('Ask, layers, assets'))
    await press(page, 'Escape')
    await press(page, 'Escape')
    await page.waitForSelector(MENU, { hidden: true })
    await fromPalette('Ask, layers, assets')
    expect(await page.$(COLUMN)).toBeNull()
    await press(page, 'l')
    expect(await tabs(page)).toEqual(ASK_OPEN)
  })

  it('takes over a block just added: Adapt opens the plan that comes back, with no notice', async () => {
    const at = Date.now()
    await page.evaluateOnNewDocument(
      (line) => {
        const send = window.fetch
        window.fetch = (input, init) =>
          init?.method === 'POST' && String(input).endsWith('/canvases/c/chat')
            ? Promise.resolve(new Response(JSON.stringify(line), { headers: { 'Content-Type': 'application/json' } }))
            : send(input, init)
      },
      asked('q1', 'Adapt the hero', at),
    )
    await open()
    await choose('Layers')
    await page.evaluate(() =>
      window.canvasPageHarness.inserted({
        frameId: 'two',
        selector: '[data-doop-id="h"]',
        elementId: 'h',
        ref: 'cp.hero',
        found: true,
        scripted: false,
        approvalWithdrawn: false,
        before: '',
      }),
    )
    await page.locator('.world textarea').fill('more compact')
    await page.locator('::-p-xpath(//button[.="Adapt"])').click()
    await page.waitForSelector(THREAD)
    expect(await tabs(page)).toEqual(ASK_OPEN)
    expect(await page.$eval(THREAD, (el) => el.textContent)).toContain('Adapt the hero')
    expect(await page.$$('[role="status"][data-slot="toast"], [data-slot="toast"]')).toHaveLength(0)
    await set({ chat: [asked('q1', 'Adapt the hero', at), told('p1', 'Two screens.', at + 1, { plan: aPlan() })] })
    expect(await seen(page, `${THREAD} [data-ask-plan="proposed"]`)).toBe(true)
  })

  describe('beside what is picked', () => {
    it.each([
      ['docked', {}],
      ['floating', FLOATING],
    ])('keeps it, and its settings, while one reads, types and sends, %s', async (_, storage) => {
      await open({ storage })
      await pick('two')
      const still = async (when: string) => {
        expect(await picked(), when).toEqual(['Two'])
        expect(await settingsOf('Two'), when).toBe(true)
      }
      await still('picked')
      await read()
      await page.mouse.click(150, 400)
      await still('read')
      await page.locator(FIELD).click()
      await page.keyboard.type('warmer')
      await still('typed')
      await press(page, 'Enter')
      await still('sent')
    })
  })

  describe('the keys', () => {
    const VIEWS: AskView[] = ['ask', 'runs', 'activity', 'memory', 'usage', 'comments']
    it.each(VIEWS)('in %s change nothing on the canvas', async (name) => {
      await open()
      if (name === 'ask') await read()
      await set({ runs: [aRun('needs_review')], comments: [comment('k', 'Warmer')], askView: name })
      await pickTitle('two')
      const before = await drawn()
      const inTab = () =>
        page.evaluate(() => !!document.activeElement?.closest('[data-layers-panel] [role="tabpanel"]'))
      /* each thing that Tab finds there, with every key that the canvas has a use for */
      await page.focus(`${COLUMN} [role="tab"][aria-selected="true"]`)
      await page.keyboard.press('Tab')
      expect(await inTab()).toBe(true)
      for (let stop = 0; stop < 6 && (await inTab()); stop++) {
        for (const key of [
          'ArrowRight',
          'ArrowDown',
          'PageDown',
          'PageUp',
          'Home',
          'End',
          'Backspace',
          'Delete',
        ] as const)
          await press(page, key)
        await press(page, 'Tab')
      }
      await page.evaluate(() => (document.activeElement as HTMLElement).blur())
      expect(await drawn()).toEqual(before)
      await set({ askView: 'ask' })
      expect(await picked()).toEqual(['Title'])
      /* and on the canvas the same arrow moves what is picked */
      await press(page, 'ArrowRight')
      await expect.poll(drawn).not.toEqual(before)
    })

    it('scroll the thread that was clicked, and the tools still answer', async () => {
      await open()
      await read()
      await pickTitle('two')
      const before = await drawn()
      const top = () => page.$eval(THREAD, (el) => el.parentElement!.scrollTop)
      await expect.poll(top).toBeGreaterThan(200)
      const end = await top()
      await page.mouse.click(150, 400)
      await press(page, 'PageUp')
      await expect.poll(top).toBeLessThan(end)
      await press(page, 'ArrowUp')
      expect(await drawn()).toEqual(before)
      await press(page, 'r')
      expect(await page.$eval('button[aria-label="Rectangle"]', (el) => el.getAttribute('aria-pressed'))).toBe('true')
    })

    it('Esc closes a menu of the field, then gives the canvas the keyboard, then lets go of what is picked', async () => {
      await open()
      await pickTitle('two')
      const before = await drawn()
      await press(page, '/')
      await page.keyboard.type('@')
      await page.waitForSelector('[data-ask-menu]')
      await press(page, 'Escape')
      await page.waitForSelector('[data-ask-menu]', { hidden: true })
      expect(await onField(page)).toBe(true)
      expect(await picked()).toEqual(['Title'])
      await press(page, 'Escape')
      expect(await onCanvas(page)).toBe(true)
      expect(await tabs(page)).toEqual(ASK_OPEN)
      expect(await picked()).toEqual(['Title'])
      expect(await drawn()).toEqual(before)
      await press(page, 'ArrowRight')
      await expect.poll(drawn).not.toEqual(before)
      await press(page, 'Escape')
      expect(await picked()).toEqual([])
    })
  })

  describe('out of view', () => {
    const draft = () => page.$eval(FIELD, (el) => (el as HTMLTextAreaElement).value)

    it('keeps the words and the images of the field, behind a tab and a closed column', async () => {
      await open()
      await page.locator(FIELD).click()
      await page.keyboard.type('half a thought')
      await dropImage()
      await page.waitForSelector(`${COLUMN} [data-ask-field] img`)
      for (const leave of Object.values(FROM)) {
        await leave()
        await page.evaluate(() => (document.activeElement as HTMLElement).blur())
        await press(page, '/')
        expect(await draft()).toBe('half a thought')
        expect(await seen(page, `${COLUMN} [data-ask-field] img`)).toBe(true)
      }
    })

    it('keeps the place in a thread, the filter and the answer half typed behind another tab', async () => {
      await open()
      await read()
      await set({
        comments: [comment('k', 'Warmer'), comment('d', 'Done', { resolvedAt: 2 })],
      })
      const top = () => page.$eval(THREAD, (el) => el.parentElement!.scrollTop)
      await expect.poll(top).toBeGreaterThan(400)
      await page.mouse.move(150, 400)
      await page.mouse.wheel({ deltaY: -300 })
      await nextFrames(page)
      const place = await top()
      await choose('Layers')
      await choose('Ask')
      expect(await top()).toBe(place)

      await fromMore('Comments')
      await page.locator(`${COLUMN} input[aria-label^="Reply"]`).fill('In the')
      await choose('Assets')
      await choose('Ask')
      expect(await page.$eval(`${COLUMN} input[aria-label^="Reply"]`, (el) => (el as HTMLInputElement).value)).toBe(
        'In the',
      )
      const filter = `${view('comments')} [role="group"] button:nth-child(2)`
      await page.click(filter)
      await choose('Layers')
      await choose('Ask')
      expect(await page.$eval(filter, (el) => el.getAttribute('aria-pressed'))).toBe('true')
    })

    it('tells a new answer: at the end of the thread, by "New messages" higher up, by a card anywhere else', async () => {
      await open()
      const lines = await read()
      const run = aRun('needs_review', { title: 'Warmer hero', updatedAt: Date.now() } as never)
      await set({ runs: [run] })
      expect(await page.$('[data-run-card]')).toBeNull()
      const under = () =>
        page.$eval(THREAD, ({ parentElement: at }) => Math.round(at!.scrollHeight - at!.scrollTop - at!.clientHeight))
      await expect.poll(under).toBe(0)
      let said_ = 0
      const answer = async () => {
        lines.push(told(`new${++said_}`, `Fresh answer ${said_}`, Date.now()))
        await set({ chat: [...lines] })
      }
      await choose('Layers')
      expect(await seen(page, '[data-run-card]')).toBe(true)
      await answer()
      await choose('Ask')
      await expect.poll(under).toBe(0)
      expect(await page.$('[data-run-card]')).toBeNull()

      await set({ columnOpen: false })
      expect(await seen(page, '[data-run-card]')).toBe(true)
      await answer()
      await set({ columnOpen: true })
      await expect.poll(under).toBe(0)

      await page.mouse.move(150, 400)
      await page.mouse.wheel({ deltaY: -500 })
      await expect.poll(under).toBeGreaterThan(300)
      await choose('Layers')
      await answer()
      await choose('Ask')
      expect(await under()).toBeGreaterThan(300)
      await page.locator('[data-ask-latest]').click()
      await expect.poll(under).toBe(0)
    })
  })

  /** An image let go over the tab, as a browser tells it. Whether somebody took it. */
  const dropImage = () =>
    page.$eval(`${COLUMN} [data-ask-field]`, async (field) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 2, height: 2 })
      const blob = await new Promise<Blob>((done) => canvas.toBlob((b) => done(b!)))
      const dataTransfer = new DataTransfer()
      dataTransfer.items.add(new File([blob], 'mood.png', { type: 'image/png' }))
      const { x, y } = field.getBoundingClientRect()
      const drag = { bubbles: true, cancelable: true, dataTransfer, clientX: x + 20, clientY: y - 80 }
      const target = document.elementFromPoint(x + 20, y - 80)!
      target.dispatchEvent(new DragEvent('dragover', drag))
      target.dispatchEvent(new DragEvent('drop', drag))
    })

  it('takes an image let go over it, once, and the canvas does not', async () => {
    await open()
    const asks: string[] = []
    page.on('request', (request) => {
      if (request.method() === 'POST') asks.push(new URL(request.url()).pathname)
    })
    await dropImage()
    await page.waitForSelector(`${COLUMN} [data-ask-field] img`)
    expect(await page.$$(`${COLUMN} [data-ask-field] img`)).toHaveLength(1)
    await new Promise((done) => setTimeout(done, 300))
    expect(await page.evaluate(() => window.canvasPageHarness.frames().length)).toBe(3)
    expect(asks.filter((path) => /frames|images|uploads/.test(path))).toEqual([])
  })

  describe.each([900, 390])('in a window of %ipx', (width) => {
    it('is the sheet of before: closed first, opened and closed by its button, and by Esc', async () => {
      await open({ width })
      expect(await page.$('[role="dialog"]')).toBeNull()
      expect(await page.$(COLUMN)).toBeNull()
      const sheet = '[role="dialog"] [data-ask-field]'
      await page.locator('[data-ask]').click()
      await entered(page, '[role="dialog"]')
      expect(await seen(page, sheet)).toBe(true)
      expect(await page.$$eval('[role="dialog"] h2', (all) => all.map((el) => el.textContent))).toContain('Ask')
      expect(await page.$(`${COLUMN} [role="tab"]`)).toBeNull()
      await page.keyboard.press('Escape')
      await page.waitForSelector('[role="dialog"]', { hidden: true })
      await fromMore('Memory')
      await entered(page, '[role="dialog"]')
      expect(await seen(page, '[role="dialog"] [data-ask-view="memory"]')).toBe(true)
      expect(await page.evaluate(() => localStorage.getItem('doop:column-tab'))).toBeNull()
    })
  })
})
