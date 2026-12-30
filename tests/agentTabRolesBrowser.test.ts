import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { KeyInput, Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { nextFrames } from './browser'
import { toRunsAsReader } from './doors'
import { EditorRig, type EditorPerson } from './editorRig'
import { isChatTurn, RunBoard } from './runRig'

/* Who has the conversation in the right column (DIA-94), over the real server:
   an editor has the tab Agent and writes to the agent, somebody who can only
   comment writes to the room, somebody who can only look reads, and a guest has
   neither the conversation nor the comments. */

const COLUMN = '[data-right-column]'
const FIELD = `${COLUMN} [data-ask-field] textarea`
const NAME = `${COLUMN} [data-ask-line] h2`
const CROSS = `${COLUMN} [data-column-close]`
const WHICH_PLAN = { name: 'ask_in_chat', args: { question: 'Which plan leads?', options: ['Monthly', 'Yearly'] } }
const tab = (value: 'settings' | 'agent') => `${COLUMN} [role="tab"][id$="-trigger-${value}"]`

const tabs = (page: Page) =>
  page.$$eval(`${COLUMN} [role="tablist"][aria-label="Right column"] [role="tab"]`, (all) =>
    all.map((one) => `${one.textContent}${one.getAttribute('aria-selected') === 'true' ? ' (open)' : ''}`),
  )
const DESIGN = ['Design (open)', 'Agent']
const AGENT = ['Design', 'Agent (open)']
const name = (page: Page) => page.$eval(NAME, (el) => el.textContent)
const onField = (page: Page) =>
  page.waitForFunction((field) => document.activeElement === document.querySelector(field), {}, FIELD)

async function press(page: Page, key: KeyInput, ...held: KeyInput[]) {
  for (const one of held) await page.keyboard.down(one)
  await page.keyboard.press(key)
  for (const one of held) await page.keyboard.up(one)
  await nextFrames(page)
}

async function close(page: Page) {
  await page.locator(CROSS).click()
  await page.waitForSelector(COLUMN, { hidden: true })
}

describe.skipIf(!findBrowserPath())('the right column and who looks', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let maya: EditorPerson
  let ben: EditorPerson
  let board: RunBoard
  /** a canvas of Ben's own, where he edits */
  let own: RunBoard

  beforeAll(async () => {
    rig = await EditorRig.start()
    maya = await rig.signUp('maya-agent@test.dev', 'Maya')
    ben = await rig.signUp('ben-agent@test.dev', 'Ben')
    await rig.stub.connect(maya.client)
    board = await RunBoard.open(maya.client, 'Shared')
    own = await RunBoard.open(ben.client, 'Own')
    await board.addFrame('Pricing')
    rig.stub.says((turn) => (isChatTurn(turn) ? { calls: [WHICH_PLAN] } : { text: 'Done.' }))
    await board.runOf(await board.ask('Design the pricing'), 'needs_input')
  }, 120_000)
  afterEach(() => rig?.closePages())
  afterAll(() => rig?.stop())

  const link = (linkAccess: 'edit' | 'comment' | 'view') =>
    maya.client.patch(`/api/canvases/${board.canvasId}`, { linkAccess })
  const choose = async (page: Page, value: 'settings' | 'agent') => {
    await page.locator(tab(value)).click()
    await page.waitForSelector(`${tab(value)}[aria-selected="true"]`)
  }

  it('shows an editor the square of the run that waits, and its card opens the tab on it', async () => {
    const page = await maya.open(board.canvasId)
    expect(await tabs(page)).toEqual(DESIGN)
    await page.waitForSelector(`${tab('agent')} [data-slot="row-mark"][data-who="you"]`)
    expect(await page.$eval(tab('agent'), (el) => el.getAttribute('aria-label'))).toBe(
      'Agent, a run waits for an answer',
    )
    await page.locator('[data-run-card="needs_input"] ::-p-text(Answer)').click()
    await page.waitForSelector(`${COLUMN} [data-run-option="Yearly"]`, { visible: true })
    expect(await tabs(page)).toEqual(AGENT)
    /* the square stays while the tab is in view, and the card goes */
    expect(await page.$(`${tab('agent')} [data-slot="row-mark"][data-who="you"]`)).not.toBeNull()
    await page.waitForSelector('[data-run-card]', { hidden: true })
  })

  it('keeps a list open through what the app makes and picks by itself, and forgets it on another canvas', async () => {
    const [frame] = await board.frames()
    const page = await maya.open(board.canvasId)
    const LIST = `${COLUMN} [data-ask-view="comments"]`
    const letGo = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    const count = async () => (await board.frames()).length
    await page.locator('[data-head-comments]').click()
    await page.waitForSelector(LIST, { visible: true })
    const there = async (what: string) => {
      await nextFrames(page)
      expect(await page.$(LIST), what).not.toBeNull()
    }

    /* a corner of the canvas with nothing on it */
    const free = await page.evaluate(() => {
      const empty = (x: number, y: number) => {
        const at = document.elementFromPoint(x, y)
        return !!at?.closest('.stage') && !at.closest('[data-frame-surface], [data-frame-title], [data-comment-ui]')
      }
      for (let y = 100; y < 760; y += 20)
        for (let x = 320; x < 960; x += 20)
          if ([0, 60, 120].every((dx) => [0, 40, 80].every((dy) => empty(x + dx, y + dy)))) return { x, y }
      throw new Error('the frames cover the whole canvas')
    })

    /* a rectangle drawn on the canvas, which is picked once it is there */
    const before = await count()
    await press(page, 'r')
    await page.mouse.move(free.x, free.y)
    await page.mouse.down()
    await page.mouse.move(free.x + 60, free.y + 40, { steps: 5 })
    await page.mouse.up()
    await expect.poll(count).toBe(before + 1)
    await page.waitForSelector('[data-slot="size-tag"]')
    await there('drawn')
    await press(page, 'd', 'Meta')
    await expect.poll(count).toBe(before + 2)
    await there('duplicated')
    await press(page, 'Backspace')
    await expect.poll(count).toBe(before + 1)
    await there('deleted')
    await press(page, 'z', 'Meta')
    await expect.poll(count).toBe(before + 2)
    await there('brought back')
    await board.addFrame('From an agent')
    await expect.poll(count).toBe(before + 3)
    await there('made by an agent')

    /* a comment one leaves on the canvas goes to the list */
    await letGo()
    await press(page, 'm')
    await page.mouse.click(free.x + 110, free.y + 70)
    await page.waitForSelector('[data-comment-ui] textarea')
    await page.keyboard.type('Closer together')
    await press(page, 'Enter', 'Meta')
    await page.waitForSelector(`${LIST} ::-p-text(Closer together)`)
    await press(page, 'Escape')
    await there('commented')

    const go = (path: string) =>
      page.evaluate((path) => {
        history.pushState(null, '', path)
        dispatchEvent(new PopStateEvent('popstate'))
      }, path)
    const other = await RunBoard.open(maya.client, 'Another')
    await go(`/c/${other.canvasId}`)
    await page.waitForSelector(LIST, { hidden: true })
    expect(await tabs(page)).toEqual(DESIGN)
    /* the next canvas opens on Design, though this one is left on Agent */
    await choose(page, 'agent')
    await go(`/c/${board.canvasId}`)
    await page.waitForSelector('[data-frame-title]')
    expect(await tabs(page)).toEqual(DESIGN)

    /* a link to a comment opens its thread on the canvas, and no list */
    const comment = await board.comment('By its link')
    const linked = await maya.open(`${board.canvasId}?comment=${comment.id}`)
    await linked.waitForSelector('[data-comment-popover] ::-p-text(By its link)', { visible: true })
    expect(await tabs(linked)).toEqual(DESIGN)
    /* one to a frame has its settings in view at once */
    const pointed = await maya.open(`${board.canvasId}?frame=${frame!.id}`)
    await pointed.waitForSelector('[data-frame-title]')
    expect(await tabs(pointed)).toEqual(DESIGN)
    await pointed.waitForSelector('[data-right-column="frame"]')
  })

  it('gives somebody who can only comment a column with a name and a cross, whose field writes to the room', async () => {
    await link('comment')
    const runs = (await board.runs()).length
    const page = await ben.open(board.canvasId)
    expect(await page.$(COLUMN)).toBeNull()

    await page.locator('[data-head-comments]').click()
    await page.waitForSelector(`${COLUMN} [data-ask-view="comments"]`, { visible: true })
    expect(await tabs(page)).toEqual([])
    expect(await name(page)).toBe('Comments')
    await close(page)
    await toRunsAsReader(page)
    await expect.poll(() => name(page)).toBe('Runs')
    await close(page)

    await press(page, '/', 'Meta')
    await onField(page)
    expect(await name(page)).toBe('Conversation')
    await close(page)
    await press(page, '/')
    await onField(page)
    await page.keyboard.type('Yearly for me')
    await press(page, 'Enter')
    await expect.poll(async () => (await board.chat()).at(-1)).toMatchObject({ from: 'Ben', text: 'Yearly for me' })
    expect(await board.runs()).toHaveLength(runs)
    /* this browser keeps what it left */
    await close(page)
  })

  it('gives somebody who can only look the threads to read, and no field', async () => {
    await link('view')
    const page = await ben.open(board.canvasId)
    expect(await page.$(COLUMN)).toBeNull()
    for (const held of [[], ['Meta']] as KeyInput[][]) await press(page, '/', ...held)
    expect(await page.$('[data-ask-field]')).toBeNull()
    if (!(await page.$(COLUMN))) await toRunsAsReader(page)
    await page.waitForSelector(COLUMN)
    if (await page.$(`${COLUMN} [data-ask-back]`)) await page.locator(`${COLUMN} [data-ask-back]`).click()
    await expect.poll(() => name(page)).toBe('Conversation')
    const at = await page.waitForSelector(`${COLUMN} :is([data-ask-thread], [data-ask-recent])`)
    if (await at!.evaluate((el) => el.hasAttribute('data-ask-recent'))) await at!.click()
    await page.waitForSelector(`${COLUMN} [data-ask-thread]`)
    expect(await page.$eval(`${COLUMN} [data-ask-thread]`, (el) => el.textContent)).toContain('Which plan leads?')
    expect(await page.$('[data-ask-field]')).toBeNull()
    await close(page)
  })

  it('gives a guest neither the conversation nor the comments', async () => {
    await link('view')
    const page = await (await rig.guest()).open(board.canvasId)
    expect(await page.$('[data-ask-past]')).toBeNull()
    for (const held of [[], ['Meta']] as KeyInput[][]) await press(page, '/', ...held)
    expect(await page.$(`${COLUMN}, [data-ask-field], [data-ask-thread], [data-right-toggle]`)).toBeNull()
    expect(await page.$('[data-head-comments]')).toBeNull()
    expect(await page.$('[data-editor-bar] ::-p-text(Comments)')).toBeNull()
  })

  it('never mixes what this browser keeps of an editor with a canvas where one only reads', async () => {
    await link('comment')
    const kept = (page: Page) => page.evaluate(() => localStorage.getItem('doop:right-column'))

    let page = await ben.open(own.canvasId)
    /* its button writes the choice of an editor */
    for (const _ of ['folds it', 'opens it']) await page.locator('[data-right-toggle]').click()
    const asEditor = await kept(page)
    expect(asEditor).toBe('open')

    page = await ben.open(board.canvasId)
    expect(await page.$(COLUMN)).toBeNull()
    await page.locator('[data-head-comments]').click()
    await page.waitForSelector(COLUMN)
    expect(await kept(page)).toEqual(asEditor)
    /* its own choice, which a reload finds again */
    await page.reload()
    await page.waitForSelector(`${COLUMN} [data-ask-view="comments"]`, { visible: true })
    expect(await tabs(page)).toEqual([])
    await page.locator('[data-right-toggle]').click()
    await page.waitForSelector(COLUMN, { hidden: true })
    expect(await kept(page)).toEqual(asEditor)

    page = await ben.open(own.canvasId)
    await page.waitForSelector(COLUMN)
    expect(await tabs(page)).toEqual(DESIGN)
    await page.locator('[data-right-toggle]').click()
    await page.waitForSelector(COLUMN, { hidden: true })

    page = await ben.open(board.canvasId)
    await page.locator('[data-head-comments]').click()
    await page.waitForSelector(COLUMN)

    page = await ben.open(own.canvasId)
    expect(await page.$(COLUMN)).toBeNull()
    await page.locator('[data-right-toggle]').click()
    await page.waitForSelector(COLUMN)
    expect(await tabs(page)).toEqual(DESIGN)
  })
})
