import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { KeyInput, Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { nextFrames } from './browser'
import { EditorRig, type EditorPerson } from './editorRig'
import { isChatTurn, RunBoard } from './runRig'

/* Who has Ask in the left column, over the real server: an editor writes to the
   agent, somebody who can only comment writes to the room, somebody who can only
   look reads, and a guest has no such tab. */

const COLUMN = '[data-layers-panel]'
const FIELD = `${COLUMN} [data-ask-field] textarea`
const WHICH_PLAN = { name: 'ask_in_chat', args: { question: 'Which plan leads?', options: ['Monthly', 'Yearly'] } }
const tab = (name: string) => `::-p-xpath(//*[@data-layers-panel]//*[@role="tab"][.="${name}"])`

const tabs = (page: Page) =>
  page.$$eval(`${COLUMN} [role="tablist"][aria-label="Left column"] [role="tab"]`, (all) =>
    all.map((one) => `${one.textContent}${one.getAttribute('aria-selected') === 'true' ? ' (open)' : ''}`),
  )
const onField = (page: Page) =>
  page.waitForFunction((field) => document.activeElement === document.querySelector(field), {}, FIELD)

async function press(page: Page, key: KeyInput, ...held: KeyInput[]) {
  for (const one of held) await page.keyboard.down(one)
  await page.keyboard.press(key)
  for (const one of held) await page.keyboard.up(one)
  await nextFrames(page)
}

describe.skipIf(!findBrowserPath())('Ask in the left column and who looks', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let maya: EditorPerson
  let ben: EditorPerson
  let board: RunBoard

  beforeAll(async () => {
    rig = await EditorRig.start()
    maya = await rig.signUp('maya-ask@test.dev', 'Maya')
    ben = await rig.signUp('ben-ask@test.dev', 'Ben')
    await rig.stub.connect(maya.client)
    board = await RunBoard.open(maya.client, 'Shared')
    await board.addFrame('Pricing')
    rig.stub.says((turn) => (isChatTurn(turn) ? { calls: [WHICH_PLAN] } : { text: 'Done.' }))
    await board.runOf(await board.ask('Design the pricing'), 'needs_input')
  }, 120_000)
  afterEach(() => rig?.closePages())
  afterAll(() => rig?.stop())

  const link = (linkAccess: 'edit' | 'comment' | 'view') =>
    maya.client.patch(`/api/canvases/${board.canvasId}`, { linkAccess })
  const choose = async (page: Page, name: string) => {
    await page.locator(tab(name)).click()
    await page.waitForSelector(tab(name).replace('][.=', '][@aria-selected="true"][.='))
  }

  it('shows an editor the conversation under way, and the card of what waits once it is out of view', async () => {
    const page = await maya.open(board.canvasId)
    await page.waitForSelector(`${COLUMN} [data-ask-thread] [data-run-option="Yearly"]`)
    expect(await tabs(page)).toEqual(['Ask (open)', 'Layers', 'Assets'])
    expect(await page.$('[data-run-card]')).toBeNull()
    await choose(page, 'Assets')
    await page.locator('[data-run-card="needs_input"] ::-p-text(Answer)').click()
    await page.waitForSelector(`${COLUMN} [data-run-option="Yearly"]`, { visible: true })
    expect((await tabs(page)).slice(0, 3)).toEqual(['Ask (open)', 'Layers', 'Assets'])
  })

  it('gives somebody who can only comment the three tabs, the comments and a field that writes to the room', async () => {
    await link('comment')
    const runs = (await board.runs()).length
    const page = await ben.open(board.canvasId)
    expect(await tabs(page)).toEqual(['Ask (open)', 'Layers', 'Assets'])
    for (const from of ['Layers', 'Assets', undefined]) {
      if (from) await choose(page, from)
      else await press(page, 'l')
      await page.locator('[data-editor-bar] ::-p-text(Comments)').click()
      await page.waitForSelector(`${COLUMN} [data-ask-view="comments"]`, { visible: true })
      expect(await tabs(page)).toEqual(['Ask (open)', 'Layers', 'Assets'])
    }
    await choose(page, 'Layers')
    await press(page, '/', 'Meta')
    await onField(page)
    await press(page, 'Escape')
    await choose(page, 'Assets')
    await page.evaluate(() => (document.activeElement as HTMLElement).blur())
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
    expect(await tabs(page)).toEqual(['Ask (open)', 'Layers', 'Assets'])
    const at = await page.waitForSelector(`${COLUMN} :is([data-ask-thread], [data-ask-recent])`)
    if (await at!.evaluate((el) => el.hasAttribute('data-ask-recent'))) await at!.click()
    await page.waitForSelector(`${COLUMN} [data-ask-thread]`)
    expect(await page.$eval(`${COLUMN} [data-ask-thread]`, (el) => el.textContent)).toContain('Which plan leads?')
    await choose(page, 'Layers')
    for (const held of [[], ['Meta']] as KeyInput[][]) await press(page, '/', ...held)
    expect(await tabs(page)).toEqual(['Ask', 'Layers (open)', 'Assets'])
    expect(await page.$('[data-ask-field]')).toBeNull()
  })

  it('has no tab for a guest, who starts on Layers each time', async () => {
    await link('view')
    const guest = await rig.guest()
    const page = await guest.open(board.canvasId)
    expect(await tabs(page)).toEqual(['Layers (open)', 'Assets'])
    for (const held of [[], ['Meta']] as KeyInput[][]) await press(page, '/', ...held)
    expect(await tabs(page)).toEqual(['Layers (open)', 'Assets'])
    expect(await page.$('[data-ask-field], [data-ask-thread]')).toBeNull()
    await choose(page, 'Assets')
    await page.reload()
    await page.waitForSelector(tab('Layers'))
    expect(await tabs(page)).toEqual(['Layers (open)', 'Assets'])
  })
})
