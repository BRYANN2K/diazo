import { beforeEach, describe, expect, it } from 'vitest'
import type { KeyInput, Page } from 'puppeteer-core'
import type { ElementComment, Frame } from '../shared/types'
import { isRightList } from '../src/lib/rightTab'
import type { AskView } from '../src/lib/store'
import type { ViewCommand } from '../src/lib/viewMenu'
import { findBrowserPath } from '../server/screenshot'
import { aPlan, aRun, asked, told } from './askRows'
import { entered, fixtureUrl, nextFrames, pagePerTest } from './browser'
import { canvasFrame, prepareCanvasPage, showCanvasPage } from './canvasPageFixture'
import { fromMore as openMore, switchPrototype, toRuns, toRunsAsReader } from './doors'
import { fallSilent, hear, installEar, listens, sessions } from './fakeEar'

/* The two tabs of the right column (DIA-94): the settings, and the conversation
   with the agent. Each way to it, what the keys do there, and what waits behind
   each tab. Who has it, over the real server: tests/agentTabRolesBrowser.test.ts.
   The comments, Memory and Usage, in place of the tabs: tests/rightListsBrowser.test.ts. */

const COLUMN = '[data-right-column]'
const FIELD = `${COLUMN} [data-ask-field] textarea`
const THREAD = `${COLUMN} [data-ask-thread]`
const MENU = '[role="menu"]'
const FLOATING = { 'doop:panel-layout': 'floating' }
/* a point of the conversation, whatever the window's width */
const IN_COLUMN = 160

const FRAMES = ['One', 'Two', 'Three'].map((name, i) => ({
  ...canvasFrame({ id: name.toLowerCase(), name, x: i * 500, y: 0, width: 400, height: 300 }),
  html: '<body><main data-doop-id="m"><h1 data-doop-id="h">Title</h1></main></body>',
}))
const NO_USAGE = { canvasId: 'c', runs: [], total: {}, members: [], agents: [] }
const USAGE = {
  runs: [
    { id: 'u', kind: 'task', agent: 'Diazo', label: 'Sonnet', models: [], outcome: 'done', startedAt: 1, endedAt: 2 },
  ],
  byModel: [],
  total: { runs: 1, inputTokens: 0, outputTokens: 0, durationMs: 0, costUsd: 0, unpricedRuns: 0, costEstimated: false },
}
const DRAWN_OVER = { frameId: 'one', name: 'One', exists: true, created: false, editedSince: true }
/* one connection with two models: what the menu of the field and its second panel show */
const RUNNERS = {
  default: 'anthropic-key',
  favorites: [],
  runners: [
    {
      provider: 'anthropic-key',
      name: 'Claude API',
      model: 'sonnet',
      models: ['sonnet', 'opus'].map((id) => ({ id, name: id, blurb: '' })),
    },
  ],
}
const TITLE = 'body:nth-of-type(1) > main:nth-of-type(1) > h1:nth-of-type(1)'
const comment = (id: string, text: string, extra: Partial<ElementComment> = {}) =>
  ({ id, canvasId: 'c', frameId: 'one', snippet: '', from: 'Ann', text, at: 1, ...extra }) as ElementComment

/** A conversation that goes past the foot of the window, the newest line first, as the log is. */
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
  ])
    .flat()
    .reverse()

const tab = (value: 'settings' | 'agent') => `${COLUMN} [role="tab"][id$="-trigger-${value}"]`
const row = (name: string) => `::-p-xpath(//*[starts-with(@role,"menuitem")][.//*[starts-with(.,"${name}")]])`

/** The tabs of the column with the open one marked, or nothing while it is not on the screen. */
const tabs = (page: Page) =>
  page.$$eval(`${COLUMN} [role="tablist"][aria-label="Right column"] [role="tab"]`, (all) =>
    all
      .filter((one) => one.checkVisibility())
      .map((one) => `${one.textContent}${one.getAttribute('aria-selected') === 'true' ? ' (open)' : ''}`),
  )
const DESIGN = ['Design (open)', 'Agent']
const AGENT = ['Design', 'Agent (open)']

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
const letGoOfKeyboard = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())

describe.skipIf(!findBrowserPath())('the tab Agent of the right column', { timeout: 40_000 }, () => {
  const pages = pagePerTest()
  let page: Page

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(10_000)
  })

  /** On Agent, which this file is about: a canvas opens on Design, the tab before it. */
  async function open(how: Parameters<typeof openAsItIs>[0] = {}) {
    await openAsItIs(how)
    await set({ rightTab: 'agent' })
  }
  async function openAsItIs({
    width = 1440,
    height = 900,
    storage = {} as Record<string, string>,
    usage = NO_USAGE as object,
    answers = {} as Record<string, unknown>,
  } = {}) {
    await page.setViewport({ width, height })
    await prepareCanvasPage(page)
    await page.evaluateOnNewDocument(
      (answers) => {
        const send = window.fetch
        window.fetch = (input, init) => {
          const path = Object.keys(answers).find((path) => String(input).endsWith(path))
          if (!path) return send(input, init)
          /* a run that somebody drew over is asked about before it is rolled back */
          return Promise.resolve(Response.json(answers[path], { status: path.endsWith('/rollback') ? 409 : 200 }))
        }
      },
      {
        '/canvases/c/usage': usage,
        '/agent-runners': RUNNERS,
        '/runs/u': { events: [], frames: [DRAWN_OVER] },
        '/runs/u/rollback': { error: 'changed since', conflicts: [DRAWN_OVER] },
        ...answers,
      } as Record<string, unknown>,
    )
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
  async function set(state: Record<string, unknown>) {
    await page.evaluate((state) => window.canvasPageHarness.set(state as never), state)
    await nextFrames(page)
  }
  /** Another role on this canvas, as the room would say it. */
  async function becomes(role: 'edit' | 'comment' | 'view') {
    await page.evaluate((role) => window.canvasPageHarness.get().setRole(role), role)
    await nextFrames(page)
  }
  /** Asks and answers past the foot of the window, on the screen. */
  async function read(lines = talk(Date.now() - 1000)) {
    await set({ chat: lines })
    await choose('agent')
    /* a canvas that was open before its first line is on a new thread */
    if (!(await page.$(THREAD))) await page.locator('[data-ask-recent]').click()
    await page.waitForSelector(THREAD)
    return lines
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
  const places = () =>
    page.$$eval('[data-frame-surface]', (all) =>
      all.map((el) => {
        const { x, y, width } = el.getBoundingClientRect()
        return [x, y, width].map(Math.round).join()
      }),
    )
  const chips = () => page.$$eval('[data-ask-field] [data-ask-chip]', (all) => all.map((chip) => chip.textContent))
  const held = () => page.evaluate(() => window.canvasPageHarness.get().selectedIds)
  const kept = () => page.evaluate(() => localStorage.getItem('doop:right-column'))
  const choose = async (value: 'settings' | 'agent') => {
    await page.locator(tab(value)).click()
    await page.waitForSelector(`${tab(value)}[aria-selected="true"]`)
    await nextFrames(page)
  }
  const fold = () => page.locator('[data-right-toggle]').click()
  const shows = (what: string[], message = '') => expect.poll(() => tabs(page), { message }).toEqual(what)
  const view = (name: AskView) => `${COLUMN} [data-ask-view="${name}"]`
  const fromMore = (name: string) => openMore(page, name)
  async function fromPalette(words: string) {
    await press(page, 'k', 'Meta')
    await page.waitForSelector('[cmdk-input]')
    await page.keyboard.type(words)
    await press(page, 'Enter')
    await page.waitForSelector('[cmdk-input]', { hidden: true })
    await nextFrames(page)
  }
  async function fromMainMenu(name: string) {
    await page.locator('[data-canvas-title] [aria-haspopup="menu"]').click()
    await page.locator(row('View')).hover()
    await page.focus(row('View'))
    await page.keyboard.press('ArrowRight')
    return (await page.waitForSelector(
      `::-p-xpath(//*[@role="menuitemcheckbox"][starts-with(normalize-space(.),"${name}")])`,
    ))!
  }
  const closeMenus = async () => {
    await press(page, 'Escape')
    await press(page, 'Escape')
    await page.waitForSelector(MENU, { hidden: true })
  }

  describe('is one of two', () => {
    it('Design each time a canvas opens, whatever was open there, and no browser keeps the tab', async () => {
      await openAsItIs({ storage: { 'doop:right-tab': 'agent' } })
      expect(await tabs(page)).toEqual(DESIGN)
      expect(await seen(page, FIELD)).toBe(false)
      await choose('agent')
      expect(await seen(page, FIELD)).toBe(true)
      const stored = () => page.evaluate(() => localStorage.getItem('doop:right-tab'))
      expect(await stored()).toBe('agent') // what an older version left: nobody reads it, nobody writes it
      await show()
      expect(await tabs(page)).toEqual(DESIGN)
      /* the column itself is kept as it was left */
      await choose('agent')
      await fold()
      await show()
      expect(await page.$(COLUMN)).toBeNull()
      await fold()
      expect(await tabs(page)).toEqual(DESIGN)
      expect(await stored()).toBe('agent')
    })

    it('never Agent on the way in, and the keyboard is the canvas’s', async () => {
      await openAsItIs()
      await page.evaluateOnNewDocument(() => {
        const seen = new Set<string>()
        Object.assign(window, { seen })
        const read = () => {
          const at = document.querySelector('[data-right-column] [role="tab"][aria-selected="true"]')
          if (at) seen.add(`${at.textContent}, ${document.activeElement?.tagName}`)
          requestAnimationFrame(read)
        }
        requestAnimationFrame(read)
      })
      await show()
      expect(await page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen])).toEqual([
        'Design, BODY',
      ])
      for (const [key, name] of [
        ['f', 'Frame'],
        ['t', 'Text'],
        ['v', 'Select'],
      ] as const) {
        await press(page, key)
        const lit = () => page.$eval(`[data-editor-bar] [aria-label="${name}"]`, (el) => el.ariaPressed)
        await expect.poll(lit, { message: key }).toBe('true')
      }
      await press(page, '/')
      await page.waitForSelector('[data-ask-beside]')
      expect(await tabs(page)).toEqual(DESIGN)
      await choose('agent')
      expect(await page.$eval(FIELD, (el) => (el as HTMLTextAreaElement).value)).toBe('')
    })

    it('28px under the head, and changed with the arrows, which leave the canvas alone', async () => {
      await open()
      await pickTitle('two')
      const before = await drawn()
      const [head, first, second] = await Promise.all(
        ['[data-people-head]', tab('settings'), tab('agent')].map((at) =>
          page.$eval(at, (el) => {
            const { top, bottom, left, right } = el.getBoundingClientRect()
            return { top, bottom, left, right }
          }),
        ),
      )
      expect(first).toMatchObject({ top: head!.bottom, bottom: head!.bottom + 28, left: 1131 })
      expect(second!.top).toBe(first!.top)
      expect(second!.left).toBeGreaterThan(first!.right)
      await choose('settings')
      await page.focus(tab('settings'))
      await press(page, 'ArrowRight')
      expect(await tabs(page)).toEqual(AGENT)
      expect(await page.$eval(tab('agent'), (el) => el === document.activeElement)).toBe(true)
      for (const key of ['ArrowDown', 'ArrowUp', 'Backspace', 'Delete'] as const) await press(page, key)
      await press(page, 'Home')
      expect(await tabs(page)).toEqual(DESIGN)
      expect(await drawn()).toEqual(before)
    })

    it('gives the canvas the keyboard once a tab is pressed with the pointer', async () => {
      await open()
      await pickTitle('two')
      for (const [name, on] of [
        ['settings', DESIGN],
        ['agent', AGENT],
      ] as const) {
        await page.click(tab(name))
        await nextFrames(page)
        expect(await tabs(page)).toEqual(on)
        expect(await page.evaluate(() => document.activeElement?.tagName), name).toBe('BODY')
      }
    })

    it.each([
      ['docked', {}],
      ['floating', FLOATING],
    ])('puts nothing over the canvas and moves nothing on it, %s', async (_, storage) => {
      await open({ storage })
      const before = await places()
      /* the colour of an empty spot of the ground, twice: a veil would darken it */
      const ground = async () => {
        await page.screenshot()
        await nextFrames(page)
        const shot = await page.screenshot({ encoding: 'base64', clip: { x: 720, y: 660, width: 4, height: 4 } })
        return page.evaluate(async (data) => {
          const image = new Image()
          image.src = `data:image/png;base64,${data}`
          await image.decode()
          const paint = Object.assign(document.createElement('canvas'), { width: 4, height: 4 }).getContext('2d')!
          paint.drawImage(image, 0, 0)
          return [...paint.getImageData(2, 2, 1, 1).data]
        }, shot)
      }
      const without = await ground()
      const steps: [string, () => Promise<unknown>][] = [
        ['the other tab', () => choose('settings')],
        ['back', () => choose('agent')],
        ['folded', fold],
        ['a door that opens it', () => press(page, '/', 'Meta')],
      ]
      for (const [step, go] of steps) {
        await go()
        await nextFrames(page)
        expect(await places(), step).toEqual(before)
      }
      expect(await tabs(page)).toEqual(AGENT)
      expect((await ground()).every((part, i) => Math.abs(part - without[i]!) <= 3)).toBe(true)
      const over = await page.evaluate(() =>
        [
          [720, 450],
          [720, 660],
          [500, 600],
        ].map(([x, y]) => !!document.elementFromPoint(x!, y!)?.closest('.stage')),
      )
      expect(over).toEqual([true, true, true])
      expect(await page.$('[role="dialog"]')).toBeNull()
    })

    it('has one line under the tabs: the past conversations, Runs with its mark, and New thread', async () => {
      await open()
      await read()
      await set({ runs: [aRun('done')] })
      const line = () =>
        page.$eval(`${COLUMN} [data-ask-line]`, (header) => {
          const buttons = [...header.querySelectorAll('button')]
          return {
            buttons: buttons.map((el) => (el.textContent || el.getAttribute('aria-label')) ?? ''),
            levels: new Set(buttons.map((el) => Math.round(el.getBoundingClientRect().top))).size,
            headings: header.querySelectorAll('h1, h2, h3').length,
            words: header.textContent,
            marks: buttons.flatMap((el) => [...el.querySelectorAll('[role="img"]')].map((m) => m.ariaLabel)),
          }
        })
      expect(await line()).toEqual({
        buttons: ['Past conversations', 'Runs', 'New thread'],
        levels: 1,
        headings: 0,
        words: 'Past conversationsRunsNew thread',
        marks: [],
      })
      await set({ runs: [aRun('needs_input')] })
      expect((await line()).marks).toEqual(['A run needs you'])
      /* a new thread is an empty one, the keyboard in its field */
      await page.locator('[data-ask-new]').click()
      await page.waitForSelector(THREAD, { hidden: true })
      expect(await onField(page)).toBe(true)
    })
  })

  describe('its square', () => {
    /** The square, the name of the tab, and where the other things of the row stand. */
    const read = () =>
      page.$eval(tab('agent'), (el) => {
        const mark = el.querySelector('[data-slot="row-mark"]')
        const words = document.createRange()
        words.selectNodeContents(el.firstChild!)
        const box = mark?.getBoundingClientRect()
        return {
          who: mark?.getAttribute('data-who') ?? null,
          size: box ? [box.width, box.height] : null,
          name: el.getAttribute('aria-label') ?? el.textContent,
          word: words.getBoundingClientRect().left,
          beside: el.previousElementSibling!.getBoundingClientRect().left,
          live: !!el.closest('[aria-live], [role="status"], [role="alert"]'),
        }
      })
    const YELLOW = { who: 'you', size: [10, 10], name: 'Agent, a run waits for an answer', live: false }
    const CYAN = { who: 'agent', size: [10, 10], name: 'Agent, one is at work', live: false }
    const NONE = { who: null, size: null, name: 'Agent', live: false }

    it.each(['settings', 'agent'] as const)('says where the agents stand, with %s open', async (value) => {
      await open()
      await choose(value)
      const { word, beside } = await read()
      const cases = [
        [['needs_input'], YELLOW],
        [['running'], CYAN],
        [['running', 'needs_input', 'needs_review'], YELLOW],
        [['needs_review'], NONE],
        [['queued'], NONE],
        [['done', 'failed'], NONE],
        [[], NONE],
      ] as const
      for (const [states, expected] of cases) {
        /* somebody else asked: it counts the same */
        await set({ runs: states.map((state, i) => aRun(state, { id: `r${i}`, startedBy: 'Zoe' } as never)) })
        expect(await read(), states.join()).toEqual({ ...expected, word, beside })
      }
      /* finished work that waits for a look is on Runs, a black dot */
      await set({ runs: [aRun('needs_review')] })
      await choose('agent')
      expect(await seen(page, `${COLUMN} [data-ask-runs="waits"] [role="img"]`)).toBe(true)
    })

    it.each([1440, 901])('fits beside the two tabs in Portuguese, at %ipx', async (width) => {
      await open({ width, storage: { ...FLOATING, 'doop:rulers': '1', 'doop-locale': 'pt-BR' } })
      await set({ runs: [aRun('needs_input')] })
      const { column, last, tops, name } = await page.$eval(COLUMN, (el) => {
        const all = [...el.querySelectorAll('[role="tablist"]:first-of-type > [role="tab"]')].slice(0, 2)
        return {
          column: el.getBoundingClientRect().right,
          last: all[1]!.getBoundingClientRect().right,
          tops: new Set(all.map((one) => one.getBoundingClientRect().top)).size,
          name: all[1]!.getAttribute('aria-label'),
        }
      })
      expect(tops).toBe(1)
      expect(last).toBeLessThanOrEqual(column - 10)
      expect(name).toBe('Agente, uma execução espera uma resposta')
    })
  })

  describe('and what is picked', () => {
    it.each([
      ['docked', {}],
      ['floating', FLOATING],
    ])('keep to themselves: picking changes no tab, %s', async (_, storage) => {
      await open({ storage })
      const title = (name: string) => page.locator(`::-p-xpath(//*[@data-frame-name][contains(.,"${name}")])`).click()
      await title('One')
      expect(await tabs(page)).toEqual(AGENT)
      await choose('settings')
      await title('Two')
      expect(await tabs(page)).toEqual(DESIGN)
      await title('One')
      await choose('agent')
      expect(await chips()).toEqual(['One'])
      await title('Two')
      expect(await tabs(page)).toEqual(AGENT)
      await expect.poll(chips).toEqual(['Two'])
      /* its settings wait in the other tab */
      await choose('settings')
      expect(await page.$$eval(`${COLUMN} input`, (all) => all.some((el) => el.value === 'Two'))).toBe(true)
      await choose('agent')
      await page.mouse.click(720, 660)
      await expect.poll(held).toEqual([])
      expect(await tabs(page)).toEqual(AGENT)
      expect(await chips()).toEqual([])
      /* a click on the name of the page leaves the tab */
      await page.locator('[data-layers-panel] [data-page-id] > button').click()
      expect(await tabs(page)).toEqual(AGENT)
    })

    it('stay picked while one reads, types and sends', async () => {
      await open()
      await pick('two')
      await read()
      await page.mouse.click(1440 - IN_COLUMN, 400)
      expect(await held()).toEqual(['two'])
      await page.locator(FIELD).click()
      await page.keyboard.type('warmer')
      await press(page, 'Enter')
      expect(await held()).toEqual(['two'])
      expect(await tabs(page)).toEqual(AGENT)
    })
  })

  /* what is on the screen when a door is used */
  const FROM: Record<string, () => Promise<unknown>> = {
    'a folded column': () => set({ rightColumnOpen: false, rightList: null }),
    Design: () => set({ rightColumnOpen: true, rightTab: 'settings', rightList: null }),
    'a list': () => set({ rightColumnOpen: true, rightTab: 'settings', rightList: { of: 'usage', folded: false } }),
  }
  describe.each(Object.keys(FROM))('from %s', (from) => {
    const VIEWS: [string, AskView, () => Promise<void>][] = [
      ['Runs, under the tabs', 'runs', () => toRuns(page)],
      ['the activity, in "…"', 'activity', () => fromMore('Everything that happened')],
    ]
    it.each(VIEWS)('is opened on its view by %s, twice too, with a way back', async (_, view_, go) => {
      await open()
      await FROM[from]!()
      await go()
      expect(await tabs(page)).toEqual(AGENT)
      expect(await seen(page, view(view_))).toBe(true)
      expect(await kept()).toBe('open')
      await go()
      expect(await tabs(page)).toEqual(AGENT)
      expect(await seen(page, view(view_))).toBe(true)
      await page.locator(`${COLUMN} [data-ask-back]`).click()
      await page.waitForSelector(FIELD)
      expect(await seen(page, view(view_))).toBe(false)
    })

    it('is opened by ⌘/ and the palette, the cursor in the field', async () => {
      await open()
      const DOORS: [string, () => Promise<unknown>][] = [
        ['⌘/', () => press(page, '/', 'Meta')],
        ['the palette', () => fromPalette('Ask the agent')],
      ]
      for (const [door, go] of DOORS) {
        await letGoOfKeyboard(page)
        await set({ askView: 'activity' })
        await FROM[from]!()
        await go()
        await shows(AGENT, door)
        await expect.poll(() => onField(page), { message: door }).toBe(true)
        expect(await kept(), door).toBe('open')
      }
      /* used again, the key closes nothing */
      await press(page, '/', 'Meta')
      expect(await tabs(page)).toEqual(AGENT)
    })

    it('stays as it is when Ask in the bar or "/" opens the line beside what is picked', async () => {
      await open()
      await FROM[from]!()
      const [before, choice] = [await tabs(page), await kept()]
      for (const [door, go] of [
        ['Ask', () => page.locator('[data-ask]').click()],
        ['/', () => press(page, '/')],
      ] as const) {
        await letGoOfKeyboard(page)
        await go()
        await page.waitForSelector('[data-ask-beside]')
        expect(await tabs(page), door).toEqual(before)
        await press(page, 'Escape')
        await page.waitForSelector('[data-ask-beside]', { hidden: true })
        expect(await kept(), door).toEqual(choice)
      }
    })

    it('gives way to Memory, for its suggestion and for "Saved to Memory"', async () => {
      await open()
      const rule = { id: 'p', guideName: 'brand', rule: 'Use the yellow once', rationale: '', basedOn: [], at: 1 }
      await set({ proposals: [{ ...rule, status: 'pending' }] })
      await FROM[from]!()
      const chip = '::-p-xpath(//*[@data-chrome-layer]//button[contains(.,"Memory suggestion")])'
      await page.locator(chip).click()
      await page.waitForSelector(view('memory'), { visible: true })
      expect(await tabs(page)).toEqual([])
      /* the list says it now */
      expect(await page.$(chip)).toBeNull()

      await FROM[from]!()
      await set({ decisions: [{ id: 'd', by: 'Ann', text: 'Yellow once', source: 'chat', at: Date.now() + 60_000 }] })
      await page.locator('[data-chrome-layer] ::-p-text(Saved to Memory)').click()
      await page.waitForSelector(view('memory'), { visible: true })
      expect(await tabs(page)).toEqual([])
    })

    it('is opened by a card above the bar, on its run or on its thread', async () => {
      await open()
      const at = Date.now()
      await set({
        chat: [asked('q1', 'Design it', at)],
        runs: [aRun('needs_input', { id: 'r', title: 'Pricing', chatMessageId: 'q1', updatedAt: at } as never)],
      })
      await FROM[from]!()
      await page.waitForSelector('[data-run-card]', { visible: true })
      await page.locator('[data-run-card] button').click()
      await shows(AGENT)
      expect(await page.$('[data-run-card]')).toBeNull()
    })

    it('is ticked in the View menu while in view, which goes back to Design the second time', async () => {
      await open()
      await FROM[from]!()
      let item = await fromMainMenu('Ask')
      expect(await item.evaluate((el) => el.getAttribute('aria-checked'))).toBe('false')
      await item.click()
      await page.waitForSelector(MENU, { hidden: true })
      expect(await tabs(page)).toEqual(AGENT)
      item = await fromMainMenu('Ask')
      expect(await item.evaluate((el) => el.getAttribute('aria-checked'))).toBe('true')
      await item.click()
      await page.waitForSelector(MENU, { hidden: true })
      expect(await tabs(page)).toEqual(DESIGN)

      /* the same item in the menu of the desktop app */
      await FROM[from]!()
      await viewMenu('agents')
      expect(await tabs(page)).toEqual(AGENT)
      await viewMenu('agents')
      expect(await tabs(page)).toEqual(DESIGN)
    })
  })

  it('comes back with the interface that ⌘. hid', async () => {
    await open()
    const DOORS: [string, () => Promise<unknown>][] = [
      ['⌘/', () => press(page, '/', 'Meta')],
      ['the palette', () => fromPalette('Ask the agent')],
      ['View menu', () => viewMenu('agents')],
    ]
    for (const [door, go] of DOORS) {
      await letGoOfKeyboard(page)
      await set({ rightTab: 'settings' })
      await press(page, '.', 'Meta')
      expect(await tabs(page), door).toEqual([])
      expect(await seen(page, '[data-editor-bar]'), door).toBe(false)
      await go()
      await shows(AGENT, door)
      expect(await seen(page, '[data-editor-bar]'), door).toBe(true)
    }
  })

  it('leaves "/" to the search in the list of layers', async () => {
    await open()
    await choose('settings')
    await page.focus('[data-layers-panel] [role="tree"]')
    await press(page, '/')
    expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Search layers')
    expect(await tabs(page)).toEqual(DESIGN)
  })

  it('names the row of L "Layers, assets", in the View menu and the palette', async () => {
    await open()
    await fromMainMenu('Layers, assets')
    await closeMenus()
    await fromPalette('Layers, assets')
    expect(await page.$('[data-layers-panel]')).toBeNull()
    await press(page, 'l')
    expect(await page.$('[data-layers-panel]')).not.toBeNull()
    expect(
      await page.$$eval('[data-layers-panel] [role="tablist"]:first-of-type > [role="tab"]', (all) =>
        all.map((el) => el.textContent),
      ),
    ).toEqual(['Layers', 'Assets'])
  })

  describe('gives way to Design', () => {
    it('for Prototype mode, when an element is picked, and only then', async () => {
      await open()
      await pick('two')
      await choose('agent')
      await switchPrototype(page)
      expect(await tabs(page)).toEqual(AGENT)
      await switchPrototype(page)
      await pickTitle('two')
      await switchPrototype(page)
      expect(await tabs(page)).toEqual(DESIGN)
      expect(
        await page.$eval(`${COLUMN} [role="tab"][aria-selected="true"][data-slot="panel-tab"]`, (el) => el.textContent),
      ).toBe('Prototype')
      await choose('agent')
      await switchPrototype(page)
      expect(await tabs(page)).toEqual(AGENT)
    })
  })

  /** A block just added, with its box; Adapt sends it, and the server answers with the line. */
  async function adapt(width: number) {
    const at = Date.now()
    await page.evaluateOnNewDocument(
      (line) => {
        const send = window.fetch
        window.fetch = (input, init) =>
          init?.method === 'POST' && String(input).endsWith('/canvases/c/chat')
            ? Promise.resolve(Response.json(line))
            : send(input, init)
      },
      asked('q1', 'Adapt the hero', at),
    )
    await open({ width })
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
    /* the box can stand past the edge of a phone */
    await page.$eval('::-p-xpath(//button[.="Adapt"])', (el) => (el as HTMLElement).click())
    return at
  }

  it('opens on the plan that Adapt brings back, with no notice', async () => {
    const at = await adapt(1440)
    await page.waitForSelector(THREAD, { visible: true })
    expect(await tabs(page)).toEqual(AGENT)
    expect(await page.$eval(THREAD, (el) => el.textContent)).toContain('Adapt the hero')
    expect(await page.$$('[data-slot="toast"]')).toHaveLength(0)
    await set({ chat: [told('p1', 'Two screens.', at + 1, { plan: aPlan() }), asked('q1', 'Adapt the hero', at)] })
    expect(await seen(page, `${THREAD} [data-ask-plan="proposed"]`)).toBe(true)
  })

  describe('the keys', () => {
    const VIEWS: AskView[] = ['ask', 'runs', 'activity', 'memory', 'usage', 'comments']
    it.each(VIEWS)('in %s change nothing on the canvas', async (name) => {
      await open()
      const list = isRightList(name)
      if (name === 'ask') await read()
      else await choose('agent')
      await set({
        runs: [aRun('needs_review')],
        comments: [comment('k', 'Warmer')],
        ...(list ? { rightList: { of: name, folded: false } } : { askView: name }),
      })
      await pickTitle('two')
      const before = await drawn()
      const inTab = () =>
        page.evaluate(
          () => !!document.activeElement?.closest('[data-right-column] :is([role="tabpanel"], [data-right-list])'),
        )
      /* each thing that Tab finds there, with every key that the canvas has a use for */
      await page.focus(list ? '[data-right-list]' : tab('agent'))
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
      await letGoOfKeyboard(page)
      expect(await drawn()).toEqual(before)
      await set({ askView: 'ask', rightList: null })
      expect(await chips()).toEqual(['Title'])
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
      await page.mouse.click(1440 - IN_COLUMN, 400)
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
      await press(page, '/', 'Meta')
      await page.keyboard.type('@')
      await page.waitForSelector('[data-ask-menu]')
      await press(page, 'Escape')
      await page.waitForSelector('[data-ask-menu]', { hidden: true })
      expect(await onField(page)).toBe(true)
      expect(await chips()).toEqual(['Title'])
      await press(page, 'Escape')
      expect(await onCanvas(page)).toBe(true)
      expect(await tabs(page)).toEqual(AGENT)
      expect(await chips()).toEqual(['Title'])
      expect(await drawn()).toEqual(before)
      await press(page, 'ArrowRight')
      await expect.poll(drawn).not.toEqual(before)
      await press(page, 'Escape')
      expect(await chips()).toEqual([])
      expect(await tabs(page)).toEqual(AGENT)
      /* the same from the tab itself, reached with the keys */
      await pickTitle('two')
      await page.focus(tab('agent'))
      await press(page, 'Escape')
      expect(await onCanvas(page)).toBe(true)
      expect(await chips()).toEqual(['Title'])
      /* pressed with the pointer, it left the keyboard to the canvas: Esc is the canvas's */
      await choose('settings')
      await choose('agent')
      expect(await chips()).toEqual(['Title'])
      await press(page, 'Escape')
      expect(await chips()).toEqual([])
    })

    it('Esc closes the models of a connection, then the menu of the model, then gives the canvas the keyboard', async () => {
      await open()
      await choose('agent')
      await pickTitle('two')
      await page.locator('[data-model-chip]').click()
      await page.waitForSelector('[data-model-menu]')
      await page.locator('[data-provider] [data-cell="main"]').click()
      await page.waitForSelector('[data-model-list]')
      /** What is open, where the keyboard is, and what is picked on the canvas. */
      const now = async () => ({
        open: await page.$$eval('[data-model-menu], [data-model-list]', (all) => all.length),
        keyboard: await page.evaluate(() => {
          const at = document.activeElement
          if (at === document.body) return 'the canvas'
          if (at?.closest('[data-model-list]')) return 'the models'
          return at?.closest('[data-model-menu]')
            ? 'the menu'
            : at?.matches('[data-model-chip]')
              ? 'its button'
              : 'lost'
        }),
        picked: [await held(), await chips()],
      })
      const picked = [['two'], ['Title']]
      expect(await now()).toEqual({ open: 2, keyboard: 'the models', picked })
      await press(page, 'Escape')
      expect(await now()).toEqual({ open: 1, keyboard: 'the menu', picked })
      await press(page, 'Escape')
      expect(await now()).toEqual({ open: 0, keyboard: 'its button', picked })
      await press(page, 'Escape')
      expect(await now()).toEqual({ open: 0, keyboard: 'the canvas', picked })
      expect(await tabs(page)).toEqual(AGENT)
      await press(page, 'Escape')
      expect(await now()).toEqual({ open: 0, keyboard: 'the canvas', picked: [[], []] })
    })

    /** What else opens from the tab: its view, the presses that open it, and how many layers there are then. */
    const OPENED: [string, AskView, string[], number][] = [
      ['Compare two models', 'ask', ['[data-model-chip]', '::-p-xpath(//button[contains(.,"Compare two models")])'], 1],
      ['the agents of the runs', 'runs', ['[data-run-agent]'], 1],
      ['who takes a run', 'runs', ['[data-run-row]', '[data-run-route]'], 1],
      ['a reference of Memory', 'memory', ['::-p-text(Moodboard)'], 1],
      ['a rule of Memory, then what deletes it', 'memory', ['::-p-text(Tone)', '[role="dialog"] ::-p-text(Delete)'], 2],
      /* the tab stays built under a list, with a button of the same words */
      ['a skill of Memory', 'memory', [`${view('memory')} ::-p-text(/onboarding)`], 1],
      [
        'a run of Usage, then what rolls it back',
        'usage',
        ['[title="Open the run"]', '::-p-text(Roll back this run)'],
        2,
      ],
    ]
    const LAYER =
      ':is([role="dialog"], [role="alertdialog"], [role="menu"]):not([inert] *, [inert], [data-state="closed"])'
    const layers = () => page.$$eval(LAYER, (all) => all.length)
    /** The layers under the last one stop hearing the pointer and the keys in the same render.
     *  The panels of the model menu, which are not modal, never stop hearing the pointer. */
    const settled = () =>
      page.$$eval(LAYER, (all) => {
        const hears = all.map((el) => (el as HTMLElement).style.pointerEvents)
        return !hears.some(Boolean) || hears.every((one, i) => (one === 'none') === i < all.length - 1)
      })

    it.each(OPENED)(
      'Esc closes %s, one at a time, and what is picked stays picked',
      async (_, name, presses, count) => {
        /* with no animation, a layer is gone at the press: nothing in it can stop the key any more */
        await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
        await open({ usage: USAGE })
        const made = { updatedAt: 1, updatedBy: 'Ann' }
        await page.evaluate((made) => {
          const { get, set } = window.canvasPageHarness
          const reference = { id: 'm', frameId: 'one', title: 'Moodboard', html: '', width: 4, height: 3 }
          set({
            canvas: {
              ...get().canvas!,
              guidelines: [{ name: 'tone', title: 'Tone', markdown: 'Warm', ...made }],
              skills: [{ name: 'onboarding', description: 'Three steps', body: 'Go', ...made }],
              references: [{ ...reference, pinnedBy: 'Ann', pinnedAt: 1 }],
            } as never,
          })
        }, made)
        await set({ runs: [aRun('queued', { id: 'r', kind: 'task', taskId: 't', chatMessageId: undefined } as never)] })
        await choose('agent')
        const list = isRightList(name)
        await set(list ? { rightList: { of: name, folded: false } } : { askView: name })
        await pickTitle('two')
        for (const selector of presses) await page.locator(selector).click()
        await expect.poll(layers).toBe(count)
        for (let left = count; left > 0; left--) {
          await expect.poll(settled).toBe(true)
          await nextFrames(page)
          await press(page, 'Escape')
          await expect.poll(layers).toBe(left - 1)
          expect(await held()).toEqual(['two'])
          if (list) expect(await seen(page, view(name))).toBe(true)
          else expect(await tabs(page)).toEqual(AGENT)
        }
      },
    )

    /* The doors are read in the page, so that a new row is tried the day it is there: each
       one that opens something, then each button of what it opened. */
    describe('Esc keeps what is picked behind', () => {
      /** The frame, and the element in it: some of the canvas's listeners let go of one alone. */
      const picked = () =>
        page.evaluate(() => {
          const { selectedIds, selectedElement } = window.canvasPageHarness.get()
          return [...selectedIds, selectedElement?.selector].join(' ')
        })
      /** Esc until nothing is open, and the name of the door if one of them let go of the
       *  frame. A window may take one for a list of its own first. */
      async function lostBy(door: string): Promise<string[]> {
        for (let presses = 0; (await layers()) > 0; presses++) {
          expect(presses, `${door} does not close`).toBeLessThan(5)
          await expect.poll(settled, { message: door }).toBe(true)
          await nextFrames(page)
          await press(page, 'Escape')
          if ((await picked()) !== `two ${TITLE}`) return [door]
        }
        return []
      }
      /** What is in the last layer that a person may press, and is not a way out of the canvas. */
      const buttons = () =>
        page.evaluate((layer) => {
          const last = [...document.querySelectorAll(layer)].at(-1)
          return [...(last?.querySelectorAll('button') ?? [])]
            .filter((el) => el.checkVisibility() && !el.disabled)
            .map((el) => el.getAttribute('aria-label') || el.textContent || '')
        }, LAYER)
      const pressButton = async (index: number) => {
        await page.evaluate(
          (layer, index) => {
            const last = [...document.querySelectorAll(layer)].at(-1)!
            const all = [...last.querySelectorAll('button')].filter((el) => el.checkVisibility() && !el.disabled)
            all[index]!.focus()
            all[index]!.click()
          },
          LAYER,
          index,
        )
        await nextFrames(page)
      }
      const start = async () => {
        while (await layers()) await press(page, 'Escape')
        await letGoOfKeyboard(page)
        await pickTitle('two')
        /* a row of the list of `/` puts the past conversations in the place of the field */
        await set({ askView: 'ask' })
        await page.focus(FIELD)
      }
      /** The door itself, then each button of what it opens. Says how many layers it was. */
      async function tryDoor(door: string, go: () => Promise<unknown>) {
        await start()
        await go()
        await nextFrames(page)
        const count = await layers()
        if (!count) return { count, lost: [] }
        const inside = await buttons()
        const lost = await lostBy(door)
        for (const [i, name] of inside.entries()) {
          await start()
          await go()
          await nextFrames(page)
          await pressButton(i)
          lost.push(...(await lostBy(`${door}, then ${name}`)))
        }
        return { count, lost }
      }
      const OPTION = '[data-ask-menu] [role="option"]'
      const prepared = async (answers: Record<string, unknown> = {}) => {
        /* a layer is gone at the press, and nothing in it can stop the key any more */
        await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
        await open({ answers })
        await page.evaluate(() => {
          const { get, set } = window.canvasPageHarness
          const skill = { name: 'onboarding', description: 'Three steps', body: 'Go', updatedAt: 1, updatedBy: 'Ann' }
          set({ canvas: { ...get().canvas!, skills: [skill] } as never })
          /* the chooser of the system is no layer of ours */
          HTMLInputElement.prototype.click = () => {}
        })
        await choose('agent')
      }

      it.each(['/', '@'])(
        'each row of the list of %s',
        async (sign) => {
          await prepared()
          const list = async () => {
            await page.focus(FIELD)
            await page.$eval(FIELD, (el) => (el as HTMLTextAreaElement).select())
            await page.keyboard.type(sign)
            await page.waitForSelector(OPTION)
          }
          await start()
          await list()
          const rows = await page.$$eval(OPTION, (all) => all.map((el) => el.textContent ?? ''))
          const opens: string[] = []
          const lost: string[] = []
          for (const name of rows) {
            const tried = await tryDoor(name, async () => {
              await list()
              /* by its name: a frame that was named already has left the list */
              const at = () => page.$eval(`${OPTION}[aria-selected="true"]`, (el) => el.textContent)
              for (let down = 0; down < rows.length && (await at()) !== name; down++) await press(page, 'ArrowDown')
              expect(await at()).toBe(name)
              await press(page, 'Enter')
            })
            if (tried.count) opens.push(name)
            lost.push(...tried.lost)
          }
          expect(rows.length).toBeGreaterThan(2)
          if (sign === '/') expect(opens.length, rows.join()).toBeGreaterThanOrEqual(2)
          expect(lost).toEqual([])
        },
        90_000,
      )

      it('each row of the menu of the model', async () => {
        await prepared()
        const { count, lost } = await tryDoor('the model', () => page.click('[data-model-chip]'))
        expect(count).toBe(1)
        expect(lost).toEqual([])
      }, 90_000)

      it('the window that says no task is left, brought by the server', async () => {
        await prepared({ '/agent-allowance': { limit: 3, used: 3, byoModel: false } })
        const { count, lost } = await tryDoor('no task left', async () => {
          await page.$eval(FIELD, (el) => (el as HTMLTextAreaElement).select())
          await page.keyboard.type('Warmer')
          await press(page, 'Enter')
          await page.waitForSelector(LAYER)
        })
        expect(count).toBe(1)
        expect(lost).toEqual([])
      }, 90_000)

      it('a guide, which has a listener of its own', async () => {
        await prepared()
        const guide = () => page.evaluate(() => window.canvasPageHarness.get().selectedGuideId)
        await set({ selectedGuideId: 'g' })
        await press(page, '/', 'Meta')
        await page.keyboard.type('/Connect')
        await press(page, 'Enter')
        await page.waitForSelector(LAYER)
        await press(page, 'Escape')
        expect([await layers(), await guide()]).toEqual([0, 'g'])
        /* the field has its keyboard back, and gives it to the canvas first */
        await expect.poll(() => page.$eval(FIELD, (el) => el === document.activeElement)).toBe(true)
        await press(page, 'Escape')
        expect([await page.evaluate(() => document.activeElement === document.body), await guide()]).toEqual([
          true,
          'g',
        ])
        await press(page, 'Escape')
        expect(await guide()).toBeNull()
      })

      it('but a tooltip has no keyboard, and Esc still lets go', async () => {
        await prepared()
        await start()
        await letGoOfKeyboard(page)
        await page.hover('[data-composer-send]')
        await page.waitForSelector('[role="tooltip"]')
        await press(page, 'Escape')
        await page.waitForSelector('[role="tooltip"]', { hidden: true })
        expect(await held()).toEqual([])
      })
    })

    it('Esc closes the menu of a comment, and what is picked stays picked', async () => {
      await open()
      await set({ comments: [comment('k', 'Warmer')] })
      await choose('agent')
      await set({ rightList: { of: 'comments', folded: false } })
      await pickTitle('two')
      await page.locator(`${view('comments')} ::-p-text(Warmer)`).click({ button: 'right' })
      await page.waitForSelector(MENU)
      await press(page, 'Escape')
      await page.waitForSelector(MENU, { hidden: true })
      expect(await held()).toEqual(['two'])
    })

    it('⌘Z in the field takes back its words, and once out of it the canvas’s last step', async () => {
      await open()
      await pickTitle('two')
      const before = await drawn()
      await press(page, 'ArrowRight')
      await expect.poll(drawn).not.toEqual(before)
      const moved = await drawn()
      const mod = await page.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))
      await press(page, '/', 'Meta')
      await page.keyboard.type('warmer')
      await press(page, 'z', mod)
      expect(await drawn()).toEqual(moved)
      await press(page, 'Escape')
      await press(page, 'z', mod)
      await expect.poll(drawn).toEqual(before)
    })
  })

  describe('its microphone', () => {
    beforeEach(() => installEar(page))
    const MIC = '[data-ask-mic]'
    const value = () => page.$eval(FIELD, (el) => (el as HTMLTextAreaElement).value)
    const pressed = () => page.$eval(MIC, (el) => el.getAttribute('aria-pressed') === 'true')
    const told = () => page.$eval('[data-dictation-status]', (el) => el.textContent)
    const draft = () => page.evaluate(() => window.canvasPageHarness.get().composerDrafts.c ?? '')
    const LEAVE: [string, () => Promise<unknown>][] = [
      ['the other tab', () => choose('settings')],
      ['the folded column', fold],
      ['a list', () => page.locator('[data-head-comments]').click()],
      ['⌘.', () => letGoOfKeyboard(page).then(() => press(page, '.', 'Meta'))],
    ]

    it.each(LEAVE)('stops with %s, before a word and after, and what was heard stays', async (_, leave) => {
      await open()
      await choose('agent')
      await page.locator(MIC).click()
      await nextFrames(page)
      expect(await listens(page)).toBe(true)
      await leave()
      expect(await listens(page)).toBe(false)
      const away = await tabs(page)
      /* words that come late are kept, and bring nothing back */
      await hear(page, 'late words')
      expect(await tabs(page)).toEqual(away)
      expect(await draft()).toBe('late words')

      await set({ uiHidden: false, rightList: null, rightColumnOpen: true, rightTab: 'agent' })
      await page.locator(MIC).click()
      await hear(page, 'and more')
      expect(await listens(page)).toBe(true)
      await leave()
      expect(await listens(page)).toBe(false)
      expect(await draft()).toBe('late words and more')
    })

    it('stands before Send, and writes among the words that one types', async () => {
      await open()
      await choose('agent')
      const [model, mic, send] = await page.$$eval(`${COLUMN} [data-ask-field] button`, (all) => {
        const at = all.findIndex((el) => el.matches('[data-ask-mic]'))
        return all.slice(at - 1, at + 2).map((el) => {
          const { left, right, width, height } = el.getBoundingClientRect()
          return { left, right, width, height, menu: el.getAttribute('aria-haspopup'), words: el.textContent }
        })
      })
      expect(model!.menu).not.toBeNull()
      expect(mic).toMatchObject({ width: 28, height: 28 })
      expect(mic!.left).toBeGreaterThanOrEqual(model!.right)
      expect(send!.left).toBeGreaterThanOrEqual(mic!.right)
      expect(send!.words).toBe('Send')

      await page.locator(FIELD).click()
      await page.keyboard.type('Please')
      expect(await told()).toBe('')
      await page.locator(MIC).click()
      await nextFrames(page)
      expect([await listens(page), await sessions(page)]).toEqual([true, 1])
      expect(await pressed()).toBe(true)
      expect(await told()).toBe('Listening')
      expect(await onField(page)).toBe(true)

      /* what one types meanwhile stays where it is, once, and so does the caret */
      await hear(page, 'make it')
      expect(await value()).toBe('Please make it')
      await page.keyboard.type(' now')
      await hear(page, 'make it blue')
      expect(await value()).toBe('Please make it blue now')
      await page.keyboard.type('!')
      expect(await value()).toBe('Please make it blue now!')
      await press(page, 'Home')
      await page.keyboard.type('Rui: ')
      await hear(page, 'make it blue again')
      expect(await value()).toBe('Rui: Please make it blue again now!')
      await page.keyboard.type('p')
      expect(await value()).toBe('Rui: pPlease make it blue again now!')

      await page.locator(MIC).click()
      await nextFrames(page)
      expect([await listens(page), await pressed()]).toEqual([false, false])
      expect(await told()).toBe('Dictation is off')

      /* a silence puts it back too */
      await page.locator(MIC).click()
      await nextFrames(page)
      expect(await pressed()).toBe(true)
      await fallSilent(page)
      expect(await pressed()).toBe(false)
    })

    it('sends what was said, and no late word lands in the empty field or in the next request', async () => {
      await open()
      await choose('agent')
      await page.locator(MIC).click()
      await hear(page, 'make it blue')
      await press(page, 'Enter')
      await expect.poll(value).toBe('')
      expect(await listens(page)).toBe(false)
      await hear(page, 'make it blue and wide')
      expect(await value()).toBe('')
      await page.keyboard.type('next')
      await hear(page, 'make it blue and wide')
      expect(await value()).toBe('next')
      await page.locator(MIC).click()
      await hear(page, 'one')
      expect(await value()).toBe('next one')
    })

    it('stops the microphone with whatever takes the place of the field, and keeps the words', async () => {
      await open()
      await choose('agent')
      const back = async () => {
        await page.locator(`${COLUMN} [data-ask-back]`).click()
        await page.waitForSelector(FIELD)
      }
      const [first, second] = [aRun('done', { id: 'r1', canvasId: 'c' }), aRun('done', { id: 'r2', canvasId: 'c' })]
      await set({ runs: [first, second] })
      const PLACES: [string, () => Promise<unknown>, () => Promise<unknown>][] = [
        ['the past conversations', () => page.locator(`${COLUMN} [data-ask-past]`).click(), back],
        ['Runs', () => page.locator(`${COLUMN} [data-ask-runs]`).click(), back],
        ['the activity', () => fromMore('Everything that happened'), back],
        ['Usage', () => fromMore('Usage'), () => page.locator(`${COLUMN} [data-column-close]`).click()],
        ['a role that reads', () => becomes('view'), () => becomes('edit')],
        [
          'a window of 900px',
          () => page.setViewport({ width: 900, height: 900 }),
          () => page.setViewport({ width: 1440, height: 900 }),
        ],
      ]
      let words = ''
      for (const [place, leave, comeBack] of PLACES) {
        await page.locator(MIC).click()
        await nextFrames(page)
        expect(await listens(page), place).toBe(true)
        await hear(page, 'more')
        words = words ? `${words} more` : 'more'
        await leave()
        await nextFrames(page)
        expect(await listens(page), place).toBe(false)
        expect(await draft(), place).toBe(words)
        await comeBack()
        await page.waitForSelector(MIC)
      }
      /* who only comments has a field with no microphone */
      await becomes('comment')
      await set({ readerColumnOpen: true, readerShows: 'agent' })
      expect(await seen(page, FIELD)).toBe(true)
      expect(await page.$(MIC)).toBeNull()
    })
  })

  describe('out of view', () => {
    const draft = () => page.$eval(FIELD, (el) => (el as HTMLTextAreaElement).value)

    it('keeps the words, the images and the model of the field, behind Design and a folded column', async () => {
      await open()
      await choose('agent')
      await page.locator(FIELD).click()
      await page.keyboard.type('half a thought')
      await dropImage()
      await page.waitForSelector(`${COLUMN} [data-ask-field] img`)
      const model = () => page.$eval(`${COLUMN} [data-ask-field]`, (el) => el.textContent)
      const before = await model()
      for (const leave of Object.values(FROM)) {
        await leave()
        await letGoOfKeyboard(page)
        await press(page, '/', 'Meta')
        expect(await draft()).toBe('half a thought')
        expect(await seen(page, `${COLUMN} [data-ask-field] img`)).toBe(true)
        expect(await model()).toBe(before)
      }
    })

    it('keeps the place in a thread behind Design and behind a list', async () => {
      await open()
      await read()
      const top = () => page.$eval(THREAD, (el) => el.parentElement!.scrollTop)
      await expect.poll(top).toBeGreaterThan(400)
      await page.mouse.move(1440 - IN_COLUMN, 400)
      await page.mouse.wheel({ deltaY: -300 })
      await nextFrames(page)
      const place = await top()
      await choose('settings')
      await choose('agent')
      expect(await top()).toBe(place)

      for (const _ of ['opens it', 'closes it']) await page.locator('[data-head-comments]').click()
      await shows(AGENT)
      expect(await top()).toBe(place)
    })

    it('tells a new answer: at the end of the thread, by "New messages" higher up, by a card anywhere else', async () => {
      await open()
      const lines = await read()
      await set({ runs: [aRun('needs_review', { title: 'Warmer hero', updatedAt: Date.now() } as never)] })
      expect(await page.$('[data-run-card]')).toBeNull()
      const under = () =>
        page.$eval(THREAD, ({ parentElement: at }) => Math.round(at!.scrollHeight - at!.scrollTop - at!.clientHeight))
      await expect.poll(under).toBe(0)
      let count = 0
      const answer = async () => {
        lines.unshift(told(`new${++count}`, `Fresh answer ${count}`, Date.now()))
        await set({ chat: [...lines] })
      }
      await choose('settings')
      expect(await seen(page, '[data-run-card]')).toBe(true)
      await answer()
      await choose('agent')
      await expect.poll(under).toBe(0)
      expect(await page.$('[data-run-card]')).toBeNull()

      await fold()
      await page.waitForSelector('[data-run-card]', { visible: true })
      await answer()
      await fold()
      await expect.poll(under).toBe(0)

      await page.mouse.move(1440 - IN_COLUMN, 400)
      await page.mouse.wheel({ deltaY: -500 })
      await expect.poll(under).toBeGreaterThan(300)
      await choose('settings')
      await answer()
      await choose('agent')
      expect(await under()).toBeGreaterThan(300)
      expect(await page.$eval('[data-ask-latest]', (el) => el.textContent)).toBe('New messages')
      await page.locator('[data-ask-latest]').click()
      await expect.poll(under).toBe(0)
    })
  })

  describe('Design out of view', () => {
    const X = `${COLUMN} input[aria-label="Width"]`

    it('take the value that was typed, as when the focus leaves the field, by a click and by a key', async () => {
      await open()
      const width = () => page.evaluate(() => window.canvasPageHarness.frames().find(({ id }) => id === 'two')!.width)
      const type = async (value: string) => {
        await page.locator(X).click()
        await page.$eval(X, (el) => (el as HTMLInputElement).select())
        await page.keyboard.type(value)
      }
      await choose('settings')
      await pick('two')
      await type('444')
      await choose('agent')
      await expect.poll(width).toBe(444)
      await choose('settings')
      expect(await page.$eval(X, (el) => (el as HTMLInputElement).value)).toBe('444')
      await type('455')
      await press(page, '/', 'Meta')
      await expect.poll(width).toBe(455)
      expect(await onField(page)).toBe(true)
    })

    it('keep their scroll and their open sections, and follow nothing until they are back', async () => {
      await open({ height: 500 })
      await choose('settings')
      await pickTitle('two')
      await page.waitForSelector(X)
      const body = `${COLUMN} [data-slot="panel-body"]`
      const place = () => page.$eval(body, (el) => el.scrollTop)
      await page.$eval(body, (el) => el.scrollTo(0, 120))
      expect(await place()).toBe(120)
      await choose('agent')
      /* an agent draws in the frame that is picked, line after line */
      const draws = (n: number) =>
        page.evaluate((n) => {
          const s = window.canvasPageHarness.get()
          const line = `<p data-doop-id="p${n}">Line ${n}</p></main>`
          const frames = s.canvas!.frames.map((f) =>
            f.id === 'two' ? { ...f, html: f.html.replace('</main>', line) } : f,
          ) as Frame[]
          window.canvasPageHarness.set({ canvas: { ...s.canvas!, frames } })
        }, n)
      const changes = await page.evaluateHandle((body) => {
        const seen = { count: 0 }
        new MutationObserver((all) => (seen.count += all.length)).observe(document.querySelector(body)!, {
          subtree: true,
          childList: true,
          characterData: true,
          attributes: true,
        })
        return seen
      }, body)
      for (let n = 0; n < 10; n++) await draws(n)
      await new Promise((done) => setTimeout(done, 400))
      expect(await changes.evaluate((seen) => seen.count)).toBe(0)
      await choose('settings')
      expect(await place()).toBe(120)
      expect(await tabs(page)).toEqual(DESIGN)
      /* what was picked meanwhile is what they show */
      await choose('agent')
      await pick('three')
      await choose('settings')
      expect(await page.$$eval(`${COLUMN} input`, (all) => all.some((el) => el.value === 'Three'))).toBe(true)
    })
  })

  /** An image let go over the tab, as a browser tells it. */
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
    await choose('agent')
    const sent: string[] = []
    page.on('request', (request) => {
      if (request.method() === 'POST') sent.push(new URL(request.url()).pathname)
    })
    await dropImage()
    await page.waitForSelector(`${COLUMN} [data-ask-field] img`)
    expect(await page.$$(`${COLUMN} [data-ask-field] img`)).toHaveLength(1)
    await new Promise((done) => setTimeout(done, 300))
    expect(await page.evaluate(() => window.canvasPageHarness.frames().length)).toBe(3)
    expect(sent.filter((path) => /frames|images|uploads/.test(path))).toEqual([])
  })

  describe('for somebody who can only read or comment', () => {
    const LINE = `${COLUMN} [data-ask-line]`
    const title = () => page.$eval(`${LINE} h2`, (el) => el.textContent)
    const cross = `${LINE} [data-column-close]`

    it('has no tabs, a name and a cross, and is folded the first time', async () => {
      await open({ storage: { 'doop:right-column': 'open' } })
      expect(await tabs(page)).toEqual(AGENT)
      await becomes('comment')
      expect(await page.$(COLUMN)).toBeNull()
      expect(await seen(page, '[data-right-toggle]')).toBe(true)
      const before = await places()
      await set({ comments: [comment('k', 'Warmer')], runs: [aRun('needs_review', { id: 'r' } as never)] })

      const DOORS: [string, () => Promise<unknown>, string][] = [
        ['Conversation in "…"', () => fromMore('Conversation'), 'Conversation'],
        ['Runs, under its name', () => toRunsAsReader(page), 'Runs'],
        ['/', () => press(page, '/'), 'Conversation'],
        ['⌘/', () => press(page, '/', 'Meta'), 'Conversation'],
      ]
      for (const [door, go, name] of DOORS) {
        for (const _ of ['once', 'twice']) {
          await letGoOfKeyboard(page)
          await go()
          await page.waitForSelector(COLUMN)
          await expect.poll(title, { message: door }).toBe(name)
        }
        expect(await page.$(`${COLUMN} [role="tablist"][aria-label="Right column"]`), door).toBeNull()
        const [head, column, close] = await Promise.all(
          ['[data-people-head]', COLUMN, cross].map((at) =>
            page.$eval(at, (el) => el.getBoundingClientRect().toJSON()),
          ),
        )
        expect(head.width).toBe(column.width)
        expect(close.top).toBe(head.bottom)
        expect(await places(), door).toEqual(before)
        await page.locator(cross).click()
        await page.waitForSelector(COLUMN, { hidden: true })
        expect(await onCanvas(page), door).toBe(true)
        expect(await places(), door).toEqual(before)
      }
      /* what an editor left is as it was */
      expect(await kept()).toBe('open')
    })

    it('closes with a key, which leaves the keyboard on the comments in the head', async () => {
      await open()
      await becomes('comment')
      await page.focus('[data-head-comments]')
      await press(page, 'Enter')
      await page.waitForSelector(COLUMN)
      await page.focus(cross)
      await press(page, 'Enter')
      await page.waitForSelector(COLUMN, { hidden: true })
      expect(await page.evaluate(() => document.activeElement?.hasAttribute('data-head-comments'))).toBe(true)
    })

    it('goes back from a run to the runs and to the conversation, and Esc closes nothing', async () => {
      await open()
      await becomes('comment')
      await set({ runs: [aRun('needs_review', { id: 'r', title: 'Warmer' } as never)] })
      await toRunsAsReader(page)
      await page.locator('[data-run-row]').click()
      await expect.poll(title).toBe('Run')
      expect(await seen(page, cross)).toBe(true)
      await page.locator('[data-run-back]').click()
      await expect.poll(title).toBe('Runs')
      await page.locator('[data-ask-back]').click()
      await expect.poll(title).toBe('Conversation')
      await press(page, 'Escape')
      expect(await page.$(COLUMN)).not.toBeNull()
      expect(await onCanvas(page)).toBe(true)
    })

    it('is ticked in the View menu, which closes it the second time', async () => {
      await open()
      await becomes('view')
      const item = await fromMainMenu('Ask')
      await item.click()
      await page.waitForSelector(COLUMN)
      expect(await title()).toBe('Conversation')
      expect(await page.$('[data-ask-field]')).toBeNull()
      const again = await fromMainMenu('Ask')
      expect(await again.evaluate((el) => el.getAttribute('aria-checked'))).toBe('true')
      await again.click()
      await page.waitForSelector(COLUMN, { hidden: true })
    })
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
      await page.keyboard.press('Escape')
      await page.waitForSelector('[role="dialog"]', { hidden: true })
      await fromMore('Memory')
      await entered(page, '[role="dialog"]')
      expect(await seen(page, '[role="dialog"] [data-ask-view="memory"]')).toBe(true)
      expect(await kept()).toBeNull()
    })

    it('leaves "/" without effect for somebody who can only comment, and the row of L its name', async () => {
      await open({ width })
      await page.locator('[data-editor-more]').click()
      await page.waitForSelector(`::-p-xpath(//*[starts-with(@role,"menuitem")][.//*[.="Layers"]])`)
      await press(page, 'Escape')
      await page.waitForSelector(MENU, { hidden: true })
      await becomes('comment')
      await letGoOfKeyboard(page)
      for (const held of [[], ['Meta']] as KeyInput[][]) await press(page, '/', ...held)
      expect(await page.$('[role="dialog"]')).toBeNull()
    })

    it('says by a notice that Adapt was sent, and opens nothing', async () => {
      await adapt(width)
      await page.waitForSelector('[data-slot="toast"] ::-p-text(Sent to Ask)')
      expect(await page.$('[role="dialog"] [data-ask-field]')).toBeNull()
      expect(await kept()).toBeNull()
    })
  })

  it('loses no word across 900px, and no sheet opens by itself', async () => {
    await open()
    await press(page, '/', 'Meta')
    await page.keyboard.type('half a thought')
    await page.setViewport({ width: 800, height: 900 })
    await page.waitForSelector(COLUMN, { hidden: true })
    await nextFrames(page)
    expect(await page.$('[role="dialog"]')).toBeNull()
    await page.locator('[data-ask]').click()
    const words = () => page.$eval('[data-ask-field] textarea', (el) => (el as HTMLTextAreaElement).value)
    await page.waitForSelector('[role="dialog"] [data-ask-field]')
    expect(await words()).toBe('half a thought')
    await page.setViewport({ width: 1440, height: 900 })
    await page.waitForSelector(FIELD)
    expect(await words()).toBe('half a thought')
    expect(await page.$('[role="dialog"]')).toBeNull()
    await page.setViewport({ width: 800, height: 900 })
    await page.waitForSelector(COLUMN, { hidden: true })
    await nextFrames(page)
    expect(await page.$('[role="dialog"]')).toBeNull()
  })
})
