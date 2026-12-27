import { beforeEach, describe, expect, it } from 'vitest'
import type { Frame as Document, Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { nextFrames, pagePerTest } from './browser'
import { canvasFrame } from './canvasPageFixture'
import { headOf } from './rightHeadRig'

/* "Edit text", in the small bar over a text that is picked (DIA-180): the text is being
   edited at once, all of it selected, as after a double click. */

const HTML = `<!doctype html><html><head><style>body { margin: 0; font: 40px/50px sans-serif } h1, p, div { margin: 0; font: inherit; height: 100px }</style></head>
<body><h1 data-doop-id="one">Title</h1><p data-doop-id="lines">First line<br>second line</p><p data-doop-id="bold">Plain and <b>bold</b> words</p><div data-doop-id="card"><span data-doop-id="in" style="display:block">Inside a card</span></div></body></html>`
const TEXTS = [
  ['one line', 'one', 0, 'Title'],
  ['several lines', 'lines', 100, 'First line\nsecond line'],
  ['bold words inside', 'bold', 200, 'Plain and bold words'],
] as const

describe.skipIf(!findBrowserPath())('"Edit text" over what is picked', { timeout: 40_000 }, () => {
  const pages = pagePerTest()
  let page: Page
  let head: ReturnType<typeof headOf>
  let saved: string[]

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(8_000)
    head = headOf(page)
    saved = []
    page.on('request', (request) => {
      if (request.method() === 'PATCH') saved.push(request.postData() ?? '')
    })
  })

  const EDIT = '::-p-xpath(//*[@data-comment-ui]//button[normalize-space(.)="Edit text"])'
  async function open(patch: object = {}) {
    await head.open({
      frames: [{ ...canvasFrame({ id: 'a', name: 'A', x: 0, y: 0, width: 800, height: 400 }), html: HTML, ...patch }],
    })
    await head.at(0.6)
    await page.waitForSelector('[data-frame-surface] iframe')
  }
  /** The document of the frame. */
  const inside = async (): Promise<Document> => await (await page.$('[data-frame-surface] iframe'))!.contentFrame()
  /** Picks an element as a click does, by the store: the way to pick it is another test's. */
  async function pick(id: string) {
    await head.set({
      ...{ selectedId: 'a', selectedIds: ['a'] },
      selectedElement: { frameId: 'a', selector: `[data-doop-id="${id}"]` },
    })
    await page.waitForSelector(EDIT, { visible: true })
    await nextFrames(page)
  }
  /** What is being edited, and what of it is selected. */
  const editing = async () =>
    (await inside()).evaluate(() => ({
      text: (document.activeElement as HTMLElement).isContentEditable
        ? (document.activeElement as HTMLElement).innerText.trim()
        : null,
      selected: getSelection()!.toString().trim(),
    }))

  it.each(TEXTS)('edits %s, all of it selected, by a click and by Enter', async (_, id, _top, words) => {
    await open()
    for (const go of [
      () => page.click(EDIT),
      async () => {
        await page.focus(EDIT)
        await page.keyboard.press('Enter')
      },
    ]) {
      await pick(id)
      await go()
      await expect.poll(editing).toEqual({ text: words, selected: words })
      /* a letter takes the place of the whole text, ⌘Z gives it back */
      await page.keyboard.type('N')
      await expect.poll(async () => (await editing()).text).toBe('N')
      const mod = await page.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))
      await page.keyboard.down(mod)
      /* its own undo, the browser's: a key sent to a page of a Mac does not say which one it is */
      await page.keyboard.press('z', { commands: ['undo'] })
      await page.keyboard.up(mod)
      await expect.poll(async () => (await editing()).text).toBe(words)
      await page.keyboard.press('Escape')
      await expect.poll(async () => (await editing()).text).toBeNull()
    }
  })

  it('does the same as a double click, in a frame that is turned, and saves what is typed', async () => {
    await open({ rotation: 30 })
    await pick('one')
    await page.click(EDIT)
    await expect.poll(editing).toEqual({ text: 'Title', selected: 'Title' })
    await page.keyboard.type('Bonjour')
    await page.keyboard.press('Escape')
    await expect.poll(() => saved.join()).toContain('Bonjour')
  })

  it('takes the first text of a box that has none of its own', async () => {
    await open()
    await pick('card')
    await page.click(EDIT)
    await expect.poll(editing).toEqual({ text: 'Inside a card', selected: 'Inside a card' })
  })

  it.each([
    ['of its own', '<p class="seen">Seen</p>'],
    ['in a line', '<span class="seen">Seen</span>'],
  ])('passes a <style> and what else nobody sees, before a text %s', async (_, text) => {
    /* a frame with a <script> has no "Edit text" */
    const unseen =
      '<style>.seen { color: red }</style><noscript>No script</noscript><svg width="9" height="9"><title>Dot</title></svg>'
    await open({ html: HTML.replace('<body>', `<body><div data-doop-id="mixed">${unseen}${text}</div>`) })
    await pick('mixed')
    await page.click(EDIT)
    await expect.poll(async () => (await editing()).text).toBe('Seen')
    await page.keyboard.type('Bonjour')
    await page.keyboard.press('Escape')
    await expect.poll(() => saved.join()).toContain('Bonjour')
    const html = (JSON.parse(saved.at(-1)!) as { html: string }).html
    expect(html).toContain(unseen)
    expect(html).not.toContain('Seen')
  })

  it('is not there for a text that is locked, in a locked frame or while an agent draws it', async () => {
    const bar = '::-p-xpath(//*[@data-comment-ui]//button[normalize-space(.)="Copy link"])'
    await open()
    await pick('one')
    await head.set({ streams: { a: { agentName: 'Claude Code' } } } as never)
    await page.waitForSelector(EDIT, { hidden: true })
    for (const patch of [{ locked: true }, { html: HTML.replace('<h1 ', '<h1 data-doop-locked="" ') }]) {
      await open(patch)
      await head.set({
        ...{ selectedId: 'a', selectedIds: ['a'] },
        selectedElement: { frameId: 'a', selector: '[data-doop-id="one"]' },
      })
      await page.waitForSelector(bar, { visible: true })
      expect(await page.$(EDIT)).toBeNull()
    }
  })
})
