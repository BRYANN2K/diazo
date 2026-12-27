import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { HTTPRequest, Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import { readSliders, writeSlider } from '../shared/sliders.ts'
import type { Frame } from '../shared/types.ts'
import { openSettings } from './doors.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { fourThings, HEIGHT, PickedFrame, PLACE, WIDTH } from './gripRig.ts'
import { RunBoard } from './runRig.ts'

/* What an agent asks about a slider that a person has set: Maya set Time to 18:45, Codex would like 16:00 and
   says why, and Rui is there too. On the real server, with real pointers and keys, one page each. The words
   of every kind are in tuneGroup.test.tsx, and what the server keeps in sliderGuard.test.ts. */

const SOON = { timeout: 15_000 }
const TIME = '--time'
const WHY = 'Winter light looks better at 16:00.'
const asking = (value: number, why = WHY) =>
  fourThings().replace(/(data-doop-slider="Time")([^>]*>:root\{--time:)13/, `$1 data-why="${why}"$2${value}`)

describe.skipIf(!findBrowserPath())('the question of an agent, under a slider', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let maya: EditorPerson
  let rui: EditorPerson
  let mayaId: string
  let agentKey: string
  let board: RunBoard
  let frame: Frame

  beforeAll(async () => {
    rig = await EditorRig.start()
    maya = await rig.signUp('maya-question@test.dev', 'Maya Olsen')
    rui = await rig.signUp('rui-question@test.dev', 'Rui Costa')
    const session = (await (await maya.client.get('/api/auth/get-session')).json()) as { user: { id: string } }
    mayaId = session.user.id
    const key = await rui.client.post('/api/agent-keys', { name: 'drawer' })
    agentKey = ((await key.json()) as { secret: string }).secret
  }, 120_000)

  beforeEach(async () => {
    board = await RunBoard.open(maya.client, 'Questions')
    const html = writeSlider(fourThings(), TIME, '18.75', { setBy: mayaId, left: '13' })!
    const body = { name: 'Lake', width: WIDTH, height: HEIGHT, html }
    frame = (await (await maya.client.post(`/api/canvases/${board.canvasId}/frames`, body)).json()) as Frame
    const member = await maya.client.post(`/api/canvases/${board.canvasId}/members`, {
      email: 'rui-question@test.dev',
    })
    expect(member.ok).toBe(true)
  })
  afterEach(() => rig?.closePages())
  afterAll(() => rig?.stop())

  async function open(person: EditorPerson): Promise<Page> {
    const page = await person.visit(`/c/${board.canvasId}?frame=${frame.id}`, { width: 1440, height: 900 }, 'en', {
      'doop:right-column': 'open',
    })
    page.setDefaultTimeout(15_000)
    await openSettings(page)
    await page.waitForSelector(ROW)
    await page.waitForSelector(`[data-grip="${TIME}"]`)
    return page
  }
  const ROW = `[data-tune-row="${TIME}"]`
  const ASKED = `[data-tune-question="${TIME}"]`

  /** What the agent writes, and what its tool answers. */
  async function agent(name: string, args: Record<string, unknown>): Promise<string> {
    const res = await rui.client.req('/mcp', {
      method: 'POST',
      headers: { Accept: 'application/json, text/event-stream', Authorization: `Bearer ${agentKey}` },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: { agent_name: 'Codex', frame_id: frame.id, ...args } },
      }),
    })
    const { result } = (await res.json()) as { result: { isError?: boolean; content: { text?: string }[] } }
    expect(result.isError ?? false).toBe(false)
    return result.content.map(({ text }) => text ?? '').join('\n')
  }
  const saved = async () => {
    const { html, approval } = (await (await maya.client.get(`/api/frames/${frame.id}`)).json()) as Frame
    const { text, left, by, setBy, ask } = readSliders(html).sliders.find((one) => one.variable === TIME)!
    return { text, left, by, setBy, wish: ask?.text ?? null, approval: approval?.status ?? null }
  }
  const HAND = { text: '18.75', left: '13', by: 'Claude Code', setBy: undefined as string | undefined }

  const text = (page: Page, selector: string) => page.$eval(selector, (el) => el.textContent)
  const isAsked = async (page: Page) => !!(await page.$(ASKED))
  const button = (page: Page, words: string) => page.waitForSelector(`${ASKED} ::-p-xpath(.//button[.="${words}"])`)
  const answer = async (page: Page, words: string) => {
    await page.bringToFront()
    await (await button(page, words))!.click()
  }
  const square = (page: Page) =>
    page.$eval(`${ROW} [role="slider"]`, (el) => [
      el.getAttribute('aria-valuenow'),
      (el as HTMLElement).dataset.tuneSquare,
    ])
  const middleOf = (page: Page, selector: string) =>
    page.$eval(selector, (el) => {
      const { x, y, width, height } = el.getBoundingClientRect()
      return { x: x + width / 2, y: y + height / 2 }
    })
  async function chord(page: Page, ...keys: ('Shift' | 'z')[]) {
    await page.bringToFront()
    const mod = await page.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))
    const held = [mod, ...keys.slice(0, -1)] as const
    for (const key of held) await page.keyboard.down(key)
    await page.keyboard.press(keys.at(-1)!)
    for (const key of [...held].reverse()) await page.keyboard.up(key)
  }

  it('shows under the row, on the line and on the canvas, and says whom it asks', async () => {
    const [mine, theirs] = await Promise.all([open(maya), open(rui)])
    expect([await isAsked(mine), await mine.$('[data-title-asks]')]).toEqual([false, null])

    expect(await agent('set_frame_html', { html: asking(16) })).toContain(
      'Time stays at 18:45, set by Maya Olsen. Your 16:00 waits for an answer.',
    )
    await Promise.all([mine.waitForSelector(ASKED), theirs.waitForSelector(ASKED)])

    expect(await text(mine, `${ASKED} [data-tune-why]`)).toBe(`You set Time to 18:45. ${WHY}`)
    expect(await text(theirs, `${ASKED} [data-tune-why]`)).toBe(`Maya Olsen set Time to 18:45. ${WHY}`)
    expect(await text(mine, `${ASKED} [data-tune-asks="you"]`)).toBe('asks you')
    expect(await text(theirs, `${ASKED} [data-tune-asks="others"]`)).toBe('asks Maya Olsen')
    const ground = (page: Page) =>
      page.$eval(`${ASKED} [data-tune-asks]`, (el) => {
        const { backgroundColor, color } = getComputedStyle(el)
        return [backgroundColor, color]
      })
    expect(await ground(mine)).toEqual(['rgb(255, 255, 45)', 'rgb(11, 11, 12)'])
    expect((await ground(theirs))[0]).toBe('rgba(0, 0, 0, 0)')
    for (const page of [mine, theirs])
      expect(await page.$$eval(`${ASKED} button`, (all) => all.map((el) => [el.textContent, el.disabled]))).toEqual([
        ['Move it', false],
        ['Keep mine', false],
      ])

    /* one's own value stays, and the cyan square is where 16:00 is: 11 of the 16 hours */
    expect(await square(mine)).toEqual(['18.75', 'you'])
    const line = await mine.$eval(`${ROW} [data-tune-line]`, (el) => {
      const { x, width } = el.getBoundingClientRect()
      return { x, width }
    })
    const wish = await middleOf(mine, `${ROW} [data-tune-wish]`)
    expect(wish.x).toBeCloseTo(line.x + 5.5 + (line.width - 11) * (11 / 16), 0)

    /* the same on the canvas, on the arc of the sun, and a hand goes through it */
    await mine.bringToFront()
    const picked = new PickedFrame(mine, frame)
    const wanted = await picked.onScreen(PLACE[TIME](16))
    await mine.waitForSelector(`[data-grip-wish="${TIME}"]`)
    const at = await middleOf(mine, `[data-grip-wish="${TIME}"]`)
    expect(Math.hypot(at.x - wanted.x, at.y - wanted.y)).toBeLessThan(1)
    const own = await picked.onScreen(PLACE[TIME](18.75))
    const grip = (await picked.middle(TIME))!
    expect(Math.hypot(grip.x - own.x, grip.y - own.y)).toBeLessThan(1)
    expect(await mine.$$eval('[data-grip-label]', (all) => all.map((el) => el.textContent))).toEqual(['Time16:00 ?'])
    expect(await mine.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[data-grip-wish]'), at)).toBe(
      false,
    )

    /* the yellow square beside the name is for Maya alone */
    for (const mark of ['[data-title-asks]', '[data-row-asks]']) {
      expect(await mine.$eval(mark, (el) => [el.getAttribute('aria-label'), el.getBoundingClientRect().width])).toEqual(
        ['Codex asks you about Time', 10],
      )
      expect(await theirs.$(mark)).toBeNull()
    }
    expect(await text(mine, '[data-question-said]')).toBe(`Codex asks you about Time. ${WHY}`)
  })

  it('“Move it” gives the value to the agent, and ⌘Z gives back all there was, the question too', async () => {
    await agent('set_frame_html', { html: asking(16) })
    const [mine, theirs] = await Promise.all([open(maya), open(rui)])
    await answer(mine, 'Move it')
    await expect.poll(() => isAsked(theirs), SOON).toBe(false)
    expect(await square(mine)).toEqual(['16', 'left'])
    expect(await mine.$(`${ROW} [data-tune-tick]`)).toBeNull()
    expect(await saved()).toMatchObject({ text: '16', left: '16', by: 'Codex', setBy: null, wish: null })

    await chord(mine, 'z')
    await expect.poll(() => isAsked(theirs), SOON).toBe(true)
    expect(await saved()).toMatchObject({ ...HAND, setBy: mayaId, wish: '16' })
    expect(await square(mine)).toEqual(['18.75', 'you'])
    await chord(mine, 'Shift', 'z')
    await expect.poll(() => isAsked(theirs), SOON).toBe(false)
    expect(await saved()).toMatchObject({ text: '16', left: '16', by: 'Codex', setBy: null, wish: null })
  })

  it('“Keep mine” changes nothing, an approved frame stays so, and the same value is not asked for again', async () => {
    const approved = {
      method: 'PUT',
      body: JSON.stringify({ status: 'ready_for_dev', expectedUpdatedAt: frame.updatedAt }),
    }
    expect((await maya.client.req(`/api/frames/${frame.id}/approval`, approved)).ok).toBe(true)
    /* a question alone does not move it either */
    await agent('set_frame_html', { html: asking(16) })
    expect(await saved()).toMatchObject({ wish: '16', approval: 'ready_for_dev' })
    const page = await open(maya)
    await answer(page, 'Keep mine')
    await page.waitForSelector(ASKED, { hidden: true })
    await expect.poll(saved, SOON).toMatchObject({ ...HAND, setBy: mayaId, wish: null, approval: 'ready_for_dev' })
    expect(await square(page)).toEqual(['18.75', 'you'])

    expect(await agent('set_frame_html', { html: asking(16) })).not.toContain('waits for an answer')
    expect((await saved()).wish).toBeNull()

    await chord(page, 'z')
    await page.waitForSelector(ASKED)
    await expect.poll(saved, SOON).toMatchObject({ ...HAND, setBy: mayaId, wish: '16' })
  })

  it('pulling the slider answers too, and ⌘Z brings the question back', async () => {
    await agent('set_frame_html', { html: asking(16) })
    const page = await open(maya)
    const from = await middleOf(page, `${ROW} [role="slider"]`)
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x - 60, from.y, { steps: 4 })
    await page.mouse.up()
    await page.waitForSelector(ASKED, { hidden: true })
    const [value] = await square(page)
    expect(Number(value)).toBeLessThan(18)
    await expect.poll(saved, SOON).toMatchObject({ text: value, left: '13', setBy: mayaId, wish: null })
    await chord(page, 'z')
    await page.waitForSelector(ASKED)
    await expect.poll(saved, SOON).toMatchObject({ ...HAND, setBy: mayaId, wish: '16' })
  })

  it('is on no row of several frames, whose pull answers it, and one ⌘Z gives each frame all it had', async () => {
    const others = await Promise.all(
      ['7', '20'].map(async (hour, at) => {
        const html = writeSlider(fourThings(), TIME, hour, at ? { setBy: mayaId, left: '13' } : { setBy: null })!
        const body = { name: `Lake ${at + 2}`, x: (at + 1) * (WIDTH + 80), width: WIDTH, height: HEIGHT, html }
        return (await (await maya.client.post(`/api/canvases/${board.canvasId}/frames`, body)).json()) as Frame
      }),
    )
    await agent('set_frame_html', { html: asking(16) })
    const all = () =>
      Promise.all(
        [frame, ...others].map(async ({ id }) => {
          const { html } = (await (await maya.client.get(`/api/frames/${id}`)).json()) as Frame
          const { text, setBy, ask } = readSliders(html).sliders.find((one) => one.variable === TIME)!
          return [text, setBy, ask?.text ?? null]
        }),
      )
    const before = await all()
    expect(before).toEqual([
      ['18.75', mayaId, '16'],
      ['7', null, null],
      ['20', mayaId, null],
    ])

    const page = await maya.visit(`/c/${board.canvasId}`, { width: 1440, height: 900 }, 'en', {
      'doop:right-column': 'open',
    })
    page.setDefaultTimeout(15_000)
    await openSettings(page)
    await page.waitForSelector(`[data-tune="shared"] ${ROW}`)
    /* the name of the frame says it, and the row of all three does not */
    await page.waitForSelector('[data-title-asks]')
    expect(await page.$$('[data-title-asks]')).toHaveLength(1)
    const NOWHERE = '[data-tune-wish], [data-tune-question], [data-grip-wish]'
    expect(await page.$(NOWHERE)).toBeNull()

    const from = await middleOf(page, `${ROW} [role="slider"]`)
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x - 90, from.y, { steps: 4 })
    expect(await page.$(NOWHERE)).toBeNull()
    await page.mouse.up()
    const [value] = await square(page)
    expect(Number(value)).toBeLessThan(18)
    await expect.poll(all, SOON).toEqual(before.map(() => [value, mayaId, null]))
    await page.waitForSelector('[data-title-asks]', { hidden: true })

    await chord(page, 'z')
    await expect.poll(all, SOON).toEqual(before)
    await page.waitForSelector('[data-title-asks]')
  })

  it('waits while somebody else pulls the slider, and what they let go of is the answer for everybody', async () => {
    await agent('set_frame_html', { html: asking(16) })
    const [mine, theirs] = await Promise.all([open(maya), open(rui)])
    const areOff = () => mine.$$eval(`${ASKED} button`, (all) => all.map((el) => el.disabled))
    expect(await areOff()).toEqual([false, false])
    await theirs.bringToFront()
    const from = await middleOf(theirs, `${ROW} [role="slider"]`)
    await theirs.mouse.move(from.x, from.y)
    await theirs.mouse.down()
    await theirs.mouse.move(from.x - 120, from.y, { steps: 4 })
    const line = () =>
      mine.evaluate((row) => {
        const has = (part: string) => document.querySelector<HTMLElement>(`${row} ${part}`)
        return [
          has('[role="slider"]')!.dataset.tuneSquare,
          has('[data-tune-hand]')?.textContent,
          !!has('[data-tune-wish]'),
        ]
      }, ROW)
    await expect.poll(line, SOON).toEqual(['others', 'Rui Costa', true])
    expect(await areOff()).toEqual([true, true])
    /* Esc gives the value back, and the question is there to answer again */
    await theirs.keyboard.press('Escape')
    await expect.poll(areOff, SOON).toEqual([false, false])
    await theirs.mouse.up()

    await theirs.mouse.move(from.x, from.y)
    await theirs.mouse.down()
    await theirs.mouse.move(from.x - 120, from.y, { steps: 4 })
    await expect.poll(areOff, SOON).toEqual([true, true])
    await theirs.mouse.up()
    await expect.poll(() => isAsked(mine), SOON).toBe(false)
    expect(await isAsked(theirs)).toBe(false)
    const { text, wish } = await saved()
    expect([Number(text) < 18, wish]).toEqual([true, null])
    await expect.poll(() => square(mine), SOON).toEqual([text, 'others'])
  })

  it('of two people who answer at once the first wins, and the other reads what was answered', async () => {
    await agent('set_frame_html', { html: asking(16) })
    const [mine, theirs] = await Promise.all([open(maya), open(rui)])
    /* Rui's answer is on its way while Maya's arrives */
    const held: HTTPRequest[] = []
    await theirs.setRequestInterception(true)
    theirs.on('request', (request) => {
      if (request.url().endsWith('/sliders/answer')) held.push(request)
      else void request.continue()
    })
    await answer(theirs, 'Move it')
    await expect.poll(() => held.length, SOON).toBe(1)
    await answer(mine, 'Keep mine')
    await expect.poll(async () => (await saved()).wish, SOON).toBeNull()
    await held[0]!.continue()
    await theirs.waitForSelector('::-p-text(Maya Olsen has already kept “Time” at 18:45.)')
    expect(await saved()).toMatchObject({ ...HAND, setBy: mayaId, wish: null })
    expect(await square(theirs)).toEqual(['18.75', 'others'])
  })

  it('cannot be answered in a locked frame, nor while an agent draws it', async () => {
    await agent('set_frame_html', { html: asking(16) })
    const page = await open(maya)
    const areOff = () => page.$$eval(`${ASKED} button`, (all) => all.map((el) => el.disabled))
    expect(await areOff()).toEqual([false, false])
    /* somebody with no account has no answer to give, whatever the page says */
    const { html } = (await (await maya.client.get(`/api/frames/${frame.id}`)).json()) as Frame
    const asked = readSliders(html).sliders.find((one) => one.variable === TIME)!.ask!.at
    const stranger = await rig.guest()
    const refused = await stranger.client.post(`/api/frames/${frame.id}/sliders/answer`, {
      variable: TIME,
      asked,
      answer: 'move',
    })
    expect([401, 403, 404]).toContain(refused.status)
    expect((await saved()).wish).toBe('16')
    await maya.client.req(`/api/frames/${frame.id}`, { method: 'PATCH', body: JSON.stringify({ locked: true }) })
    await expect.poll(areOff, SOON).toEqual([true, true])
    await maya.client.req(`/api/frames/${frame.id}`, { method: 'PATCH', body: JSON.stringify({ locked: false }) })
    await expect.poll(areOff, SOON).toEqual([false, false])

    const [start, rest] = [asking(17).slice(0, 900), asking(17).slice(900)]
    await agent('append_frame_html', { html_chunk: start, start: true })
    await expect.poll(areOff, SOON).toEqual([true, true])
    await agent('append_frame_html', { html_chunk: rest, done: true })
    /* the newest question is the one that waits */
    await expect.poll(async () => (await saved()).wish, SOON).toBe('17')
    await expect.poll(areOff, SOON).toEqual([false, false])
  })
})
