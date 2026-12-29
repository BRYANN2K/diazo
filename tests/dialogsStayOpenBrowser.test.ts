import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import type { DesignToken } from '../shared/designTokens'
import type { Canvas, Frame } from '../shared/types'
import { findBrowserPath } from '../server/screenshot'
import { answerOf, CARDS, MEMORY, theCanvas } from './agentStates'
import { nextFrames, pagePerTest } from './browser'
import { canvasFrame, prepareCanvasPage, showCanvasPage } from './canvasPageFixture'
import { EditorRig, type EditorPerson } from './editorRig'
import type { Client } from './harness'

/* At 900px a column becomes a sheet, or the other way round. A dialog opened from
   it stays the same dialog (src/components/ui/keeps-dialogs.tsx), in the page of the canvas,
   in a window that is really resized. */

const WIDE = 1200
const NARROW = 800
const DIALOG = '[role="dialog"][data-slot="modal"], [role="alertdialog"]'
const COLUMNS = '[data-layers-panel], [data-right-column], [data-slot="motion-timeline"]'
const SHEET = '[data-slot="sheet-content"]'

const goTo = async (page: Page, width: number) => {
  await page.setViewport({ width, height: 800 })
  await nextFrames(page)
}
/** Marks the dialogs that are open, once they have come in. Counts the animations that start
 *  from now on, and the sheets that are built, were it for one frame. */
const mark = (page: Page) =>
  page.evaluate(async (dialog) => {
    const held = [...document.querySelectorAll(dialog)]
    await Promise.all(held.flatMap((one) => one.getAnimations().map((animation) => animation.finished)))
    await new Promise((painted) => requestAnimationFrame(() => requestAnimationFrame(painted)))
    const seen = { held, started: 0, sheets: 0 }
    for (const one of held)
      one.addEventListener('animationstart', (e) => {
        if (e.target === one) seen.started += 1
      })
    new MutationObserver((changes) => {
      for (const one of changes.flatMap(({ addedNodes }) => [...addedNodes]))
        if (one instanceof Element && one.matches('[data-slot="sheet-content"]')) seen.sheets += 1
    }).observe(document.body, { childList: true, subtree: true })
    Object.assign(window, { seen })
    return held.length
  }, DIALOG)
/** They are the same nodes, in view, with the keyboard, nothing played again and no new sheet. */
const STAYS = { same: true, keyboard: true, started: 0, sheets: 0 }
const still = (page: Page) =>
  page.evaluate((dialog) => {
    const { held, ...counted } = (window as unknown as { seen: { held: Element[]; started: number; sheets: number } })
      .seen
    const now = [...document.querySelectorAll(dialog)]
    return {
      same: held.length === now.length && held.every((one, at) => one === now[at] && one.checkVisibility()),
      keyboard: held.some((one) => one.contains(document.activeElement)),
      ...counted,
    }
  }, DIALOG)
const inView = (page: Page, selector: string) =>
  page.$$eval(selector, (all) => all.filter((one) => one.checkVisibility({ visibilityProperty: true })).length)
const built = (page: Page, selector: string) => page.$$eval(selector, (all) => all.length)
const onPage = (page: Page) => page.evaluate(() => document.activeElement === document.body)
const button = (words: string) => `::-p-xpath(//button[normalize-space(.)="${words}" or @aria-label="${words}"])`
const row = (words: string) =>
  `::-p-xpath(//*[starts-with(@role,"menuitem")][starts-with(normalize-space(.),"${words}")])`
/** the last dialog that opened has it */
const inDialog = (words: string) =>
  `::-p-xpath((//*[@role="alertdialog" or @data-slot="modal"])[last()]//button[normalize-space(.)="${words}" or @aria-label="${words}"])`

describe.skipIf(!findBrowserPath())('a dialog opened from a column', { timeout: 60_000 }, () => {
  const pages = pagePerTest()
  let page: Page

  const HTML =
    '<body style="margin:0"><section data-doop-id="block" data-doop-ref="hero" data-doop-ref-lib="lib" data-doop-ref-rev="1"><h1 data-doop-id="title">Title</h1></section></body>'
  const FRAMES: Frame[] = [
    { ...canvasFrame({ id: 'f1', name: 'One', x: 0, y: 0, width: 600, height: 400 }), html: HTML },
  ]
  const TOKEN: DesignToken = { name: '--ink', type: 'color', value: '#111', order: 1, updatedAt: 0, updatedBy: 'Ann' }
  const FILM = { id: 'film', canvasId: 'c', pageId: 'c:page1', name: 'Film', width: 1280, height: 720, fps: 30 }
  const COMPONENT = {
    ...{ id: 'k', name: 'Pill', description: '', template: '<b>Pill</b>', css: '', rawCss: '', head: [], props: [] },
    ...{ slots: [], rev: 1, mainFrameId: null },
  }
  const PAGES = [{ id: 'c:page1', name: 'Home' }]
  const CANVAS = { ...theCanvas('edit'), pages: PAGES, frames: FRAMES, tokens: [TOKEN], components: [COMPONENT] }
  const RUN = { events: [], frames: [{ frameId: 'f1', name: 'One', exists: true, created: false, editedSince: true }] }

  function answer(path: string): unknown {
    if (path.endsWith('/versions')) return []
    if (path.endsWith('/composition'))
      return { composition: { ...FILM, duration: 5, revision: 1, tracks: [], createdAt: 0, updatedAt: 0 } }
    if (path === '/api/libraries/revs') return { revs: [{ libraryId: 'lib', itemId: 'hero', rev: 2 }] }
    if (/\/canvases\/c\/runs\/u0$/.test(path)) return { runId: 'u0', ...RUN }
    if (path.endsWith('/token-sync')) return { entries: [], repo: 'site', files: [] }
    return answerOf(path)
  }

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(8_000)
    await page.setViewport({ width: WIDE, height: 800 })
    await prepareCanvasPage(page, undefined, answer)
    /* what a server says to a decision about a frame that somebody edited since */
    await page.evaluateOnNewDocument(() => {
      const real = window.fetch.bind(window)
      window.fetch = (input, init) => {
        const path = input instanceof Request ? input.url : input.toString()
        if (init?.method !== 'POST' || !/\/(rollback|decision)$/.test(path)) return real(input, init)
        const conflicts = [{ frameId: 'f1', name: 'One' }]
        return Promise.resolve(
          new Response(JSON.stringify({ error: 'edited', conflicts }), {
            status: 409,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      }
    })
    await showCanvasPage(page, FRAMES, '', 'stored')
    await set({
      connected: true,
      activePageId: 'c:page1',
      canvas: CANVAS,
    })
    await set(MEMORY)
  })

  const set = async (state: object) => {
    await page.evaluate((state) => window.canvasPageHarness.set(state as never), state)
    await nextFrames(page)
  }
  const click = (selector: string) => page.locator(selector).click()
  const dialogs = (count: number) => expect.poll(() => built(page, DIALOG), { timeout: 5_000 }).toBe(count)

  const frameMenu = (words: string) => async () => {
    await set({ selectedId: 'f1', selectedIds: ['f1'], selectedElement: null, rightTab: 'settings', rightList: null })
    await click(button('More actions'))
    await click(row(words))
  }
  const list =
    (of: string, ...doors: string[]) =>
    async () => {
      await set({ rightList: { of, folded: false } })
      for (const door of doors) await click(`[data-right-list="${of}"] ${door}`)
    }
  const assets = (assetsPart: string) => set({ leftTab: 'assets', assetsPart })
  /** Each way in, and how many dialogs it opens. */
  type Doors = Record<string, [open: () => Promise<unknown>, count: number]>
  const OF_A_FRAME: Doors = {
    'the code of a frame': [frameMenu('Export as code'), 1],
    'the export of a frame': [frameMenu('Export image'), 1],
    'the history of a frame': [frameMenu('History'), 1],
    'the confirm of an update from a library': [
      async () => {
        const selectedElement = { frameId: 'f1', selector: '[data-doop-id="title"]' }
        await set({ selectedId: 'f1', selectedIds: ['f1'], selectedElement })
        await click('[data-testid="library-source"] button:nth-of-type(2)')
      },
      1,
    ],
  }
  const OF_ASSETS: Doors = {
    'a new token': [
      async () => {
        await assets('tokens')
        await click(button('New token'))
        await click(row('Color'))
      },
      1,
    ],
    'a token and its confirm': [
      async () => {
        await assets('tokens')
        await click('::-p-xpath(//*[@data-layers-panel]//button[contains(.,"#111")])')
        await click(inDialog('Delete'))
      },
      2,
    ],
    'the sync of the tokens with the code': [
      async () => {
        await assets('tokens')
        await click(button('Sync with repo'))
      },
      1,
    ],
    'the confirm of a component': [
      async () => {
        await assets('components')
        await click('[data-component-menu]')
        await click(row('Delete component'))
      },
      1,
    ],
  }
  const OF_THE_LISTS: Doors = {
    'a rule and its confirm': [
      async () => {
        await list('memory', '::-p-text(One black button per view.)')()
        await click(inDialog('Delete'))
      },
      2,
    ],
    'a skill and its confirm': [
      async () => {
        await list('memory', '::-p-xpath(.//button[contains(.,"/")][@data-slot="list-row"])')()
        await click(inDialog('Delete'))
      },
      2,
    ],
    'a reference': [list('memory', '::-p-xpath(.//button[contains(.,"/")=false()][@data-slot="list-row"][1])'), 1],
    'the replay of a run and its confirm': [
      async () => {
        await list('usage', '[data-slot="list-row"]')()
        await click(inDialog('Roll back this run'))
      },
      2,
    ],
  }
  const OF_THE_AGENT: Doors = {
    'a duel': [
      async () => {
        await set({ rightList: null, rightTab: 'agent', askView: 'ask' })
        await click('[data-ask-field] textarea')
        await page.keyboard.type('/compare')
        await page.waitForSelector('[role="option"]')
        await page.keyboard.press('Enter')
      },
      1,
    ],
    'the confirm of a revert': [
      async () => {
        const { run, events } = CARDS.reviews
        await set({ rightList: null, rightTab: 'agent', askView: 'runs', runs: [run], runEvents: { [run.id]: events } })
        await click(`[data-right-column] [data-run-row="${run.id}"]`)
        await click('[data-run-revert]')
      },
      1,
    ],
    'the export of a film': [
      async () => {
        await click('[data-canvas-title] [aria-haspopup="menu"]')
        await click(row('View'))
        await click(row('Motion'))
        await click('::-p-xpath(//*[@data-slot="motion-timeline"]//button[normalize-space(.)="Export"])')
      },
      1,
    ],
  }

  /** Every door in one page. The ones that fail are told together, by name. */
  async function each<T>(doors: Record<string, T>, does: (door: T) => Promise<void>) {
    const wrong: string[] = []
    for (const [name, door] of Object.entries(doors))
      await does(door).catch((cause: unknown) => wrong.push(`${name}: ${String(cause)}`))
    expect(wrong).toEqual([])
  }

  /** What a click on the name of a frame leaves, on a computer too. */
  const NAME_CLICKED = { selectedId: 'f1', selectedIds: ['f1'], selectedElement: null, inspectorOpen: true }

  /* one page for each group: every door starts from a computer with nothing open */
  it.each([
    ['of a frame', OF_A_FRAME],
    ['of the assets', OF_ASSETS],
    ['of Memory and Usage', OF_THE_LISTS],
    ['of the agent, and of a film', OF_THE_AGENT],
  ])('is the same one on both sides: those %s', async (_, doors) => {
    await each(doors, async ([open, count]) => {
      await set(NAME_CLICKED)
      await open()
      await dialogs(count)
      expect(await mark(page)).toBe(count)
      for (const width of [NARROW, WIDE, NARROW]) {
        await goTo(page, width)
        expect(await still(page), `${width}px`).toEqual(STAYS)
      }
      expect(await inView(page, COLUMNS), 'columns on a phone').toBe(0)
      for (let left = count; left > 0; left--) {
        await page.keyboard.press('Escape')
        await dialogs(left - 1)
      }
      expect(await built(page, `${COLUMNS}, ${SHEET}`), 'what waited is gone').toBe(0)
      expect(await onPage(page), 'the canvas has the keyboard').toBe(true)
      await goTo(page, WIDE)
    }).finally(() => goTo(page, WIDE))
  })

  /** The same from the sheets of a phone. */
  const SHEETS: Record<string, () => Promise<unknown>> = {
    async 'the settings of a frame'() {
      await set(NAME_CLICKED)
      await click(`${SHEET} [aria-label="More actions"]`)
      await click(row('History'))
    },
    async 'the layers'() {
      await set({ leftTab: 'assets', assetsPart: 'tokens', layersSheetOpen: true })
      await click(`::-p-xpath(//*[@data-slot="sheet-content"]//button[contains(.,"#111")])`)
    },
    async Ask() {
      await set({ askView: 'usage', askSheetOpen: true })
      await click(`${SHEET} [data-slot="list-row"]`)
    },
  }

  it('is the same one when it was opened from a sheet', async () => {
    await goTo(page, NARROW)
    await each(SHEETS, async (open) => {
      await open()
      await dialogs(1)
      await mark(page)
      for (const width of [WIDE, NARROW]) {
        await goTo(page, width)
        expect(await still(page), `${width}px`).toEqual(STAYS)
        expect(await inView(page, SHEET), `sheets at ${width}px`).toBe(0)
      }
      /* the first click is the dialog's */
      await click(inDialog('Close'))
      await dialogs(0)
      expect(await built(page, SHEET), 'what waited is gone').toBe(0)
      expect(await onPage(page), 'the canvas has the keyboard').toBe(true)
      /* the page takes the pointer again */
      expect(await page.evaluate(() => getComputedStyle(document.body).pointerEvents)).toBe('auto')
      await goTo(page, WIDE)
      await goTo(page, NARROW)
      expect(await built(page, SHEET), 'and stays closed').toBe(0)
      await set({ selectedId: null, selectedIds: [] })
    })
  })

  it('does not wait for a menu, and gives the keyboard back to a button that is there', async () => {
    await set({ rightList: { of: 'memory', folded: false } })
    const door = '::-p-xpath((//*[@data-right-list="memory"]//button[normalize-space(.)="New"])[1])'
    await page.focus(door)
    await page.keyboard.press('Enter')
    await dialogs(1)
    await goTo(page, NARROW)
    await goTo(page, WIDE)
    await page.keyboard.press('Escape')
    await dialogs(0)
    await expect.poll(() => page.$eval(door, (one) => one === document.activeElement), { timeout: 5_000 }).toBe(true)

    await set({ rightList: null, selectedId: 'f1', selectedIds: ['f1'], rightTab: 'settings' })
    await click(button('More actions'))
    await page.waitForSelector('[role="menu"]')
    await goTo(page, NARROW)
    await expect.poll(() => built(page, `[role="menu"], ${COLUMNS}`), { timeout: 5_000 }).toBe(0)
  })

  it('goes with its frame, with its canvas closed to editing, and stays under ⌘.', async () => {
    const canvas = CANVAS
    await frameMenu('History')()
    await dialogs(1)
    await goTo(page, NARROW)
    await page.evaluate(() => window.canvasPageHarness.get().toggleUiHidden())
    await nextFrames(page)
    expect(await built(page, DIALOG)).toBe(1)
    await page.evaluate(() => window.canvasPageHarness.get().toggleUiHidden())
    await set({ canvas: { ...canvas, frames: [] }, selectedId: null, selectedIds: [] })
    await dialogs(0)

    await goTo(page, WIDE)
    await set({ canvas })
    await list('memory', '::-p-xpath(.//button[normalize-space(.)="New"])')()
    await dialogs(1)
    await goTo(page, NARROW)
    await set({ canvas: { ...canvas, role: 'view' } })
    await dialogs(0)
    expect(await built(page, COLUMNS)).toBe(0)
  })

  it('of the page itself stays, as it did', async () => {
    await set(NAME_CLICKED)
    for (const key of ['Control', 'Shift'] as const) await page.keyboard.down(key)
    await page.keyboard.press('Slash')
    for (const key of ['Shift', 'Control'] as const) await page.keyboard.up(key)
    await dialogs(1)
    await mark(page)
    await goTo(page, NARROW)
    expect(await still(page)).toEqual(STAYS)
  })
})

describe.skipIf(!findBrowserPath())('what one writes in it', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let maya: EditorPerson
  let page: Page
  let canvasId: string

  beforeAll(async () => {
    rig = await EditorRig.start()
    maya = await rig.signUp('maya-dialogs@test.dev', 'Maya')
    canvasId = ((await (await maya.client.post('/api/canvases', { name: 'Dialogs' })).json()) as Canvas).id
    const frame = { name: 'Page one', x: 0, y: 0, width: 400, height: 300, html: '<h1>One</h1>' }
    await maya.client.post(`/api/canvases/${canvasId}/frames`, frame)
    page = await maya.open(canvasId, { width: WIDE, height: 800 })
    page.setDefaultTimeout(8_000)
  }, 90_000)
  afterAll(() => rig?.stop())

  const read = async <T>(client: Client, path: string) => (await (await client.get(path)).json()) as T
  const click = (selector: string) => page.locator(selector).click()
  const gone = () => page.waitForSelector(DIALOG, { hidden: true })

  /** From Assets, at the left of a computer. */
  async function newToken() {
    await click('::-p-xpath(//*[@role="tab"][.="Assets"])')
    await click('::-p-xpath(//*[@role="tab"][.="Tokens"])')
    await click(button('New token'))
    await click(row('Color'))
    await page.waitForSelector(DIALOG)
    /* the menu it came from has let go of the keyboard */
    await mark(page)
  }

  it('is saved from a phone, and renames no frame whose name was clicked', async () => {
    await click('[data-frame-title]')
    await click('::-p-xpath(//*[@data-right-column]//*[@role="tab"][.="Settings"])')
    await page.waitForSelector('::-p-xpath(//*[@data-right-column]//input[@value="Page one"])')
    await newToken()
    await page.keyboard.type('brand sun')
    await goTo(page, NARROW)
    expect(await still(page)).toEqual(STAYS)
    expect(await page.evaluate(() => (document.activeElement as HTMLInputElement).value)).toBe('brand sun')
    await page.keyboard.type('ny')
    await click(inDialog('Save'))
    await gone()
    const tokens = await read<DesignToken[]>(maya.client, `/api/canvases/${canvasId}/tokens`)
    expect(tokens.map(({ name }) => name)).toEqual(['--brand-sunny'])
    const { frames } = await read<Canvas>(maya.client, `/api/canvases/${canvasId}`)
    expect(frames.map(({ name }) => name)).toEqual(['Page one'])
    expect(await built(page, COLUMNS)).toBe(0)
    /* the panel tells it the next time it opens */
    await goTo(page, WIDE)
    await page.waitForSelector('::-p-xpath(//*[@data-layers-panel]//button[contains(.,"sunny")])')
  })

  it('is saved from a computer when it was opened in a sheet', async () => {
    await goTo(page, NARROW)
    await click('[data-editor-more]')
    await click(row('Memory'))
    await click(`::-p-xpath((//*[@data-slot="sheet-content"]//button[normalize-space(.)="New"])[1])`)
    await page.waitForSelector(DIALOG)
    await page.type('[data-slot="modal"] input', 'Voice')
    const text = Array.from({ length: 80 }, (_, at) => `Line ${at}`).join('\n')
    await click('[data-slot="modal"] textarea')
    await page.keyboard.type(text)
    const scroll = () => page.$eval('[data-slot="modal"] textarea', (one) => one.scrollTop / one.scrollHeight)
    await page.$eval('[data-slot="modal"] textarea', (one) => one.scrollTo(0, 200))
    const scrolled = await scroll()
    expect(scrolled).toBeGreaterThan(0.05)
    await mark(page)
    await goTo(page, WIDE)
    expect(await still(page)).toEqual(STAYS)
    /* the same line at the top, in the smaller type of a computer */
    expect(await scroll()).toBeCloseTo(scrolled, 2)
    expect(await inView(page, SHEET), 'the sheet is out of sight').toBe(0)
    expect(await inView(page, '[data-right-column]'), 'the column is there').toBe(1)
    /* and back: the sheet stays out of sight */
    await goTo(page, NARROW)
    expect(await still(page)).toEqual(STAYS)
    expect(await inView(page, SHEET)).toBe(0)
    await goTo(page, WIDE)
    await click(inDialog('Save'))
    await gone()
    const { guidelines = [] } = await read<Canvas>(maya.client, `/api/canvases/${canvasId}`)
    expect(guidelines.map(({ title, markdown }) => [title, markdown])).toEqual([['Voice', text]])
    expect(await built(page, SHEET), 'the sheet is gone with it').toBe(0)
    expect(await page.evaluate(() => getComputedStyle(document.body).pointerEvents)).toBe('auto')
    await goTo(page, NARROW)
    expect(await built(page, SHEET), 'and stays closed').toBe(0)
  })

  it('has no sheet under it, nor after it, when the layers were open on the phone', async () => {
    const openLayers = async () => {
      await goTo(page, NARROW)
      await page.keyboard.press('l')
      await page.waitForSelector(SHEET)
      await goTo(page, WIDE)
      await page.waitForSelector(SHEET, { hidden: true })
    }
    await goTo(page, WIDE)
    await openLayers()
    await newToken()
    await goTo(page, NARROW)
    expect(await still(page)).toEqual(STAYS)
    /* the first click is the dialog's */
    await click(inDialog('Cancel'))
    await gone()
    expect(await built(page, SHEET)).toBe(0)
    /* the same with no dialog */
    await openLayers()
    await mark(page)
    await goTo(page, NARROW)
    expect((await still(page)).sheets).toBe(0)
    /* and the key still opens them */
    await page.keyboard.press('l')
    await page.waitForSelector(SHEET)
  })

  it('leaves the menu of the models closed, on Home', async () => {
    await rig.stub.connect(maya.client, { name: 'Workshop', models: ['shop-1'], efforts: ['low'] })
    await goTo(page, WIDE)
    await page.goto(new URL('/', page.url()).href)
    await click('[data-model-chip]')
    await page.waitForSelector('[data-model-menu]')
    await mark(page)
    await goTo(page, NARROW)
    expect((await still(page)).sheets).toBe(0)
    expect(await built(page, '[data-model-menu]')).toBe(0)
    await click('[data-model-chip]')
    await page.waitForSelector(`${SHEET}[data-model-menu]`)
  })
})
