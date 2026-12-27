import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import { readSliders } from '../shared/sliders.ts'
import type { Frame } from '../shared/types.ts'
import { nextFrames } from './browser.ts'
import { openSettings } from './doors.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import type { Room } from './harness.ts'
import { RunBoard } from './runRig.ts'

/* One row for several frames, pulled with a real pointer in the real editor: three frames picked, and a page of
   five. What is shared is in sharedSliders.test.ts, the keys and the words in sharedTune.test.tsx. */

const SOON = { timeout: 15_000 }
/* fifty frames are saved four at a time: about 10 s here, and up to 30 s on the machines of CI */
const FIFTY_SAVED = { timeout: 120_000 }
const ROW = '[data-tune="shared"] [data-tune-row="--corners"]'
const SQUARE = `${ROW} [role="slider"]`
const NUMBER = `${ROW} [data-tune-number]`
const LINE = '[data-tune-says="pull"]'
const corners = (value: number) =>
  `<style data-doop-slider="Corners" data-by="Claude Code" data-min="0" data-max="40" data-step="1" data-unit="px">:root{--corners:${value}}</style>`
const card = (value: number, body = '<div class="card"></div>') =>
  `<!doctype html><html><head>${corners(value)}<style>body{margin:0;background:#f3ead8}.card{width:200px;height:120px;background:#1f5c43;border-radius:calc(var(--corners)*1px)}</style></head><body>${body}</body></html>`

describe.skipIf(!findBrowserPath())('one slider of several frames', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let maya: EditorPerson
  let agentKey: string
  let board: RunBoard
  let room: Room

  beforeAll(async () => {
    rig = await EditorRig.start()
    maya = await rig.signUp('maya-several@test.dev', 'Maya Olsen')
    agentKey = (await json<{ secret: string }>(maya.client.post('/api/agent-keys', { name: 'drawer' }))).secret
  }, 120_000)
  afterEach(async () => {
    room?.close()
    await rig?.closePages()
  })
  afterAll(() => rig?.stop())

  /* ---- the canvas ---- */

  const json = async <T>(answer: Promise<Response>) => (await (await answer).json()) as T

  /** Frames beside one another, in rows of ten, with these values. */
  async function canvasOf(values: number[], body?: string, more: Partial<Frame> = {}): Promise<Frame[]> {
    board = await RunBoard.open(maya.client, 'Several')
    const frames: Frame[] = []
    for (const [at, value] of values.entries())
      frames.push(
        await json<Frame>(
          maya.client.post(`/api/canvases/${board.canvasId}/frames`, {
            name: `Page ${at + 1}`,
            x: (at % 10) * 340,
            y: Math.floor(at / 10) * 300,
            width: 300,
            height: 240,
            html: card(value, body),
            ...more,
          }),
        ),
      )
    room = await maya.client.room(board.canvasId)
    return frames
  }
  async function agent(name: string, args: Record<string, unknown>) {
    const res = await maya.client.req('/mcp', {
      method: 'POST',
      headers: { Accept: 'application/json, text/event-stream', Authorization: `Bearer ${agentKey}` },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: { agent_name: 'Claude Code', ...args } },
      }),
    })
    const { result } = (await res.json()) as { result: { isError?: boolean } }
    expect(result.isError ?? false).toBe(false)
  }
  const sliderOf = (frame: Frame | undefined) =>
    readSliders(frame?.html ?? '').sliders.find((one) => one.variable === '--corners')
  /** The value in each frame, as the server has it. */
  const saved = async () => {
    const frames = await json<{ frames: Frame[] }>(maya.client.get(`/api/canvases/${board.canvasId}`))
    return frames.frames.map((frame) => sliderOf(frame)?.text ?? null)
  }
  /** What the room said about these frames, by its type. */
  const said = (from: number) => {
    const count: Record<string, number> = {}
    for (const { type } of room.messages.slice(from)) count[type] = (count[type] ?? 0) + 1
    return count
  }

  /* ---- the page ---- */

  async function open(): Promise<Page> {
    const page = await maya.visit(`/c/${board.canvasId}`, { width: 1440, height: 900 }, 'en', {
      'doop:right-column': 'open',
    })
    page.setDefaultTimeout(15_000)
    await page.waitForSelector('[data-frame-name]')
    await openSettings(page)
    return page
  }
  async function pick(page: Page, count: number) {
    for (let at = 0; at < count; at++) {
      if (at) await page.keyboard.down('Shift')
      await (await page.$$('[data-frame-name]'))[at]!.click()
      if (at) await page.keyboard.up('Shift')
    }
    await page.waitForSelector('[data-right-column="frames"]')
    await page.waitForSelector(ROW)
  }
  function savesOf(page: Page) {
    const saves: string[] = []
    page.on('request', (request) => {
      if (request.method() === 'PATCH') saves.push(request.url().split('/').pop()!)
    })
    return saves
  }
  async function press(page: Page, by: number) {
    const { x, y, width } = (await (await page.$(ROW))!.boundingBox())!
    await page.mouse.move(x + 60, y + 21)
    await page.mouse.down()
    await page.mouse.move(x + 60 + by * width, y + 21, { steps: 4 })
    await nextFrames(page)
  }
  const words = (page: Page, selector = ROW) => page.$eval(selector, (el) => el.textContent)
  const now = (page: Page) => page.$eval(SQUARE, (el) => Number(el.getAttribute('aria-valuenow')))
  /** The corner that each live frame draws. */
  const drawn = async (page: Page) =>
    Promise.all(
      (await page.$$('iframe[data-doop-frame]')).map(async (one) => {
        const inside = (await one.contentFrame())!
        return inside.$eval('.card', (el) => getComputedStyle(el).borderTopLeftRadius)
      }),
    )
  async function chord(page: Page, shift = false, key: 'z' | '0' = 'z') {
    const mod = await page.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))
    await page.keyboard.down(mod)
    if (shift) await page.keyboard.down('Shift')
    await page.keyboard.press(key)
    if (shift) await page.keyboard.up('Shift')
    await page.keyboard.up(mod)
  }

  /** ⌘Z and its opposite, once the page is done with the one before: it takes no other meanwhile. */
  async function chordWhenDone(page: Page, shift = false) {
    await page.waitForNetworkIdle({ idleTime: 300 })
    await chord(page, shift)
  }

  /* ---- the tests ---- */

  it('follow the hand in the frames that are picked, from the highest, and go back each to its own', async () => {
    await canvasOf([12, 20, 16, 10])
    const page = await open()
    const saves = savesOf(page)
    await pick(page, 3)
    expect(await words(page, NUMBER)).toBe('12 to 20px')
    expect([await now(page), await page.$eval(SQUARE, (el) => (el as HTMLElement).dataset.tuneSquare)]).toEqual([
      20,
      'left',
    ])
    await press(page, 0.25)
    const value = await now(page)
    expect(value).toBeGreaterThan(25)
    expect(await words(page, NUMBER)).toBe(`${value}px`)
    await expect
      .poll(async () => (await drawn(page)).sort(), SOON)
      .toEqual(['10px', ...Array(3).fill(`${value}px`)].sort())
    expect(await words(page, `${LINE} [data-tune-how]`)).toBe('The 3 frames follow while you pull.')
    expect(saves).toEqual([])
    await page.mouse.up()
    const all = [value, value, value, 10].map(String)
    await expect.poll(saved, SOON).toEqual(all)
    /* the browser tells of a save after the server has it */
    await nextFrames(page)
    expect(saves).toHaveLength(3)
    expect(await page.$(LINE)).toBeNull()

    await chordWhenDone(page)
    await expect.poll(saved, SOON).toEqual(['12', '20', '16', '10'])
    await chordWhenDone(page, true)
    await expect.poll(saved, SOON).toEqual(all)
    await chordWhenDone(page)
    await expect.poll(saved, SOON).toEqual(['12', '20', '16', '10'])
    await expect.poll(() => words(page, NUMBER), SOON).toBe('12 to 20px')
  })

  it('follow on a page of five: one approved, one hidden, a component in each, one that the server refuses', async () => {
    const frames = await canvasOf([12, 20, 12, 12, 12], '<div class="card" data-doop-id="cardel">Hello</div>')
    const { converted } = await json<{ converted: unknown[] }>(
      maya.client.post(`/api/canvases/${board.canvasId}/components`, {
        name: 'Card',
        frameId: frames[0]!.id,
        element: 'cardel',
        replaceMatching: true,
      }),
    )
    expect(converted).toHaveLength(4)
    const components = async () => (await maya.client.get(`/api/canvases/${board.canvasId}/components`)).text()
    const before = await components()
    await maya.client.patch(`/api/frames/${frames[4]!.id}`, { hidden: true })
    const second = (await board.frame(frames[1]!.id))!
    const approved = await maya.client.put(`/api/frames/${second.id}/approval`, {
      status: 'ready_for_dev',
      expectedUpdatedAt: second.updatedAt,
    })
    expect(approved.status).toBe(200)

    const page = await open()
    await page.waitForSelector(ROW)
    const settings = '[data-right-column] [role="tabpanel"][id$="-content-settings"]'
    expect(await page.$$eval(`${settings} h3`, (all) => all.map((el) => el.textContent))).toEqual([
      'Background',
      'Tune the whole app',
    ])
    expect(await words(page, NUMBER)).toBe('12 to 20px')
    const refused = frames[2]!.id
    await page.setRequestInterception(true)
    page.on('request', (request) =>
      request.method() === 'PATCH' && request.url().endsWith(refused)
        ? void request.respond({ status: 403, contentType: 'application/json', body: '{"error":"no"}' })
        : void request.continue(),
    )
    const saves = savesOf(page)
    const from = room.messages.length
    await press(page, 0.25)
    expect(await words(page, `${LINE} [data-tune-how]`)).toBe(
      'The 5 frames follow while you pull. 1 of them is approved, and goes back to review.',
    )
    const value = String(await now(page))
    await page.mouse.up()
    await expect.poll(saved, SOON).toEqual([value, value, '12', value, value])
    await expect
      .poll(() => page.$eval('body', (el) => el.innerText), SOON)
      .toContain('“Corners” could not be changed in Page 3.')
    expect([...saves].sort()).toEqual(frames.map((frame) => frame.id).sort())
    expect((await board.frame(second.id))!.approval?.status).toBe('needs_review')
    expect(await components()).toBe(before)
    /* four frames changed: the room hears of each once, and of no component */
    const { 'frame:updated': updated, component } = said(from)
    expect({ updated, component }).toEqual({ updated: 4, component: undefined })
  })

  it('leave alone a frame that is locked, deleted, drawn or changed by somebody while the hand is down', async () => {
    const frames = await canvasOf([12, 20, 12, 12, 12, 12])
    const page = await open()
    await page.waitForSelector(ROW)
    await press(page, 0.25)
    const value = String(await now(page))
    const how = () => words(page, `${LINE} [data-tune-how]`)
    expect(await how()).toContain('The 6 frames')
    await maya.client.patch(`/api/frames/${frames[0]!.id}`, { locked: true })
    await expect.poll(how, SOON).toContain('The 5 frames')
    await maya.client.delete(`/api/frames/${frames[1]!.id}`)
    await expect.poll(how, SOON).toContain('The 4 frames')
    const drawing = {
      frame_id: frames[2]!.id,
      start: true,
      html_chunk: `<!doctype html><html><head>${corners(7)}</head><body><p>New</p>`,
    }
    await agent('append_frame_html', drawing)
    await expect.poll(how, SOON).toContain('The 3 frames')
    /* "Corners" is a word there now */
    const word = card(0).replace(
      /<style data-doop-slider.*?<\/style>/,
      '<style data-doop-slider="Corners" data-kind="word">:root{--corners:"round"}</style>',
    )
    await maya.client.patch(`/api/frames/${frames[3]!.id}`, { html: word })
    await expect.poll(how, SOON).toContain('The 2 frames')
    /* the hand still has the others */
    expect(String(await now(page))).toBe(value)
    await page.mouse.up()
    await expect.poll(async () => (await saved()).slice(-2), SOON).toEqual([value, value])
    const [locked, , asWord] = await saved()
    expect([locked, asWord]).toEqual(['12', '"round"'])
    await agent('append_frame_html', { frame_id: frames[2]!.id, html_chunk: '</body></html>', done: true })
    expect((await saved())[1]).toBe('7')
  })

  it('make no picture live on a page of fifty, and save a few at a time', { timeout: 300_000 }, async () => {
    await canvasOf(Array.from({ length: 50 }, (_, at) => (at ? 12 : 20)))
    const page = await open()
    await page.waitForSelector(ROW)
    const live = () => page.$$eval('iframe[data-doop-frame]', (all) => all.length)
    /* nearer, so that more frames could be live than the budget lets: from afar they are all pictures */
    await chord(page, false, '0')
    const BUDGET = 12
    await expect.poll(live, SOON).toBe(BUDGET)
    /* counted in the page: a browser tells the end of a request after the page has begun the next one */
    await page.evaluate(() => {
      const send = window.fetch
      const saves = Object.assign(window, { saves: { sent: 0, most: 0 } }).saves
      let underWay = 0
      window.fetch = async (...call) => {
        if (call[1]?.method !== 'PATCH') return send(...call)
        saves.sent++
        saves.most = Math.max(saves.most, ++underWay)
        try {
          return await send(...call)
        } finally {
          underWay--
        }
      }
    })
    await press(page, 0.25)
    expect(await live()).toBe(BUDGET)
    const value = String(await now(page))
    await page.mouse.up()
    await expect.poll(async () => new Set(await saved()), FIFTY_SAVED).toEqual(new Set([value]))
    const { sent, most } = await page.evaluate(
      () => (window as unknown as { saves: { sent: number; most: number } }).saves,
    )
    expect(sent).toBe(50)
    expect(most).toBeLessThanOrEqual(4)
    expect(await live()).toBe(BUDGET)
    await chordWhenDone(page)
    await expect.poll(async () => (await saved()).filter((text) => text === '12').length, FIFTY_SAVED).toBe(49)
  })
})
