import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import type { Frame } from '../shared/types.ts'
import { openSettings } from './doors.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { editFrame, isChatTurn, RunBoard, startDesign } from './runRig.ts'
import type { StubReply } from './stubModel.ts'

/* A slider asked for from under the last one, with real keys on the real server and an agent that
   does what the test says: one that comes while the page is reloaded, one that is asked about first,
   one that never comes. The words and the focus are in tuneAsks.test.tsx, what is sent and each
   state in askForSlider.test.ts. */

const SOON = { timeout: 15_000 }
const slider = (name: string) =>
  `<style data-doop-slider="${name}" data-min="0" data-max="9" data-step="1" data-unit="%">:root{--${name.toLowerCase()}:4}</style>`
const LAKE = `<!doctype html><html><head><title>Lake</title>${slider('Water')}</head><body><h1>Lake</h1></body></html>`
const PLUS = '[data-tune-plus]'
const FIELD = '[data-tune-field] input'
const ASK = '[data-tune-ask]'

describe.skipIf(!findBrowserPath())('a slider one asks for', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let maya: EditorPerson
  let rui: EditorPerson
  let board: RunBoard
  let lake: Frame

  beforeAll(async () => {
    rig = await EditorRig.start()
    ;[maya, rui] = await Promise.all([
      rig.signUp('maya-ask@test.dev', 'Maya Olsen'),
      rig.signUp('rui-ask@test.dev', 'Rui Costa'),
    ])
    await rig.stub.connect(maya.client)
    board = await RunBoard.open(maya.client, 'Lake')
    const add = async (name: string, html: string) =>
      (await (
        await maya.client.post(`/api/canvases/${board.canvasId}/frames`, { name, width: 800, height: 600, html })
      ).json()) as Frame
    lake = await add('Lake', LAKE)
    await add('Other', '<p>Nothing to pull</p>')
    await maya.client.post(`/api/canvases/${board.canvasId}/members`, { email: 'rui-ask@test.dev' })
  }, 120_000)
  afterEach(() => rig?.closePages())
  afterAll(() => rig?.stop())

  async function open(person: EditorPerson): Promise<Page> {
    const path = `/c/${board.canvasId}?frame=${lake.id}`
    const page = await person.visit(path, { width: 1440, height: 900 }, 'en', { 'doop:right-column': 'open' })
    page.setDefaultTimeout(15_000)
    await openSettings(page)
    await page.waitForSelector('[data-tune-row="--water"]')
    return page
  }
  const text = (page: Page, selector: string) =>
    page.$$eval(selector, (all) => all.map((el) => (el as HTMLElement).innerText.replace(/\s+/g, ' ').trim()))
  const rows = (page: Page) =>
    page.$$eval('[data-tune-row]', (all) => all.map((el) => (el as HTMLElement).dataset.tuneRow))
  async function ask(page: Page, words: string) {
    await page.locator(PLUS).click()
    await page.waitForSelector(FIELD)
    await page.keyboard.type(words)
    await page.keyboard.press('Enter')
  }
  /** What the agent answers in its drawing turns, by the slider it was asked for. */
  type Draw = (since: string[]) => StubReply | Promise<StubReply>
  const agent = (draws: Record<string, Draw>) =>
    rig.stub.says((turn) => {
      const chat = isChatTurn(turn)
      const name = Object.keys(draws).find((one) =>
        chat
          ? turn.kickoff.includes(`A slider for ${one}.`)
          : new RegExp(`yours to draw now:\\n.*A slider for ${one}\\.`).test(turn.kickoff),
      )
      if (!name) return { text: 'Nothing to do.' }
      /* it says so at once, and draws nothing */
      if (chat && name === 'trees') return draws[name]!(turn.since)
      return chat ? { calls: [startDesign(`A slider for ${name}`, [lake.id])] } : draws[name]!(turn.since)
    })
  const makes = (name: string) => ({ calls: [editFrame(lake.id, '</head>', `${slider(name)}</head>`)] })

  it('comes in its place, whatever happens to the page meanwhile, and nobody else sees a row', async () => {
    let free = () => {}
    let isAnswered = false
    const held = new Promise<void>((resolve) => (free = resolve))
    agent({
      birds: async (since) => {
        if (since.length) return { text: 'Done.' }
        await held
        return makes('Flock')
      },
      clouds: (since) => {
        if (since.length) return { text: 'Done.' }
        if (isAnswered) return makes('Clouds')
        isAnswered = true
        return { calls: [{ name: 'ask_question', args: { question: 'Which sky?', options: ['Morning', 'Evening'] } }] }
      },
    })
    const page = await open(maya)
    const other = await open(rui)
    const posts: string[] = []
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().endsWith('/chat')) posts.push(request.postData() ?? '')
    })
    const view = () => page.$eval('iframe[title="Lake"]', (el) => JSON.stringify(el.getBoundingClientRect()))
    const before = await view()

    await page.locator(PLUS).click()
    await page.waitForSelector(FIELD)
    await page.keyboard.type('birds')
    expect((await text(page, '[data-tune-says="ask"]'))[0]).toBe(
      'birds Enter Diazo makes the slider, and tries it from one end to the other.',
    )
    await page.keyboard.press('Enter')
    await expect.poll(() => text(page, ASK), SOON).toEqual(['birds Diazo makes it'])
    expect(await page.$('[data-tune-says="ask"]')).toBeNull()
    await ask(page, 'clouds')
    await expect.poll(() => text(page, ASK), SOON).toEqual(['birds Diazo makes it', 'clouds Diazo makes it next'])
    /* neither the tab, nor the camera, nor a conversation moved */
    expect(await view()).toBe(before)
    expect(await page.$('[data-ask-thread]')).toBeNull()
    expect(posts).toHaveLength(2)
    expect(await other.$(ASK)).toBeNull()

    await page.reload()
    await openSettings(page)
    await expect.poll(() => text(page, ASK), SOON).toEqual(['birds Diazo makes it', 'clouds Diazo makes it next'])
    /* something else is picked, and it is found again */
    await page.keyboard.press('Escape')
    await page.waitForSelector('[data-tune-none]')
    await (await page.$$('[data-frame-name]'))[0]!.click()
    await expect.poll(() => text(page, ASK), SOON).toHaveLength(2)

    /* the first comes: its row goes, and the other one stays */
    free()
    await expect.poll(() => rows(page), SOON).toEqual(['--water', '--flock'])
    await expect.poll(() => text(page, ASK), SOON).toEqual(['No slider for clouds Which sky? Morning Evening'])
    await expect.poll(() => rows(other), SOON).toEqual(['--water', '--flock'])
    expect(await other.$(ASK)).toBeNull()

    await page.locator(`${ASK} [data-run-option="Evening"]`).click()
    await expect.poll(() => rows(page), SOON).toEqual(['--water', '--flock', '--clouds'])
    await expect.poll(() => text(page, ASK), SOON).toEqual([])
    const runs = await board.runs()
    expect(runs.map(({ title }) => title).sort()).toEqual(['A slider for birds.', 'A slider for clouds.'])
    expect(runs.every(({ attempt }) => attempt === 1)).toBe(true)
  })

  it('says why it did not come, also after a reload, until it is put away', async () => {
    agent({ trees: () => ({ text: 'There is no tree on this page to move.' }) })
    const page = await open(maya)
    await ask(page, 'trees')
    const over = ['No slider for trees There is no tree on this page to move.']
    await expect.poll(() => text(page, ASK), SOON).toEqual(over)
    await page.reload()
    await openSettings(page)
    await expect.poll(() => text(page, ASK), SOON).toEqual(over)
    await page.locator(`${ASK} button`).click()
    await expect.poll(() => page.$(ASK), SOON).toBeNull()
    await page.reload()
    await openSettings(page)
    await page.waitForSelector('[data-tune-row="--water"]')
    expect(await page.$(ASK)).toBeNull()
    expect((await board.runs()).filter(({ title }) => title.includes('trees'))).toHaveLength(1)
  })
})
