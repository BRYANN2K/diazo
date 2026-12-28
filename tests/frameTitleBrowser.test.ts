import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { DEFAULT_FRAME_STATUSES } from '../shared/frameStatuses'
import { liveFrameHtml } from '../shared/liveFrame'
import { lintDocKey } from '../shared/lintDocument'
import { SLOP_RULES_VERSION } from '../shared/slopRules'
import type { Run } from '../shared/runs'
import type { ElementComment, Frame, FrameApproval, Presence } from '../shared/types'
import { entered, nextFrames, pagePerTest } from './browser'
import { canvasFrame, prepareCanvasPage, showCanvasPage } from './canvasPageFixture'
import { cutWords } from './cutWords'
import { openSettings } from './doors'
import { countOf, screenPixels } from './screenPixels'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { RunBoard } from './runRig.ts'

const YELLOW = 'rgb(255, 255, 45)'
const CYAN = 'rgb(16, 203, 255)'
const PINK = 'rgb(243, 196, 212)'
const BLACK = 'rgb(11, 11, 12)'
const WHITE = 'rgb(255, 255, 255)'

const YEAR = new Date().getFullYear()
const given = (statusId: string, category: FrameApproval['category'], more: Partial<FrameApproval> = {}) =>
  ({
    status: 'draft',
    statusId,
    category,
    approvedBy: 'Inès',
    approvedByUserId: 'ines',
    approvedAt: new Date(YEAR, 11, 12, 10).getTime(),
    approvedFrameUpdatedAt: 1,
    ...more,
  }) as FrameApproval
const REOPENED = given('review', 'review', { statusId: undefined, status: 'needs_review', reopened: true })

const HTML = '<!doctype html><html><head></head><body style="background:#fff"><h1>Pricing</h1></body></html>'
const withMeta = (name: string) => HTML.replace('<head>', `<head><meta name="${name}" content="x">`)
const frame = (name: string, x: number, more: Partial<Frame> = {}): Frame => ({
  ...canvasFrame({ id: name, name, x, y: 0, width: 400, height: 300 }),
  html: HTML,
  ...more,
})

const INES: Presence = { clientId: 'ines', userId: 'ines', name: 'Inès', kind: 'user', color: '#123456' }
const agentOn = (activeFrameId: string): Presence => ({
  clientId: 'agent:Diazo',
  name: 'Diazo',
  kind: 'agent',
  color: '#123456',
  activeFrameId,
})
const run = (id: string, more: Partial<Run>): Run => ({
  id,
  canvasId: 'c',
  kind: 'chat',
  agent: 'Diazo',
  owner: { name: 'Tester' },
  state: 'running',
  title: 'Pricing',
  frameIds: [],
  attempt: 1,
  tokensIn: 0,
  tokensOut: 0,
  createdAt: 1,
  ...more,
})
const room = (...all: Presence[]) => Object.fromEntries(all.map((who) => [who.clientId, who]))
const DRAWS = { runs: [run('r', { frameIds: ['one'], progress: { index: 3, total: 5, label: 'Tiers' } })] }

/** Two problems of design and one on a phone, an error among them. */
const CHECKED: Partial<Frame> = {
  lint: {
    score: 78,
    errors: 1,
    warnings: 1,
    checkedAt: 1,
    version: 1,
    engine: 'dom',
    issues: [1, 2].map(() => ({ ruleId: 'AS-COL-02', severity: 'error', message: 'x' })),
  },
  checks: {
    score: 90,
    errors: 1,
    warnings: 0,
    issues: [{ ruleId: 'FC-OVERFLOW', severity: 'error', message: 'x', widths: [375] }],
    viewports: [],
    focus: null,
    htmlHash: '',
    checkedAt: 1,
    version: 2,
  },
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)

/** A place of the canvas with nothing on it. */
const NOWHERE = [1200, 700] as const

/** The title line of a frame, by its name. */
const line = (name: string) => `[data-frame-title][data-name="${name}"]`

describe.skipIf(!findBrowserPath())('the title line of a frame', { timeout: 60_000 }, () => {
  const pages = pagePerTest()
  let page: Page

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(10_000)
    await page.setViewport({ width: 1440, height: 900 })
    await prepareCanvasPage(page)
  })

  async function open(frames: Frame[], state: Record<string, unknown> = {}) {
    await showCanvasPage(page, frames)
    await set({ viewport: { x: 60, y: 250, zoom: 1 }, ...state })
  }
  async function set(state: Record<string, unknown>) {
    await page.evaluate((state) => window.canvasPageHarness.set(state as never), state)
    await nextFrames(page)
  }
  /** Give every line the name of its frame, for the selectors of this file. */
  const nameLines = () =>
    page.$$eval('[data-frame-title]', (all) => {
      for (const el of all as HTMLElement[]) el.dataset.name = el.querySelector('[data-frame-name]')!.textContent
    })
  async function tipOf(selector: string): Promise<string | undefined> {
    /* a tip stays while the pointer may be on its way to it: it takes a second move to go */
    await page.mouse.move(...NOWHERE)
    await page.mouse.move(NOWHERE[0] - 5, NOWHERE[1] - 5, { steps: 3 })
    await page.waitForSelector('[data-slot=tooltip]', { hidden: true })
    const box = (await (await page.waitForSelector(selector))!.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 6 })
    const tip = await page.waitForSelector('[data-slot=tooltip]')
    return tip!.evaluate((el) => el.textContent ?? undefined)
  }
  /** What stands on a line, from left to right, and whether anything is cut or covered. */
  const partsOf = (name: string) =>
    page.$eval(line(name), (title) => {
      const right = title.getBoundingClientRect().right
      const kinds: [string, string][] = [
        ['name', '[data-frame-name]'],
        ['lock', '[data-title-lock]'],
        ['synced', '[data-title-synced]'],
        ['github', '[data-title-github]'],
        ['agent', '[data-frame-note]'],
        ['fix', '[data-note-count=fix]'],
        ['keep', '[data-note-count=keep]'],
        ['idea', '[data-note-count=idea]'],
        ['who', '[data-frame-holders]'],
        ['status', '[data-status]'],
      ]
      const lineBox = title.getBoundingClientRect()
      return kinds
        .flatMap(([kind, selector]) => {
          const box = title.querySelector(selector)?.getBoundingClientRect()
          const seen = box && box.width > 0 && box.top < lineBox.bottom - 1
          return seen ? [{ kind, left: box.left, right: box.right }] : []
        })
        .sort((a, b) => a.left - b.left)
        .map(({ kind, right: end }) => (end > right + 0.5 ? `${kind} (cut)` : kind))
    })

  it('ends with the 12px shape of its status, and does not start with it', async () => {
    const all: [string, FrameApproval | undefined, string][] = [
      ['Draft', undefined, 'ring'],
      ['Changes', given('changes', 'draft'), 'disc'],
      ['Review', given('review', 'review'), 'half'],
      ['Approved', given('approved', 'approved'), 'tick'],
      ['Done', given('done', 'done'), 'square'],
    ]
    await open(
      all.map(([name, approval], i) => frame(name, i * 260, { width: 200, ...(approval ? { approval } : {}) })),
    )
    const read = await page.$$eval('[data-frame-title]', (titles) =>
      titles.map((title) => {
        const shape = title.querySelector('[data-slot=status-shape]')!
        const [at, box] = [shape.getBoundingClientRect(), title.getBoundingClientRect()]
        return {
          name: title.querySelector('[data-frame-name]')!.textContent!,
          shape: (shape as SVGElement).dataset.shape,
          size: [at.width, at.height],
          fromTheEnd: Math.round(box.right - at.right),
          nameFirst: Math.round(title.querySelector('[data-frame-name]')!.getBoundingClientRect().left - box.left),
        }
      }),
    )
    const wanted = all.map(([name, , shape]) => ({ name, shape, size: [12, 12], fromTheEnd: 0, nameFirst: 0 }))
    expect(read.sort(byName)).toEqual(wanted.sort(byName))
  })

  it('says under the pointer the status, who gave it and when', async () => {
    await open([
      frame('One', 0, { approval: given('approved', 'approved') }),
      frame('Two', 450),
      frame('Three', 900, { approval: REOPENED }),
    ])
    await nameLines()
    expect(await tipOf(`${line('One')} [data-status]`)).toBe('Approved by Inès on Dec 12')
    expect(await tipOf(`${line('Two')} [data-status]`)).toBe('Draft')
    expect(await tipOf(`${line('Three')} [data-status]`)).toBe('Approved by Inès on Dec 12, changed since')
    expect(await page.$eval(`${line('Three')} [data-status]`, (el) => el.textContent)).toBe('Look again')
  })

  it.each([
    ['light', '#ffd400', BLACK],
    ['dark', '#7a0026', WHITE],
  ])('is all in one colour on a %s page with its own colour', async (_tone, background, ink) => {
    const frames = [
      frame('One', 0, { approval: given('changes', 'draft'), locked: true }),
      frame('Two', 450, { approval: given('ours', 'review') }),
      frame('Three', 900),
    ]
    const canvas = {
      id: 'c',
      name: 'Canvas',
      role: 'edit',
      frames,
      frameStatuses: [...DEFAULT_FRAME_STATUSES, { id: 'ours', name: 'Ours', color: '#7a3cff', category: 'review' }],
    }
    const colours = () =>
      page.$$eval('[data-frame-title]', (titles) => [
        ...new Set(
          titles.flatMap((title) =>
            [title, ...title.querySelectorAll('[data-frame-name], svg')].map((el) => getComputedStyle(el).color),
          ),
        ),
      ])
    await open(frames, { canvas: { ...canvas, pages: [{ id: 'p', name: 'P' }] }, activePageId: 'p' })
    /* soft ink, fix and the colour of the workspace */
    expect(await colours()).toHaveLength(3)
    await set({ canvas: { ...canvas, pages: [{ id: 'p', name: 'P', background }] } })
    expect(await colours()).toEqual([ink])
  })

  it('has the tag of the agent that draws it in place of the shape', async () => {
    await open([frame('one', 0)], { ...DRAWS, presences: room(agentOn('one')) })
    const tag = await page.$eval('[data-frame-title] [data-frame-note]', (el) => {
      const css = getComputedStyle(el)
      const end = el.closest('[data-frame-title]')!.getBoundingClientRect().right
      return [el.textContent, css.backgroundColor, css.color, Math.round(end - el.getBoundingClientRect().right)]
    })
    expect(tag).toEqual(['Diazo, 3 of 5', CYAN, BLACK, 0])
    expect(await page.$('[data-frame-title] [data-status]')).toBeNull()
    expect(await page.$eval('[data-frame-title]', (el) => el.textContent)).not.toContain('drafting')
  })

  it('names who is in the frame on pink, before the shape', async () => {
    await open([frame('one', 0)], { presences: room({ ...INES, activeFrameId: 'one' }) })
    await nameLines()
    const tag = await page.$eval('[data-frame-holders] [data-slot=tag]', (el) => [
      el.textContent,
      getComputedStyle(el).backgroundColor,
    ])
    expect(tag).toEqual(['Inès', PINK])
    expect(await partsOf('one')).toEqual(['name', 'who', 'status'])
  })

  it('has the full mark of GitHub, 13px, in ink once the frame is drawn and in soft ink while it waits', async () => {
    await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 4 })
    await open([
      frame('drawn', 0, { html: withMeta('doop-github-screen') }),
      frame('waits', 450, {
        html: withMeta('doop-github-screen').replace('<head>', '<head><meta name="doop-github-placeholder">'),
      }),
    ])
    await nameLines()
    for (const [name, ink] of [
      ['drawn', '#0b0b0c'],
      ['waits', '#66666b'],
    ] as const) {
      const box = await page.$eval(`${line(name)} [data-title-github] svg`, (el) => {
        const { x, y, width, height } = el.getBoundingClientRect()
        return { x, y, width, height }
      })
      expect([box.width, box.height]).toEqual([13, 13])
      const pixels = await screenPixels(page, box)
      /* the full mark has its colour on over a third of its box, the thin glyph on an eighth */
      const full = countOf(pixels, ink) / pixels.flat().length
      expect(full, name).toBeGreaterThan(0.3)
    }
  })

  it('keeps LIVE and its menu between the name and the shape, and folds its words on a small frame', async () => {
    await open([frame('one', 0, { html: liveFrameHtml('http://localhost:4321') })])
    const chip = '[data-frame-title] button[aria-haspopup=menu]'
    const read = () =>
      page.$eval(chip, (el) => {
        const [name, live, status] = [
          document.querySelector('[data-frame-name]')!,
          el,
          document.querySelector('[data-status]')!,
        ].map((one) => one.getBoundingClientRect())
        return [el.textContent, el.getAttribute('aria-label'), name!.right <= live!.left && live!.right <= status!.left]
      })
    expect(await read()).toEqual(['LIVE · localhost:4321', null, true])
    await page.click(chip)
    const menu = await page.waitForSelector('[role=menu]')
    expect(await menu!.evaluate((el) => el.textContent)).toContain('Auto-reload')
    await page.keyboard.press('Escape')
    await page.waitForSelector('[role=menu]', { hidden: true })
    await set({ viewport: { x: 60, y: 250, zoom: 0.3 } })
    expect(await read()).toEqual(['', 'LIVE · localhost:4321', true])
  })

  it('says what the checks found under the pointer, and their scores under it again', async () => {
    await open([frame('one', 0, CHECKED)])
    const words = () =>
      page.$eval('[data-frame-title] [data-checks]', (el) => (el as HTMLElement).checkVisibility() && el.textContent)
    await page.mouse.move(...NOWHERE)
    expect(await words()).toBe(false)
    /* a machine with no mouse, like the ones of CI, turns hover styles off */
    if (!(await page.evaluate(() => matchMedia('(hover: hover)').matches))) return
    await page.hover('[data-frame-surface]')
    await expect.poll(words).toBe('2 design problems, 1 on a phone')
    const box = (await (await page.$('[data-checks]'))!.boundingBox())!
    await page.mouse.move(box.x + 40, box.y + 8, { steps: 3 })
    const tip = await page.waitForSelector('[data-slot=tooltip]')
    expect(await tip!.evaluate((el) => el.textContent)).toBe('Design 78 out of 100, phone 90')
  })

  it('gives the name its whole width at rest, whatever the checks found', async () => {
    const name = 'Customer stories of the year, with every quote and every portrait'
    await open([frame('plain', 0, { name }), frame('checked', 450, { ...CHECKED, name })])
    await page.mouse.move(...NOWHERE)
    const read = await page.$$eval('[data-frame-title]', (titles) =>
      titles.map((title) => ({
        checked: !!title.querySelector('[data-checks]'),
        name: title.querySelector('[data-frame-name]')!.getBoundingClientRect().width,
      })),
    )
    const widthOf = (checked: boolean) => read.find((one) => one.checked === checked)!.name
    /* all but the shape and the space before it */
    expect(widthOf(false)).toBeCloseTo(400 - 12 - 8, 0)
    expect(widthOf(true)).toBe(widthOf(false))
  })

  it('says what the checks found once the keyboard is on the frame, and leaves it to the settings once picked', async () => {
    await open([frame('one', 0, { ...CHECKED, width: 700, html: liveFrameHtml('http://localhost:4321') })])
    await page.mouse.move(...NOWHERE)
    const words = () =>
      page.$eval('[data-frame-title]', (title) => {
        const checks = title.querySelector<HTMLElement>('[data-checks]')
        return checks && (checks.checkVisibility() ? checks.textContent : 'hidden')
      })
    expect(await words()).toBe('hidden')
    await page.focus('[data-frame-title] button[aria-haspopup=menu]')
    expect(await words()).toBe('2 design problems, 1 on a phone')
    await set({ selectedId: 'one', selectedIds: ['one'] })
    expect(await words()).toBeNull()
  })

  it('says what the checks found while the keyboard is inside the page of a frame, and only then', async () => {
    const html = HTML.replace('</h1>', '</h1><button>Buy</button>')
    const live = liveFrameHtml('http://localhost:4321')
    const names = ['one', 'two', 'live']
    await open(
      names.map((name, i) => {
        const drawn = frame(name, i * 450, { ...CHECKED, html: name === 'live' ? live : html })
        /* the verdict of this very document: the editor scores any other one
           again after a second and a half, which the walk with Tab can pass */
        return { ...drawn, lint: { ...CHECKED.lint!, version: SLOP_RULES_VERSION, doc: lintDocKey(drawn) } }
      }),
    )
    await nameLines()
    await page.mouse.move(...NOWHERE)
    await page.waitForFunction(() => document.querySelectorAll('iframe[data-doop-frame]').length >= 2)
    /** the frames whose line says it, and whether the focus is on the button of a page */
    const read = async () => {
      const shown = await page.$$eval('[data-frame-title]', (titles) =>
        (titles as HTMLElement[])
          .filter((title) => title.querySelector('[data-checks]')?.checkVisibility())
          .map((title) => title.dataset.name),
      )
      const at = await page.evaluate(() => {
        const on = document.activeElement
        return on instanceof HTMLIFrameElement
          ? on.title
          : on?.closest('[data-frame-title]')
            ? 'menu of live'
            : 'editor'
      })
      return { at, shown }
    }
    /** press the real key until the focus is in `where` */
    const tabTo = async (where: string, back = false) => {
      for (let press = 0; press < 80; press++) {
        if (back) await page.keyboard.down('Shift')
        await page.keyboard.press('Tab')
        if (back) await page.keyboard.up('Shift')
        await nextFrames(page)
        if ((await read()).at === where) return
      }
      throw new Error(`Tab never came to ${where}`)
    }
    const buttonHasFocus = async (name: string) => {
      const box = await page.$(`iframe[title="${name}"]`)
      const inside = await box!.contentFrame()
      return inside!.evaluate(() => document.activeElement?.textContent)
    }
    expect((await read()).shown).toEqual([])
    await tabTo('one')
    expect(await buttonHasFocus('one')).toBe('Buy')
    await expect.poll(read).toEqual({ at: 'one', shown: ['one'] })
    expect(await page.$eval(`${line('one')} [data-checks]`, (el) => el.textContent)).toBe(
      '2 design problems, 1 on a phone',
    )
    /* straight from one page to the next: the window of the editor hears nothing */
    await tabTo('two')
    expect(await buttonHasFocus('two')).toBe('Buy')
    await expect.poll(read).toEqual({ at: 'two', shown: ['two'] })
    await tabTo('menu of live')
    await expect.poll(read).toEqual({ at: 'menu of live', shown: ['live'] })
    await tabTo('two', true)
    await expect.poll(read).toEqual({ at: 'two', shown: ['two'] })
    /* a picked frame leaves the words to its settings, and has them back after */
    await set({ selectedId: 'two', selectedIds: ['two'] })
    expect(await page.$(`${line('two')} [data-checks]`)).toBeNull()
    await set({ selectedId: null, selectedIds: [] })
    await expect.poll(read).toEqual({ at: 'two', shown: ['two'] })
    await tabTo('menu of live')
    await tabTo('editor')
    await expect.poll(read).toEqual({ at: 'editor', shown: [] })
  })

  describe('while one zooms out', () => {
    const mark = (id: string, intent: 'fix' | 'keep' | 'idea') =>
      ({
        id,
        canvasId: 'c',
        pageId: 'c:page1',
        frameId: 'one',
        snippet: '',
        from: 'Tester',
        fromUserId: 'u',
        text: 'A note',
        at: 1,
        x: 10,
        y: 10,
        reviewId: 'r',
        intent,
        ink: {
          color: 'red',
          strokes: [
            {
              kind: 'rect',
              points: [
                { x: 10, y: 10 },
                { x: 40, y: 40 },
              ],
            },
          ],
          bbox: { x: 10, y: 10, width: 30, height: 30 },
          frameId: 'one',
        },
        targets: [],
        refs: [],
      }) as unknown as ElementComment

    /** Hold the zoom key of the wheel and turn it, as a person does, until the line itself goes. */
    async function zoomOut() {
      const seen: string[][] = []
      await page.mouse.move(100, 260)
      await page.keyboard.down('Control')
      for (let turn = 0; turn < 60; turn++) {
        /* under 8% a frame that small has no line at all */
        if (!(await page.$('[data-frame-title][data-name="one"]'))) break
        const parts = await partsOf('one')
        if (JSON.stringify(parts) !== JSON.stringify(seen.at(-1))) seen.push(parts)
        await page.mouse.wheel({ deltaY: 6 })
        await nextFrames(page)
      }
      await page.keyboard.up('Control')
      return seen
    }

    it('gives way in the order of the issue, and never cuts the shape', async () => {
      await open([frame('one', 0, { name: 'one', width: 700, locked: true, html: withMeta('doop-github-screen') })], {
        tool: 'mark',
        comments: [mark('a', 'fix'), mark('b', 'keep'), mark('c', 'idea')],
        presences: room({ ...INES, activeFrameId: 'one' }),
        runs: [run('r', { state: 'needs_input', frameIds: ['one'] })],
      })
      await nameLines()
      const seen = await zoomOut()
      const all = ['name', 'lock', 'github', 'agent', 'fix', 'keep', 'idea', 'who', 'status']
      const without = (...gone: string[]) => all.filter((kind) => !gone.includes(kind))
      expect(seen.slice(0, 5)).toEqual([
        all,
        without('github'),
        without('github', 'lock'),
        without('github', 'lock', 'keep'),
        without('github', 'lock', 'keep', 'idea'),
      ])
      for (const parts of seen) expect(parts.at(-1)).toBe('status')
      expect(seen.flat().filter((part) => part.includes('cut'))).toEqual([])
    })

    it('cuts the name, then turns each word into its square, with the words under the pointer', async () => {
      const name = 'Customer Story of the year'
      await open([frame('1', 0, { name }), frame('2', 450, { name }), frame('3', 900, { name })], {
        runs: [{ ...DRAWS.runs[0]!, frameIds: ['1'] }, run('w', { state: 'needs_input', frameIds: ['2'] })],
        presences: room(agentOn('1'), { ...INES, activeFrameId: '3' }),
      })
      const read = () =>
        page.$$eval('[data-frame-title]', (titles) =>
          titles.map((title) => {
            const name = title.querySelector('[data-frame-name]')!
            const mark = title.querySelector<HTMLElement>('[data-slot=row-mark]')
            const css = mark && getComputedStyle(mark)
            return {
              nameCut: name.scrollWidth > name.clientWidth,
              words: title.querySelector('[data-slot=tag]:not(.hidden)')?.textContent ?? null,
              mark: css && [css.backgroundColor, css.borderTopWidth, css.borderTopColor, mark.title],
            }
          }),
        )
      const words = ['Diazo, 3 of 5', 'waits for your answer', 'Inès']
      expect(await read()).toEqual(words.map((words) => ({ nameCut: false, words, mark: null })))

      const seen: Awaited<ReturnType<typeof read>>[] = []
      await page.mouse.move(100, 260)
      await page.keyboard.down('Control')
      for (let turn = 0; turn < 40; turn++) {
        await page.mouse.wheel({ deltaY: 6 })
        await nextFrames(page)
        seen.push(await read())
      }
      await page.keyboard.up('Control')
      for (const [i, colour] of [CYAN, YELLOW, PINK].entries()) {
        const mine = seen.map((all) => all[i]!)
        const cut = mine.findIndex((one) => one.nameCut)
        const folded = mine.findIndex((one) => one.mark)
        expect(cut, words[i]).toBeGreaterThanOrEqual(0)
        expect(folded, words[i]).toBeGreaterThan(cut)
        expect(mine[folded]).toMatchObject({ words: null, mark: [colour, '1px', BLACK, words[i]] })
      }
    })
  })

  describe('in Layers', () => {
    const row = '[data-row-key="one"]'
    const rowParts = () =>
      page.$eval(row, (el) => {
        const at = (selector: string) => el.querySelector(selector)?.getBoundingClientRect()
        const seen = [...el.querySelectorAll<HTMLElement>('button')].filter((b) =>
          b.checkVisibility({ visibilityProperty: true }),
        )
        const toggles = seen.map((b) => [b.getAttribute('aria-label')!, b.getBoundingClientRect()] as const)
        const shape = at('[data-row-status] [data-status]')!
        return {
          before: toggles.filter(([, box]) => box.right <= shape.left).map(([label]) => label),
          after: toggles.filter(([, box]) => box.left >= shape.left).length,
          shape: Math.round(shape.left),
          square: Math.round(at('[data-row-holders] [data-slot=row-mark]')?.left ?? 0),
        }
      })

    it('ends the row, before the squares, and stays where it is when the lock and the eye show', async () => {
      const show = async (locked: boolean) => {
        await open([frame('one', 500, { locked }), frame('two', 950)], {
          presences: room({ ...INES, activeFrameId: 'one' }),
          columnOpen: true,
        })
        await entered(page, row)
        await page.mouse.move(...NOWHERE)
      }
      await show(false)
      const rest = await rowParts()
      expect(rest.square).toBeGreaterThan(rest.shape + 11)
      /* a locked frame shows its lock on any machine */
      await show(true)
      const locked = await rowParts()
      expect(locked).toMatchObject({ shape: rest.shape, square: rest.square, after: 0 })
      expect(locked.before).toContain('Unlock')
      await show(false)
      /* the pointer shows both, where hover styles are on: they are off on a machine with no mouse */
      if (!(await page.evaluate(() => matchMedia('(hover: hover)').matches))) return
      await page.hover(row)
      await nextFrames(page)
      expect(await rowParts()).toEqual({ ...rest, before: ['Lock', 'Hide'], after: 0 })
    })

    it('keeps the status while an agent draws, after the name of the agent', async () => {
      await open([frame('one', 500, { approval: given('changes', 'draft') })], {
        ...DRAWS,
        presences: room(agentOn('one')),
        columnOpen: true,
      })
      await entered(page, row)
      await page.mouse.move(...NOWHERE)
      const read = await page.$eval(row, (el) => {
        const agent = [...el.querySelectorAll('span')].find(
          (s) => s.childElementCount === 0 && s.textContent === 'Diazo',
        )!
        const shape = el.querySelector<SVGElement>('[data-slot=status-shape]')!
        return {
          shape: shape.dataset.shape,
          nameFirst: agent.getBoundingClientRect().right <= shape.getBoundingClientRect().left,
        }
      })
      expect(read).toEqual({ shape: 'disc', nameFirst: true })
    })

    it('has the clock alone for a frame changed since its approval', async () => {
      await open([frame('one', 500, { approval: REOPENED })], { columnOpen: true })
      await entered(page, row)
      const read = await page.$eval(`${row} [data-status]`, (el) => [
        el.textContent,
        el.getAttribute('aria-label'),
        !!el.querySelector('[data-look-again]'),
      ])
      expect(read).toEqual(['', 'Look again', true])
      expect(await tipOf(`${row} [data-status]`)).toBe('Approved by Inès on Dec 12, changed since')
    })
  })

  it('cuts no word of ours, at any size, in Portuguese too', async () => {
    await page.evaluateOnNewDocument(() => localStorage.setItem('doop-locale', 'pt-BR'))
    await open(
      [
        frame('one', 0, { approval: REOPENED }),
        frame('two', 450),
        frame('three', 900, { html: withMeta('doop-sync') }),
      ],
      { runs: [run('w', { state: 'needs_input', frameIds: ['two'] })] },
    )
    expect(await page.$eval('[data-frame-title] [data-status]', (el) => el.textContent)).toBe('Revisar de novo')
    for (const zoom of [1, 0.6, 0.4, 0.2, 0.1]) {
      await set({ viewport: { x: 60, y: 250, zoom } })
      const cut = await cutWords(page, ['one', 'two', 'three', 'Canvas'])
      expect(cut.filter((words) => /Revisar|espera|Sincronizado/.test(words))).toEqual([])
    }
  })
})

/* one person gives a status by hand and another change takes it back, over the real server */
describe.skipIf(!findBrowserPath())('a status somebody gives', { timeout: 60_000 }, () => {
  const SOON = { timeout: 15_000 }
  let rig: EditorRig
  let ines: EditorPerson
  let board: RunBoard

  beforeAll(async () => {
    rig = await EditorRig.start()
    ines = await rig.signUp('ines-status@test.dev', 'Inès')
    board = await RunBoard.open(ines.client, 'Statuses')
  }, 120_000)
  afterEach(() => rig?.closePages())
  afterAll(() => rig?.stop())

  it('changes its shape on the canvas, in Layers and in the settings, and asks to look again after a change', async () => {
    const { id } = await board.addFrame('Pricing')
    const page = await ines.open(board.canvasId)
    await page.locator('[data-frame-title] ::-p-text(Pricing)').click()
    await openSettings(page)
    await page.waitForSelector('[data-frame-status]')
    if (!(await page.$(`[data-row-key="${id}"]`))) await page.keyboard.press('l')
    await page.waitForSelector(`[data-row-key="${id}"]`)
    const places = ['[data-frame-title]', `[data-row-key="${id}"]`, '[data-frame-status]']
    const shapes = () =>
      page.evaluate(
        (places) =>
          places.map((place) => {
            const at = document.querySelector(place)!
            if (at.querySelector('[data-look-again]')) return 'clock'
            return at.querySelector<SVGElement>('[data-slot=status-shape]')?.dataset.shape
          }),
        places,
      )
    expect(await shapes()).toEqual(['ring', 'ring', 'ring'])

    const steps = [
      ['Changes requested', 'disc'],
      ['Ready for review', 'half'],
      ['Implemented', 'square'],
      ['Approved', 'tick'],
    ] as const
    for (const [name, shape] of steps) {
      await page.click('[data-frame-status]')
      const item = await page.waitForSelector(`[role=menuitemradio] ::-p-text(${name})`)
      expect(
        await item!.evaluate((el) => {
          const row = el.closest('[role=menuitemradio]')!
          const mark = row.querySelector<SVGElement>('[data-slot=status-shape]')!
          return [mark.dataset.shape, mark.getBoundingClientRect().right <= el.getBoundingClientRect().left]
        }),
      ).toEqual([shape, true])
      await item!.click()
      await expect.poll(shapes, SOON).toEqual([shape, shape, shape])
    }
    await page.waitForSelector('[role=menu]', { hidden: true })

    /* the settings lie over the end of the title until the frame is fitted beside them */
    await page.keyboard.down('Shift')
    await page.keyboard.press('Digit2')
    await page.keyboard.up('Shift')

    const day = new Date().toLocaleDateString('en', { month: 'short', day: 'numeric' })
    const tip = async () => {
      const box = (await (await page.$('[data-frame-title] [data-status]'))!.boundingBox())!
      await page.mouse.move(box.x + 6, box.y + 60)
      await page.mouse.move(box.x + 6, box.y + 6, { steps: 4 })
      const shown = await page.waitForSelector('[data-slot=tooltip]', { timeout: 2_000 }).catch(() => null)
      return shown?.evaluate((el) => el.textContent)
    }
    await expect.poll(tip, SOON).toBe(`Approved by Inès on ${day}`)

    const changed = await ines.client.req(`/api/frames/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ html: '<h1>Pricing, changed</h1>' }),
    })
    expect(changed.ok).toBe(true)
    await expect.poll(shapes, SOON).toEqual(['clock', 'clock', 'clock'])
    await expect.poll(tip, SOON).toBe(`Approved by Inès on ${day}, changed since`)
    expect(await page.$eval('[data-frame-status]', (el) => el.textContent)).toBe('Look again')
  })
})
