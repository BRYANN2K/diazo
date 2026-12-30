import { beforeEach, describe, expect, it } from 'vitest'
import type { KeyInput, Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { nextFrames, pagePerTest } from './browser'
import { installEar, listens } from './fakeEar'
import { boxOf, COMMENTS, headOf, ZOOM } from './rightHeadRig'

/* What the bar held until DIA-100, on a computer: Talk, "…" and its rows, and the
   Comments button of people who cannot edit. The table of the issue, row by row, for
   the four roles, with a real pointer: where each thing is now and what it does there.
   A role that never had a row does not have it now. */

const MENU = '[role="menu"]'
const MAIN = '[data-canvas-title] [aria-haspopup="menu"]'
const MORE = '[data-column-menu]'
const RIGHT = '[data-right-column]'
const FOLD = '[data-right-toggle]'
const DIALOG = '[role="dialog"]'
const row = (words: string) =>
  `::-p-xpath(//*[starts-with(@role,"menuitem")][starts-with(normalize-space(.),"${words}")])`

const ROLES = ['edit', 'comment', 'view', 'guest'] as const
type Role = (typeof ROLES)[number]
const EDITOR: Role[] = ['edit']
const READERS: Role[] = ['comment', 'view']
const PEOPLE: Role[] = ['edit', 'comment', 'view']
const EVERYBODY: Role[] = [...ROLES]

interface Row {
  /** what it was in the bar, and where it is now */
  what: string
  roles: Role[]
  /** whether its door is there and can be used; it leaves everything closed */
  door: () => Promise<boolean>
  /** goes through it, and reads what happened */
  works: () => Promise<unknown>
}

describe.skipIf(!findBrowserPath())('what left the bar', { timeout: 60_000 }, () => {
  const pages = pagePerTest()
  let page: Page
  let head: ReturnType<typeof headOf>

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(6_000)
    head = headOf(page)
    await installEar(page)
    await page.evaluateOnNewDocument(() => {
      const none = { canvasId: 'c', runs: [], total: {}, members: [], agents: [] }
      const answers: Record<string, unknown> = { '/api/canvases/c/usage': none, '/api/frames/one/versions': [] }
      const send = window.fetch
      window.fetch = (input, init) => {
        const answer = answers[String(input)]
        return answer ? Promise.resolve(Response.json(answer)) : send(input, init)
      }
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (text: string) => {
            Object.assign(window, { copied: text })
          },
        },
      })
    })
  })

  const there = async (selector: string) => {
    const found = await page.$(selector)
    return (
      !!found && found.evaluate((el) => el.checkVisibility() && !el.ariaDisabled && !(el as HTMLButtonElement).disabled)
    )
  }
  const press = async (key: KeyInput) => {
    await page.keyboard.press(key)
    await nextFrames(page)
  }
  const get = <T>(read: (s: ReturnType<Window['canvasPageHarness']['get']>) => T) =>
    page.evaluate(`(${read})(window.canvasPageHarness.get())`) as Promise<T>
  async function closeMenus() {
    for (let left = 3; left && (await page.$(MENU)); left--) await press('Escape')
    await page.waitForSelector(MENU, { hidden: true })
    /* the tip of the button that has the keyboard back can lie over the next one */
    await page.mouse.move(640, 700, { steps: 3 })
    await page.waitForSelector('[data-slot=tooltip]', { hidden: true })
  }
  const dialogCloses = async () => {
    await page.waitForSelector(DIALOG)
    await nextFrames(page)
    await press('Escape')
    await page.waitForSelector(DIALOG, { hidden: true })
  }
  const shows = (what: string) =>
    expect
      .poll(() =>
        page.evaluate((column) => document.querySelector(column)?.getAttribute('data-right-column') ?? null, RIGHT),
      )
      .toBe(what)

  /** A menu, then one of its rows; the main menu has its rows one step further. */
  const menuRow = (menu: 'File' | 'Edit' | 'View' | null, name: string, happens: () => Promise<unknown>) => {
    const open = async () => {
      await page.locator(menu ? MAIN : MORE).click()
      await page.waitForSelector(MENU)
      if (!menu) return
      await page.locator(row(menu)).click()
      /* its own rows, and not those of a neighbour that the pointer went over */
      await page.waitForSelector(`${MENU}[aria-labelledby="${await page.$eval(row(menu), (el) => el.id)}"]`)
    }
    return {
      door: async () => {
        if (!(await page.$(menu ? MAIN : MORE))) return false
        await open()
        const found = await there(row(name))
        await closeMenus()
        return found
      },
      works: async () => {
        await open()
        await page.locator(row(name)).click()
        await page.waitForSelector(MENU, { hidden: true })
        await nextFrames(page)
        await happens()
      },
    }
  }
  const button = (selector: string, happens: () => Promise<unknown>) => ({
    door: () => there(selector),
    works: async () => {
      await page.click(selector)
      await nextFrames(page)
      await happens()
    },
  })
  const opensList = (name: string, list: string, words: string) =>
    menuRow(null, name, async () => {
      await shows(list)
      /* the tab that the list stands over keeps a line of its own, out of sight */
      const said = await page.$$eval(`${RIGHT} [data-ask-line]`, (lines) =>
        lines.flatMap((line) => (line.checkVisibility({ visibilityProperty: true }) ? line.textContent : [])).join(),
      )
      expect(said).toContain(words)
      /* the cross of a list; the activity is a view of Agent, with its way back */
      await page.click(`${RIGHT} ${list === 'agent' ? '[data-ask-back]' : '[data-column-close]'}`)
    })
  const copied = (text: string) =>
    expect.poll(() => page.evaluate(() => (window as never as { copied: string }).copied)).toBe(text)
  const becomes = (read: () => Promise<unknown>, to: unknown) => expect.poll(read).toEqual(to)
  const x = () => page.evaluate(() => window.canvasPageHarness.frames().find(({ id }) => id === 'one')!.x)
  const agent = async () => {
    await page.click(`${RIGHT} [role="tab"][id$="-trigger-agent"]`)
    await shows('agent')
  }
  const pick = (...selectedIds: string[]) =>
    head.set({ selectedIds, selectedId: selectedIds.at(-1) ?? null, selectedElement: null })

  const table: Row[] = [
    {
      what: 'Talk: the microphone in the field of Agent',
      roles: EDITOR,
      door: async () => {
        if (!(await page.$(`${RIGHT} [role="tab"]`))) return there('[data-ask-mic]')
        await agent()
        return there('[data-ask-mic]')
      },
      works: async () => {
        await page.click('[data-ask-mic]')
        await becomes(() => listens(page), true)
        await page.click('[data-ask-mic]')
        await becomes(() => listens(page), false)
      },
    },
    {
      what: 'Ask: the button at the end of the bar',
      roles: EDITOR,
      ...button('[data-editor-bar] [data-ask]', async () => {
        await page.waitForSelector('[data-ask-beside]')
        await press('Escape')
        await page.waitForSelector('[data-ask-beside]', { hidden: true })
      }),
    },
    {
      what: 'Comments: the button in the head',
      roles: PEOPLE,
      ...button(COMMENTS, async () => {
        await shows('comments')
        await page.click(COMMENTS)
      }),
    },
    {
      what: 'Undo: the main menu, Edit',
      roles: EDITOR,
      door: async () => {
        /* something to undo: a frame that is pulled by its name */
        const { left, top } = await boxOf(page, '[data-frame-title]')
        await page.mouse.move(left + 8, top + 6)
        await page.mouse.down()
        await page.mouse.move(left + 60, top + 6, { steps: 5 })
        await page.mouse.up()
        await nextFrames(page)
        return menuRow('Edit', 'Undo', async () => {}).door()
      },
      works: async () => {
        const moved = await x()
        await menuRow('Edit', 'Undo', () => becomes(x, 0)).works()
        expect(moved).toBeGreaterThan(0)
      },
    },
    {
      what: 'Redo: the main menu, Edit',
      roles: EDITOR,
      ...menuRow('Edit', 'Redo', async () => {
        await expect.poll(x).toBeGreaterThan(0)
        await pick()
      }),
    },
    {
      what: 'Vector path: the bar',
      roles: EDITOR,
      ...button('[data-editor-bar] [data-tool="path"]', async () => {
        expect(await get((s) => s.tool)).toBe('path')
        await head.set({ tool: 'select' })
      }),
    },
    {
      what: 'the Zoom tool: the menu of the zoom',
      roles: EVERYBODY,
      door: () => there(ZOOM),
      works: async () => {
        await page.click(ZOOM)
        await page.locator(row('Zoom tool')).click()
        await becomes(() => get((s) => s.tool), 'zoom')
        await head.set({ tool: 'select' })
        await page.waitForSelector(MENU, { hidden: true })
      },
    },
    {
      what: 'the Zoom tool: its key, Z',
      roles: EVERYBODY,
      door: async () => true,
      works: async () => {
        await page.keyboard.down('z')
        await becomes(() => get((s) => s.tool), 'zoom')
        await page.keyboard.up('z')
        await head.set({ tool: 'select' })
      },
    },
    {
      what: 'Prototype mode: the bar',
      roles: EDITOR,
      ...button('[data-editor-bar] [data-prototype-switch]', async () => {
        expect(await get((s) => s.prototypeMode)).toBe(true)
        await page.click('[data-editor-bar] [data-prototype-switch]')
      }),
    },
    {
      what: 'Prototype mode: the main menu, View',
      roles: EVERYBODY,
      ...menuRow('View', 'Prototype mode', async () => {
        expect(await get((s) => s.prototypeMode)).toBe(true)
        await head.set({ prototypeMode: false })
      }),
    },
    {
      what: 'Layers: its tab',
      roles: EVERYBODY,
      door: () => there('[data-layers-panel] [role="tab"]'),
      works: async () => {
        const [layers, assets] = await page.$$('[data-layers-panel] [role="tab"]')
        await assets!.click()
        await becomes(() => layers!.evaluate((el) => el.ariaSelected), 'false')
        await layers!.click()
        await becomes(() => layers!.evaluate((el) => el.ariaSelected), 'true')
      },
    },
    {
      what: 'Layers: its key, L',
      roles: EVERYBODY,
      door: async () => true,
      works: async () => {
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
        await press('l')
        await page.waitForSelector('[data-layers-panel]', { hidden: true })
        await press('l')
        await page.waitForSelector('[data-layers-panel]')
      },
    },
    { what: 'Import: the main menu, File', roles: EDITOR, ...menuRow('File', 'Import', dialogCloses) },
    /* a guest never had it in the bar, and has it here since the main menu exists */
    { what: 'Export: the main menu, File', roles: EVERYBODY, ...menuRow('File', 'Export', dialogCloses) },
    {
      what: 'Version history: the main menu, File',
      roles: EVERYBODY,
      door: async () => {
        await pick('one')
        const found = await menuRow('File', 'Show version history', async () => {}).door()
        /* Esc in the menu lets go of nothing */
        expect(await get((s) => s.selectedIds)).toEqual(['one'])
        return found
      },
      works: async () => {
        await menuRow('File', 'Show version history', dialogCloses).works()
        await pick()
      },
    },
    {
      what: 'Motion: the main menu, View',
      roles: EDITOR,
      ...menuRow('View', 'Motion', async () => {
        await page.waitForSelector('[data-slot="motion-timeline"]')
        await menuRow('View', 'Motion', async () => {}).works()
        await page.waitForSelector('[data-slot="motion-timeline"]', { hidden: true })
      }),
    },
    {
      what: 'Page settings: the tab Design, with nothing picked',
      roles: EDITOR,
      door: () => there(`${RIGHT} [role="tab"]`),
      works: async () => {
        await pick()
        await page.click(`${RIGHT} [role="tab"][id$="-trigger-settings"]`)
        await shows('page')
      },
    },
    {
      what: 'Find: the main menu, Edit',
      roles: EVERYBODY,
      ...menuRow('Edit', 'Find', async () => {
        await page.waitForSelector('[role="search"]')
        await press('Escape')
        await page.waitForSelector('[role="search"]', { hidden: true })
      }),
    },
    {
      what: 'the ID of the canvas, and Copy ID: the "…" of the left column',
      roles: EVERYBODY,
      ...menuRow(null, 'Copy the canvas ID', () => copied('c')),
    },
    {
      what: 'Copy link: the "…" of the left column',
      roles: EVERYBODY,
      ...menuRow(null, 'Copy the canvas link', async () => copied(`${await page.evaluate(() => location.origin)}/c/c`)),
    },
    {
      what: 'Connect AI: the "…" of the left column',
      roles: EDITOR,
      ...menuRow(null, 'Connect an agent', dialogCloses),
    },
    {
      what: 'Runs: the line under the tabs in Agent',
      roles: EDITOR,
      door: async () => {
        if (await page.$(`${RIGHT} [role="tab"]`)) await agent()
        return there(`${RIGHT} [data-ask-runs]`)
      },
      works: async () => {
        await page.click(`${RIGHT} [data-ask-runs]`)
        await page.waitForSelector(`${RIGHT} [data-ask-view="runs"]`)
        await page.click(`${RIGHT} [data-ask-back]`)
      },
    },
    {
      what: 'Runs: the same line in Conversation',
      roles: READERS,
      ...menuRow(null, 'Conversation', async () => {
        await page.click(`${RIGHT} [data-ask-runs]`)
        await page.waitForSelector(`${RIGHT} [data-ask-view="runs"]`)
        await page.click(FOLD)
      }),
    },
    {
      what: 'Agent activity: the "…" of the left column',
      roles: EDITOR,
      ...opensList('Everything that happened', 'agent', 'Everything that happened'),
    },
    { what: 'Memory: the "…" of the left column', roles: EDITOR, ...opensList('Memory', 'memory', 'Memory') },
    { what: 'Usage: the "…" of the left column', roles: EDITOR, ...opensList('Usage', 'usage', 'Usage') },
  ]

  it.each(ROLES)('is where the table says, for "%s", and nowhere for who never had it', async (role) => {
    await head.open({ guest: role === 'guest' })
    await head.canvas({ role: role === 'guest' ? 'view' : role })
    await head.set({ connected: true, runs: [], chat: [] })
    expect(await page.$('[data-talk], [data-editor-more], [data-editor-menu]')).toBeNull()
    for (const { what, roles, door, works } of table) {
      const has = roles.includes(role)
      expect(await door().catch((error) => `${error}`), what).toBe(has)
      if (has)
        await works().catch((error: Error) => {
          throw new Error(`${what}: ${error.message}`, { cause: error })
        })
    }
  })
})
