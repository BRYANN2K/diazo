import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { KeyInput, Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { nextFrames } from './browser'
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
const AGENT = ['Settings', 'Agent (open)']
const SETTINGS = ['Settings (open)', 'Agent']
const name = (page: Page) => page.$eval(NAME, (el) => el.textContent)
const onField = (page: Page) =>
  page.waitForFunction((field) => document.activeElement === document.querySelector(field), {}, FIELD)

async function press(page: Page, key: KeyInput, ...held: KeyInput[]) {
  for (const one of held) await page.keyboard.down(one)
  await page.keyboard.press(key)
  for (const one of held) await page.keyboard.up(one)
  await nextFrames(page)
}

async function fromMore(page: Page, words: string) {
  await page.locator('[data-editor-more]').click()
  await page.locator(`::-p-xpath(//*[starts-with(@role,"menuitem")][.//*[starts-with(.,"${words}")]])`).click()
  await page.waitForSelector('[role="menu"]', { hidden: true })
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
    expect(await tabs(page)).toEqual(SETTINGS)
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

  it('gives somebody who can only comment a column with a name and a cross, whose field writes to the room', async () => {
    await link('comment')
    const runs = (await board.runs()).length
    const page = await ben.open(board.canvasId)
    expect(await page.$(COLUMN)).toBeNull()
    expect(await page.$('[data-right-toggle]')).toBeNull()

    await page.locator('[data-editor-bar] ::-p-text(Comments)').click()
    await page.waitForSelector(`${COLUMN} [data-ask-view="comments"]`, { visible: true })
    expect(await tabs(page)).toEqual([])
    expect(await name(page)).toBe('Comments')
    await close(page)
    await fromMore(page, 'Runs')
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
  })

  it('gives somebody who can only look the threads to read, and no field', async () => {
    await link('view')
    const page = await ben.open(board.canvasId)
    expect(await page.$(COLUMN)).toBeNull()
    for (const held of [[], ['Meta']] as KeyInput[][]) await press(page, '/', ...held)
    expect(await page.$('[data-ask-field]')).toBeNull()
    if (!(await page.$(COLUMN))) await fromMore(page, 'Runs')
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
    for (const held of [[], ['Meta']] as KeyInput[][]) await press(page, '/', ...held)
    expect(await page.$(`${COLUMN}, [data-ask-field], [data-ask-thread], [data-right-toggle]`)).toBeNull()
    expect(await page.$('[data-head-comments]')).toBeNull()
    expect(await page.$('[data-editor-bar] ::-p-text(Comments)')).toBeNull()
  })

  it('never mixes what this browser keeps of an editor with a canvas where one only reads', async () => {
    await link('comment')
    const kept = (page: Page) =>
      page.evaluate(() => [localStorage.getItem('doop:right-tab'), localStorage.getItem('doop:right-column')])

    let page = await ben.open(own.canvasId)
    await choose(page, 'agent')
    const asEditor = await kept(page)
    expect(asEditor[0]).toBe('agent')

    page = await ben.open(board.canvasId)
    expect(await page.$(COLUMN)).toBeNull()
    await page.locator('[data-head-comments]').click()
    await page.waitForSelector(COLUMN)
    expect(await kept(page)).toEqual(asEditor)
    await page.reload()
    /* its name is an ellipsis until the canvas is in, and the role with it */
    await page.waitForFunction(() => {
      const name = document.querySelector('[data-canvas-title]')?.textContent
      return !!name && !name.includes('…')
    })
    await nextFrames(page)
    expect(await page.$(COLUMN)).toBeNull()

    page = await ben.open(own.canvasId)
    await page.waitForSelector(COLUMN)
    expect(await tabs(page)).toEqual(AGENT)
    await page.locator('[data-right-toggle]').click()
    await page.waitForSelector(COLUMN, { hidden: true })

    page = await ben.open(board.canvasId)
    await page.locator('[data-head-comments]').click()
    await page.waitForSelector(COLUMN)

    page = await ben.open(own.canvasId)
    expect(await page.$(COLUMN)).toBeNull()
    await page.locator('[data-right-toggle]').click()
    await page.waitForSelector(COLUMN)
    expect(await tabs(page)).toEqual(AGENT)
  })
})
