import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { RunBoard } from './runRig.ts'

const YELLOW = 'rgb(255, 255, 45)'
const PINK = 'rgb(243, 196, 212)'
const BLACK = 'rgb(11, 11, 12)'

const MAYA = 'maya-people@test.dev'
const RUI = 'rui-people@test.dev'

/* what one browser does reaches the other through the server */
const SOON = { timeout: 15_000 }

/* two accounts, one of them in two browsers, over the real server: who is
   yellow and who is pink, wherever a person is drawn */
describe.skipIf(!findBrowserPath())('two people on one canvas', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let maya: EditorPerson
  let mayaElsewhere: EditorPerson
  let rui: EditorPerson
  let board: RunBoard

  beforeAll(async () => {
    rig = await EditorRig.start()
    maya = await rig.signUp(MAYA, 'Maya Olsen')
    rui = await rig.signUp(RUI, 'Rui Costa')
    mayaElsewhere = await rig.guest()
    await mayaElsewhere.signIn(MAYA)
    board = await RunBoard.open(maya.client, 'Shared')
    await board.addFrame('Pricing')
    const added = await maya.client.post(`/api/canvases/${board.canvasId}/members`, { email: RUI })
    expect(added.ok).toBe(true)
  }, 120_000)

  afterEach(() => rig?.closePages())
  afterAll(() => rig?.stop())

  const pickPricing = (page: Page) => page.locator('[data-frame-title] ::-p-text(Pricing)').click()
  const squares = (page: Page) =>
    page.evaluate(() => {
      const all = [...document.querySelectorAll('.pick-square')]
      return { count: all.length, colours: [...new Set(all.map((el) => getComputedStyle(el).backgroundColor))] }
    })
  /** The faces inside a part of the page: their letters, colour and roundness. */
  const faces = (page: Page, scope: string) =>
    page.$$eval(`${scope} [data-slot=avatar]`, (all) =>
      all.map((el) => {
        const css = getComputedStyle(el)
        return [el.textContent, css.backgroundColor, css.color, parseFloat(css.borderTopLeftRadius) > 100]
      }),
    )
  const MY_FACE = ['MO', YELLOW, BLACK, true]
  const RUI_FACE = ['RC', PINK, BLACK, true]

  it('shows a frame you picked in pink to another person, and in yellow in your other browser', async () => {
    const here = await maya.open(board.canvasId)
    const there = await mayaElsewhere.open(board.canvasId)
    const theirs = await rui.open(board.canvasId)
    await pickPricing(here)
    await expect.poll(() => squares(here), SOON).toEqual({ count: 4, colours: [YELLOW] })
    await expect.poll(() => squares(there), SOON).toEqual({ count: 4, colours: [YELLOW] })
    await expect.poll(() => squares(theirs), SOON).toEqual({ count: 4, colours: [PINK] })
    expect(await there.$$eval('[data-frame-resize-handle]', (all) => all.length)).toBe(0)

    /* the same three faces at the top of the canvas, each seen from its own side:
       yours, then a number, whose list has them all */
    const everybody = async (page: Page) => {
      await expect
        .poll(async () => (await faces(page, '[data-presence]')).map(([letters]) => letters), SOON)
        .toEqual([expect.any(String), '+2'])
      await page.bringToFront()
      await page.click('[data-everybody]')
      await page.waitForSelector('[data-people-list]')
      return faces(page, '[data-people-list]')
    }
    const seenByMaya = await everybody(here)
    expect(seenByMaya[0]).toEqual(MY_FACE)
    expect(seenByMaya).toHaveLength(3)
    expect(seenByMaya).toEqual(expect.arrayContaining([MY_FACE, MY_FACE, RUI_FACE]))
    const seenByRui = await everybody(theirs)
    expect(seenByRui[0]).toEqual(['RC', YELLOW, BLACK, true])
    expect(seenByRui.slice(1)).toEqual([
      ['MO', PINK, BLACK, true],
      ['MO', PINK, BLACK, true],
    ])
  })

  it('is yellow for you and pink for the other in Share, Home, Settings and a workspace', async () => {
    const page = await maya.open(board.canvasId)
    await page.locator('[data-share]').click()
    await page.waitForFunction(() => document.querySelectorAll('[data-slot=modal] [data-slot=avatar]').length === 2)
    expect(await faces(page, '[data-slot=modal]')).toEqual([MY_FACE, RUI_FACE])

    const home = await maya.visit('/', { width: 1440, height: 900 }, 'en')
    /* the list says who is on each canvas */
    await home.locator('button[aria-label="List view"]').click()
    await home.waitForSelector('[data-slot=avatar-stack] [data-slot=avatar]')
    /* the shared canvas has both, the one an account starts with has its owner */
    await expect.poll(() => faces(home, '[data-slot=avatar-stack]'), SOON).toHaveLength(3)
    expect(await faces(home, '[data-slot=avatar-stack]')).toEqual(expect.arrayContaining([MY_FACE, MY_FACE, RUI_FACE]))

    const settings = await maya.visit('/settings', { width: 1440, height: 900 }, 'en')
    await settings.waitForSelector('[data-slot=avatar]')
    for (const face of await faces(settings, 'body')) expect(face).toEqual(MY_FACE)

    const made = (await (await maya.client.post('/api/workspaces', { name: 'Studio' })).json()) as { id: string }
    const joined = await maya.client.post(`/api/workspaces/${made.id}/members`, { email: RUI })
    expect(joined.ok, await joined.clone().text()).toBe(true)
    const workspace = await maya.visit(`/w/${made.id}?pane=members`, { width: 1440, height: 900 }, 'en')
    await expect
      .poll(() => faces(workspace, '[data-slot=person-row]'), SOON)
      .toEqual(expect.arrayContaining([MY_FACE, RUI_FACE]))
  })

  it('shows names alone in Share to somebody who came by the link, each in the middle of its row', async () => {
    await maya.client.patch(`/api/canvases/${board.canvasId}`, { linkAccess: 'edit' })
    const visitor = await rig.signUp('vera-people@test.dev', 'Vera Lind')
    /** The two people of the window: their words, and how far the name is from the middle of the row. */
    const rows = async (person: EditorPerson) => {
      const page = await person.open(board.canvasId)
      await page.locator('[data-share]').click()
      await page.waitForFunction(() => document.querySelectorAll('[data-slot=modal] [data-slot=avatar]').length === 2)
      return page.$$eval('[data-slot=modal] [data-slot=person-row]:has([data-slot=avatar])', (all) =>
        all.map((row) => {
          const box = row.getBoundingClientRect()
          const [name, ...under] = [...row.children[1]!.children]
          const line = name!.getBoundingClientRect()
          const off = line.top + line.height / 2 - (box.top + box.height / 2)
          return [name!.textContent, under.map((el) => el.textContent), Math.abs(off) < 1]
        }),
      )
    }
    expect(await rows(visitor)).toEqual([
      ['Maya Olsen', [], true],
      ['Rui Costa', [], true],
    ])
    expect(await rows(rui)).toEqual([
      ['Maya Olsen', [MAYA], false],
      ['Rui Costa(you)', [RUI], false],
    ])
  })
})
