import { beforeEach, describe, expect, it } from 'vitest'
import type { KeyInput, Page } from 'puppeteer-core'
import type { ElementComment, Frame } from '../shared/types'
import { findBrowserPath } from '../server/screenshot'
import { nextFrames, pagePerTest } from './browser'
import { canvasFrame } from './canvasPageFixture'
import { boxOf, COMMENTS, FLOATING, HEAD, headOf, thread } from './rightHeadRig'

/* The comments, Memory and Usage in the column at the right, in the place of its two
   tabs (DIA-99): what the column shows after each thing that can happen, row by row, for
   somebody who can edit and for somebody who cannot. What the app makes and picks by
   itself needs a server: tests/agentTabRolesBrowser.test.ts. */

const COLUMN = '[data-right-column]'
const LIST = '[data-right-list]'
const FOLD = `${HEAD} [data-right-toggle]`
const CROSS = `${COLUMN} [data-column-close]`
const REPLY = `${LIST} input[aria-label^="Reply"]`
const MENU = '[role="menu"]'
const HTML =
  '<body style="margin:0"><h1 data-doop-id="h" style="margin:0;height:200px">Title</h1><p data-doop-id="p">Words</p></body>'
const FRAMES: Frame[] = [
  { ...canvasFrame({ id: 'one', name: 'One', x: 0, y: 0, width: 600, height: 500 }), html: HTML },
  { ...canvasFrame({ id: 'two', name: 'Two', x: 700, y: 0, width: 400, height: 700 }), html: HTML },
  { ...canvasFrame({ id: 'three', name: 'Three', x: 1200, y: 0, width: 400, height: 500 }), html: HTML },
]
/* where they are at 36%, between the two columns, and a point that is on none of them */
const ONE = { x: 500, y: 330 }
const EMPTY = { x: 340, y: 560 }
const RULE = { name: 'brand', title: 'Brand', markdown: 'Yellow once.', updatedAt: 1, updatedBy: 'Ann' }
const NOTES = [
  thread(0, { pageId: undefined, frameId: 'one', x: 20, y: 20, text: 'Warmer' }),
  thread(4, { text: 'On the canvas' }),
  thread(1, { resolvedAt: 2, text: 'Settled' }),
] as ElementComment[]

type Role = 'edit' | 'comment' | 'view'
type Shown = 'comments' | 'memory' | 'usage' | 'agent' | 'page' | 'frame' | 'frames' | 'element' | 'folded'
type Row = [what: string, does: () => Promise<unknown>, after: Shown]

describe.skipIf(!findBrowserPath())('a list in the right column', { timeout: 60_000 }, () => {
  const pages = pagePerTest()
  let page: Page
  let head: ReturnType<typeof headOf>

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(8_000)
    head = headOf(page)
    await page.evaluateOnNewDocument(() => {
      const send = window.fetch
      const none = { canvasId: 'c', runs: [], total: {}, members: [], agents: [] }
      window.fetch = (input, init) =>
        String(input).endsWith('/canvases/c/usage') ? Promise.resolve(Response.json(none)) : send(input, init)
    })
  })

  async function open(role: Role = 'edit', { width = 1440, storage = {} as Record<string, string> } = {}) {
    await head.open({ width, storage, frames: FRAMES })
    await head.canvas({ role, guidelines: [RULE] }, FRAMES)
    await head.set({ comments: NOTES })
  }
  const shown = () =>
    page.evaluate(() => {
      const column = document.querySelector('[data-right-column]')
      return column?.checkVisibility() ? column.getAttribute('data-right-column') : 'folded'
    })
  const shows = (what: Shown, message = '') => expect.poll(shown, { message, timeout: 4_000 }).toBe(what)
  const picked = () => page.evaluate(() => window.canvasPageHarness.get().selectedIds)
  const row = (name: string) => `::-p-xpath(//*[starts-with(@role,"menuitem")][.//*[starts-with(.,"${name}")]])`
  async function press(key: KeyInput, ...held: KeyInput[]) {
    for (const one of held) await page.keyboard.down(one)
    await page.keyboard.press(key)
    for (const one of held) await page.keyboard.up(one)
    await nextFrames(page)
  }
  async function fromMore(name: string) {
    await page.locator('[data-editor-more]').click()
    await page.locator(row(name)).click()
    await page.waitForSelector(MENU, { hidden: true })
    await nextFrames(page)
  }
  const becomes = async (role: Role) => {
    await page.evaluate((role) => window.canvasPageHarness.get().setRole(role), role)
    await nextFrames(page)
  }
  const name = (frame: string) => `::-p-xpath(//*[@data-frame-name][contains(.,"${frame}")])`
  const layer = (frame: string) => `[data-row-key="${frame}"]`
  /** A press, some steps of the pointer, and what the column showed before it was let go. */
  async function drag(from: { x: number; y: number }, ...through: { x: number; y: number }[]) {
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    for (const at of through) await page.mouse.move(at.x, at.y, { steps: 6 })
    await nextFrames(page)
    const held = await shown()
    await page.mouse.up()
    await nextFrames(page)
    return held
  }
  /** Nothing picked, the tab Settings, no list: where each row starts from. */
  async function start(state: Record<string, unknown> = {}) {
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    /* a flight of the camera, as N starts one, would move the view that is set below */
    await head.set({ flyTo: null })
    await head.set({
      canvas: await page.evaluate(
        (frames) => ({ ...window.canvasPageHarness.get().canvas!, frames }) as never,
        FRAMES as never,
      ),
      ...{ rightList: null, rightColumnOpen: true, rightTab: 'settings', tool: 'select' },
      ...{ selectedId: null, selectedIds: [], selectedElement: null, extraSelectors: [] },
      ...{ viewport: { x: 400, y: 200, zoom: 0.36 }, ...state },
    })
  }
  async function walk(rows: Row[], from: () => Promise<unknown>) {
    for (const [what, does, after] of rows) {
      await from()
      await does()
      await nextFrames(page)
      await shows(after, what)
    }
  }

  /* ---- somebody who can edit ---- */

  describe('of an editor', () => {
    const comments = async () => {
      await start()
      await page.click(COMMENTS)
      await shows('comments')
    }

    it('takes the place of the tabs and gives it back, whatever opened it and whatever was there', async () => {
      await open()
      const DOORS: [string, () => Promise<unknown>, 'comments' | 'memory' | 'usage', string][] = [
        ['the button of the head', () => page.click(COMMENTS), 'comments', 'Comments'],
        ['Comments in "…"', () => fromMore('Comments'), 'comments', 'Comments'],
        ['Memory in "…"', () => fromMore('Memory'), 'memory', 'Memory'],
        ['Usage in "…"', () => fromMore('Usage'), 'usage', 'Usage'],
      ]
      const BEFORE: [Record<string, unknown>, Shown][] = [
        [{}, 'page'],
        [{ rightTab: 'agent' }, 'agent'],
        [{ rightColumnOpen: false }, 'folded'],
      ]
      for (const [door, go, list, title] of DOORS)
        for (const [state, before] of BEFORE) {
          await start(state)
          await shows(before, door)
          const kept = await page.evaluate(() => JSON.stringify(localStorage))
          await go()
          await shows(list, `${door}, over ${before}`)
          const said = await page.$eval(COLUMN, (el) => ({
            name: el.querySelector('[data-ask-line] h2')?.textContent,
            tabs: [...el.querySelectorAll('[role="tablist"]')].filter((one) => one.checkVisibility()).length,
            back: el.querySelectorAll('[data-right-list] [data-ask-back]').length,
            lists: el.querySelectorAll('[data-right-list]').length,
          }))
          expect(said, door).toEqual({ name: title, tabs: 0, back: 0, lists: 1 })
          /* its line is where the two tabs were, right under the head */
          expect((await boxOf(page, CROSS)).top).toBeGreaterThanOrEqual((await boxOf(page, HEAD)).bottom)
          await page.click(CROSS)
          await shows(before, `the cross, after ${door}`)
          expect(await page.evaluate(() => JSON.stringify(localStorage))).toBe(kept)
        }
      /* one at a time, and the cross of the second is not the way to the first */
      await comments()
      await fromMore('Memory')
      await shows('memory')
      await page.click(CROSS)
      await shows('page')
    })

    it('gives its place to what one picks on the canvas, once the pointer is up', async () => {
      await open()
      const box = (...through: { x: number; y: number }[]) => drag({ x: 330, y: 620 }, ...through)
      const whileHeld: Record<string, string | null> = {}
      const held = async (what: string, does: Promise<string | null>) => (whileHeld[what] = await does)
      const rows: Row[] = [
        ['a click on a frame', () => page.click(name('One')), 'frame'],
        ['a frame dragged at once', () => held('drag', drag(ONE, { x: 520, y: 350 })), 'frame'],
        ['a box over one frame', () => held('box', box({ x: 560, y: 300 })), 'frame'],
        ['a box over three', () => held('three', box({ x: 560, y: 300 }, { x: 1050, y: 190 })), 'comments'],
        ['a click on the empty canvas', () => page.mouse.click(EMPTY.x, EMPTY.y), 'comments'],
        [
          'several frames with ⇧',
          async () => {
            await head.set({ selectedId: 'one', selectedIds: ['one'] })
            await page.keyboard.down('Shift')
            await page.click(name('Two'))
            await page.keyboard.up('Shift')
          },
          'comments',
        ],
        ['⌘A', () => press('a', 'Meta'), 'comments'],
        [
          '⇧ that leaves one of them',
          async () => {
            await head.set({ selectedId: 'one', selectedIds: ['one', 'two'] })
            await page.keyboard.down('Shift')
            await page.click(name('Two'))
            await page.keyboard.up('Shift')
          },
          'frame',
        ],
        [
          'what is picked already, moved',
          async () => {
            await head.set({ selectedId: 'one', selectedIds: ['one'] })
            await drag(ONE, { x: 520, y: 350 })
          },
          'comments',
        ],
        [
          'a click on what is picked already',
          async () => {
            await head.set({ selectedId: 'one', selectedIds: ['one'] })
            await shows('comments')
            await page.click(name('One'))
          },
          'frame',
        ],
        [
          'Esc, which lets go of what is picked',
          async () => {
            await head.set({ selectedId: 'one', selectedIds: ['one'] })
            await press('Escape')
            expect(await picked()).toEqual([])
          },
          'comments',
        ],
        ['the next frame with N', () => press('n'), 'frame'],
        [
          'a right click, once its menu is closed',
          async () => {
            await page.mouse.click(ONE.x, ONE.y, { button: 'right' })
            await page.waitForSelector(MENU)
            await nextFrames(page)
            expect(await shown()).toBe('comments')
            await press('Escape')
            await page.waitForSelector(MENU, { hidden: true })
          },
          'frame',
        ],
        [
          'a right click whose menu took the frame away',
          async () => {
            await page.mouse.click(ONE.x, ONE.y, { button: 'right' })
            await page.waitForSelector(MENU)
            await head.canvas({ guidelines: [RULE] }, FRAMES.slice(1))
            await press('Escape')
            await page.waitForSelector(MENU, { hidden: true })
          },
          'comments',
        ],
        [
          'a comment left on a frame',
          async () => {
            await press('c')
            await page.mouse.click(ONE.x, ONE.y)
            await page.waitForSelector('[data-comment-ui] textarea')
            await shows('comments')
            await press('Escape')
          },
          'comments',
        ],
        [
          'a pin of the canvas',
          () =>
            page.$eval('[data-comment-ui] > [data-who] button, [data-comment-ui] > [data-who]', (el) =>
              (el as HTMLElement).click(),
            ),
          'comments',
        ],
      ]
      await walk(rows, comments)
      expect(whileHeld).toEqual({ drag: 'comments', box: 'comments', three: 'comments' })
    })

    it('gives its place to an element, and to what one walks to in Layers', async () => {
      await open()
      const inLayers = async () => {
        await head.set({ selectedId: 'one', selectedIds: ['one'] })
        await page.focus('[data-layers-panel] [role="tree"]')
      }
      await walk(
        [
          [
            'an element',
            async () => {
              await head.set({ selectedId: 'one', selectedIds: ['one'] })
              await page.mouse.click(430, 225)
            },
            'element',
          ],
          ['a click in Layers', () => page.click(layer('two')), 'frame'],
          ['a click in Layers on what is picked', () => inLayers().then(() => page.click(layer('one'))), 'frame'],
          ['the first ↓', () => inLayers().then(() => press('ArrowDown')), 'element'],
          [
            'a right click in Layers',
            async () => {
              await page.click(layer('two'), { button: 'right' })
              await page.waitForSelector(MENU)
              expect(await shown()).toBe('comments')
              await press('Escape')
              await page.waitForSelector(MENU, { hidden: true })
            },
            'frame',
          ],
          [
            'the name of the page, which lets go',
            async () => {
              await head.set({ selectedId: 'one', selectedIds: ['one'] })
              await page.click('[data-page-id="c:page1"] > button')
              expect(await picked()).toEqual([])
            },
            'comments',
          ],
        ],
        comments,
      )
    })

    it('goes to a comment without closing, also when that picks its frame', async () => {
      await open()
      await comments()
      await page.click(`${LIST} [role="button"][title*="One"]`)
      await expect.poll(picked).toEqual(['one'])
      await shows('comments')
      /* the camera is on its way there */
      await page.evaluate(() => window.canvasPageHarness.settled())
      await page.click(name('One'))
      await shows('frame')
    })

    it('stays through what others do, and what is not a pick', async () => {
      await open()
      const rows: Row[] = [
        [
          'an agent and a person at work',
          async () => {
            const more = canvasFrame({ id: 'new', name: 'New', x: 0, y: 900, width: 300, height: 200 })
            await head.canvas({ guidelines: [RULE] }, [...FRAMES, more])
            await head.set({
              presences: { r: { clientId: 'r', name: 'Rui', kind: 'user', color: '', frameId: 'one' } },
            })
          },
          'comments',
        ],
        [
          'the frame that is picked, taken away by somebody else',
          async () => {
            await head.set({ selectedId: 'one', selectedIds: ['one'] })
            await head.canvas({ guidelines: [RULE] }, FRAMES.slice(1))
          },
          'comments',
        ],
        [
          '⌘. and back, with a pick in between',
          async () => {
            await press('.', 'Meta')
            expect(await shown()).toBe('folded')
            await page.mouse.click(ONE.x, ONE.y)
            await expect.poll(picked).toEqual(['one'])
            await press('.', 'Meta')
          },
          'comments',
        ],
        [
          'the button of the column, twice, with a pick in between',
          async () => {
            await page.click(FOLD)
            await shows('folded')
            await page.click(name('One'))
            await shows('folded')
            expect(await page.evaluate(() => localStorage.getItem('doop:right-column'))).not.toBe('closed')
            await page.click(FOLD)
          },
          'comments',
        ],
        [
          'a small window and back',
          async () => {
            await page.setViewport({ width: 800, height: 900 })
            await shows('folded')
            await page.setViewport({ width: 1440, height: 900 })
            await page.waitForSelector(COLUMN)
          },
          'comments',
        ],
        [
          'the role that goes and comes back',
          async () => {
            await fromMore('Memory')
            await becomes('view')
            expect(await shown()).toBe('folded')
            expect(await page.$(LIST)).toBeNull()
            await becomes('edit')
          },
          'memory',
        ],
        ['the button of the head, a second time', () => page.click(COMMENTS), 'page'],
        ['"Page settings"', () => fromMore('Page settings'), 'page'],
        ['⌘/', () => press('/', 'Meta'), 'agent'],
        [
          'Prototype mode with an element picked',
          async () => {
            const selector = 'body:nth-of-type(1) > h1:nth-of-type(1)'
            await head.set({ selectedId: 'one', selectedIds: ['one'], selectedElement: { frameId: 'one', selector } })
            await fromMore('Prototype mode')
          },
          'element',
        ],
      ]
      await walk(rows, comments)
      await comments()
      await page.reload()
      await page.waitForSelector(COLUMN)
      /* a list is forgotten, the tab is not */
      await page.evaluate((frames) => window.canvasPageHarness.seed(frames), FRAMES)
      await shows('page')
    })

    it('keeps what was typed and chosen, and forgets it once sent away', async () => {
      await open()
      await comments()
      await page.locator(REPLY).fill('In the')
      await page.click(name('One'))
      await shows('frame')
      await page.click(COMMENTS)
      const value = (selector: string) => page.$eval(selector, (el) => (el as HTMLInputElement).value)
      expect(await value(REPLY)).toBe('In the')
      const resolved = `${LIST} [role="group"] button:nth-child(2)`
      await page.click(resolved)
      await page.click(CROSS)
      await page.click(COMMENTS)
      expect(await page.$eval(resolved, (el) => el.getAttribute('aria-pressed'))).toBe('true')

      /* a rule being written, and ⌘/ pressed in the middle of it */
      await fromMore('Memory')
      const rule = `${LIST} ::-p-text(Yellow once.)`
      const words = '[role="dialog"] textarea'
      const edit = '[role="dialog"] ::-p-xpath(.//button[.="Edit"])'
      await page.locator(rule).click()
      await page.locator(edit).click()
      await page.locator(words).fill('Yellow twice.')
      await press('/', 'Meta')
      await shows('agent')
      await page.waitForSelector('[role="dialog"]', { hidden: true })
      await fromMore('Memory')
      await page.locator(rule).click()
      await page.waitForSelector(words)
      expect(await value(words)).toBe('Yellow twice.')
      await page.locator('[role="dialog"] ::-p-xpath(.//button[.="Cancel"])').click()
      await page.waitForSelector(words, { hidden: true })
      await page.locator(edit).click()
      expect(await value(words)).toBe('Yellow once.')
    })

    it('takes the keyboard from a key, and its cross gives it back', async () => {
      await open()
      await start()
      const on = (selector: string) => page.evaluate((s) => !!document.activeElement?.matches(s), selector)
      for (const [door, opens] of [
        [COMMENTS, () => press('Enter')],
        [
          '[data-editor-more]',
          async () => {
            await press('Enter')
            await page.waitForSelector(MENU)
            await page.focus(row('Comments'))
            await press('Enter')
            await page.waitForSelector(MENU, { hidden: true })
          },
        ],
      ] as const) {
        await page.focus(door)
        await opens()
        await shows('comments')
        await expect.poll(() => on(LIST), { message: door }).toBe(true)
        await page.focus(CROSS)
        await press('Enter')
        await shows('page', `${door} ${JSON.stringify(await picked())}`)
        expect(await on(door), door).toBe(true)
      }
      /* after a pointer it is the canvas that has it */
      await page.click(COMMENTS)
      await page.click(CROSS)
      expect(await on('body')).toBe(true)
    })

    it('keeps its keys from the canvas, and Esc for itself first', async () => {
      await open()
      await comments()
      await head.set({ selectedId: 'one', selectedIds: ['one'] })
      const frames = () => page.evaluate(() => window.canvasPageHarness.frames().map(({ id, x, y }) => [id, x, y]))
      const before = await frames()
      const onCanvas = () => page.evaluate(() => document.activeElement === document.body)
      await page.focus(LIST)
      for (const key of ['Backspace', 'Delete', 'ArrowRight', 'ArrowDown'] as const) await press(key)
      expect(await frames()).toEqual(before)
      await page.click(REPLY)
      await page.keyboard.type('Yes')
      await press('Escape')
      expect(await onCanvas()).toBe(true)
      expect(await picked()).toEqual(['one'])
      await page.focus(`${LIST} [role="group"] button`)
      await press('Escape')
      expect(await onCanvas()).toBe(true)
      expect(await picked()).toEqual(['one'])
      await press('Escape')
      expect(await picked()).toEqual([])
      await shows('comments')
    })
  })

  /* ---- somebody who cannot ---- */

  describe('of a reader', () => {
    const reader = () => page.evaluate(() => localStorage.getItem('doop:reader-column'))

    it.each(['comment', 'view'] as const)('is the comments, for "%s", and stays until it is folded', async (role) => {
      await open(role, { storage: { 'doop:right-column': 'open', 'doop:right-tab': 'agent' } })
      expect(await shown()).toBe('folded')
      expect(await reader()).toBeNull()
      const kept = () =>
        page.evaluate(() => [localStorage.getItem('doop:right-column'), localStorage.getItem('doop:right-tab')])
      const editors = await kept()
      /* the first time its button opens on the comments */
      await page.click(FOLD)
      await shows('comments')
      expect(await page.$$(`${COLUMN} [role="tablist"], ${LIST} [data-ask-back]`)).toHaveLength(0)
      await page.locator('[data-editor-more]').click()
      await page.waitForSelector(row('Comments'))
      for (const not of ['Memory', 'Usage']) expect(await page.$(row(not)), not).toBeNull()
      await press('Escape')
      await page.waitForSelector(MENU, { hidden: true })

      const comments = async () => {
        if ((await shown()) !== 'comments') await page.click(COMMENTS)
        await shows('comments')
      }
      await walk(
        [
          ['a click on a frame', () => page.click(name('One')), 'comments'],
          ['a click on it again', () => page.click(name('One')), 'comments'],
          ['a click in Layers', () => page.click(layer('two')), 'comments'],
          ['a click on the empty canvas', () => page.mouse.click(EMPTY.x, EMPTY.y), 'comments'],
          ['a comment of the list', () => page.click(`${LIST} [role="button"][title*="One"]`), 'comments'],
          ['⌘. and back', () => press('.', 'Meta').then(() => press('.', 'Meta')), 'comments'],
          ['the cross', () => page.click(CROSS), 'folded'],
          ['the button of the head', () => page.click(COMMENTS), 'folded'],
          ['the button of the column', () => page.click(FOLD), 'folded'],
          ['that button twice', () => page.click(FOLD).then(() => page.click(FOLD)), 'comments'],
          ['Runs in "…"', () => fromMore('Runs'), 'agent'],
          [
            'Runs, folded and opened',
            () => fromMore('Runs').then(() => page.click(FOLD).then(() => page.click(FOLD))),
            'agent',
          ],
          ['Runs, and its cross', () => fromMore('Runs').then(() => page.click(CROSS)), 'folded'],
          [
            'a small window and back',
            async () => {
              await page.setViewport({ width: 800, height: 900 })
              await shows('folded')
              await page.setViewport({ width: 1440, height: 900 })
              await page.waitForSelector(COLUMN)
            },
            'comments',
          ],
          ['the role of an editor and back', () => becomes('edit').then(() => becomes(role)), 'comments'],
        ],
        comments,
      )
      /* its own choice, which touches nothing of an editor's */
      expect(await reader()).toBe('open')
      expect(await kept()).toEqual(editors)
      await fromMore('Runs')
      const reload = async () => {
        await page.reload()
        await page.waitForSelector('[data-editor-bar]')
        await page.evaluate((frames) => window.canvasPageHarness.seed(frames), FRAMES)
        await becomes(role)
      }
      await reload()
      await shows('comments')
      await page.click(FOLD)
      await reload()
      await shows('folded')
    })

    it('has nothing of Memory, nor its suggestion, nor what was saved there', async () => {
      await open('comment')
      const said = {
        proposals: [
          { id: 'p', guideName: 'brand', rule: 'Yellow', rationale: '', basedOn: [], at: 1, status: 'pending' },
        ],
        decisions: [{ id: 'd', by: 'Ann', text: 'Yellow once', source: 'chat', at: Date.now() + 60_000 }],
      }
      await head.set(said)
      await nextFrames(page)
      const told = () => page.evaluate(() => /Memory suggestion|Saved to Memory/.test(document.body.innerText))
      expect(await told()).toBe(false)
      await becomes('edit')
      await expect.poll(told).toBe(true)
    })

    it('is not there for a guest, nor its button, nor its key', async () => {
      await head.open({ guest: true, storage: { 'doop:reader-column': 'open' }, frames: FRAMES })
      await head.canvas({ role: 'view' }, FRAMES)
      expect(await page.$(`${COLUMN}, ${FOLD}, ${COMMENTS}`)).toBeNull()
      expect(await reader()).toBe('open')
    })
  })

  it.each([
    [1440, {}],
    [901, {}],
    [1440, FLOATING],
    [901, { ...FLOATING, 'doop:rulers': '1' }],
  ])('moves nothing on the canvas at %i, whoever opens it', async (width, storage) => {
    await open('edit', { width, storage: { ...storage, 'doop:right-column': 'closed' } as Record<string, string> })
    const places = () =>
      page.$$eval('[data-frame-surface]', (all) =>
        all.map((el) => {
          const { x, y, width, height } = el.getBoundingClientRect()
          return [x, y, width, height]
        }),
      )
    const middle = async () => {
      const { left, right } = await boxOf(page, '[data-editor-bar]')
      return (left + right) / 2
    }
    const before = await places()
    const bars: number[] = []
    for (const role of ['edit', 'comment'] as const) {
      await becomes(role)
      for (const step of ['comments', 'folded'] as const) {
        await page.click(COMMENTS)
        await shows(step)
        expect(await places(), `${role}, ${step}`).toEqual(before)
        if (step === 'comments') {
          bars.push(await middle())
          expect((await boxOf(page, COLUMN)).right).toBeLessThanOrEqual(width)
        }
      }
    }
    /* the bar makes the same room for both */
    expect(Math.abs(bars[0]! - bars[1]!)).toBeLessThan(1)
  })
})
