import type { Page } from 'puppeteer-core'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { findBrowserPath } from '../server/screenshot.ts'
import type { Canvas, ElementComment, Frame } from '../shared/types.ts'
import { nextFrames } from './browser.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { pinOf, stillBox, THREAD, THREAD_FIELD, type Box as Area } from './pinRig.ts'
import { screenPixels } from './screenPixels.ts'

/* The list behind @ in the three places where one writes a comment, with real keys, over the
   real server, with agents that called over MCP. Which lines it has for which letters:
   tests/mentionOptions.test.ts. What a name then does: tests/commentReplies.test.ts. */

const LIST = '[data-mention-list]'
const WINDOW = '[data-mark-window]'
const FIELD = `${WINDOW} textarea`
const COLUMN = '[data-right-column]'
const LONG = 'Agent with a name of just forty letters.'
const LONG_PERSON = 'Maria da Conceição Albuquerque de Vasconcelos'
const HELPERS = Array.from({ length: 20 }, (_, i) => `Helper ${i + 1}`)

interface Box {
  left: number
  top: number
  right: number
  bottom: number
}
const boxOf = (page: Page, selector: string): Promise<Box> =>
  page.$eval(selector, (el) => el.getBoundingClientRect().toJSON() as Box)
const apart = (a: Box, b: Box) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top

/** What the list says: each group with its lines, "name, what it says of it". */
const lines = (page: Page) =>
  page.$$eval(`${LIST} [data-mention-group]`, (groups) =>
    groups.map((group) => [
      group.getAttribute('aria-label'),
      ...[...group.querySelectorAll('[data-mention-option]')].map((row) =>
        [row.querySelector('[title]'), row.querySelector('[data-mention-detail]')]
          .map((el) => el?.textContent)
          .join(', '),
      ),
    ]),
  )
const chosen = (page: Page) =>
  page.$eval(`${LIST} [aria-selected="true"]`, (el) => el.getAttribute('data-mention-option'))
const press = async (page: Page, ...keys: Parameters<Page['keyboard']['press']>[0][]) => {
  for (const key of keys) await page.keyboard.press(key)
  await nextFrames(page)
}
const isClosed = (page: Page) => page.waitForSelector(LIST, { hidden: true })
/** The people and the agents come from the server, each in their own time, after the list has opened. */
async function allNames(page: Page) {
  for (const kind of ['person', 'agent']) await page.waitForSelector(`${LIST} [data-mention-group="${kind}"]`)
  await nextFrames(page)
}

/* ---- the names as tags ---- */

const LAYER = '[data-names-behind]'
const GROUNDS = { you: '#ffff2d', others: '#f3c4d4', agent: '#10cbff' }

const channels = (pixel: string) => [1, 3, 5].map((at) => parseInt(pixel.slice(at, at + 2), 16))
const light = (pixel: string) => channels(pixel).reduce((sum, one) => sum + one, 0) / 3
const isNear = (a: string, b: string) => channels(a).every((one, i) => Math.abs(one - channels(b)[i]!) <= 3)

/** Each name of these words, with the colour of the ground that one sees under it, and
 *  whether its letters are black. A name on two lines is there twice. */
async function tagsOnScreen(page: Page, inside: string) {
  const tags = await page.$$eval(`${inside} [data-mention]`, (all) =>
    all.flatMap((el) =>
      [...el.getClientRects()].map(({ x, y, width, height }) => ({ name: el.textContent, x, y, width, height })),
    ),
  )
  const seen: [string | null, string][] = []
  for (const { name, ...area } of tags) {
    const pixels = (await screenPixels(page, area)).flat()
    const ground = Object.entries(GROUNDS).find(
      ([, colour]) => pixels.filter((one) => isNear(one, colour)).length > pixels.length / 3,
    )
    const darkest = Math.min(...pixels.map(light))
    /* the letters are thin: no pixel of them is lighter than the ground, and some are black */
    const isBlack = darkest < 40 && !pixels.some((one) => isNear(one, '#f4f4f5'))
    seen.push([name, `${ground?.[0] ?? 'none'}, ${isBlack ? 'black' : 'not black'}`])
  }
  return seen
}

/** Where each letter is with the tags, and in the same words without one: how far apart, in px.
 *  The browser keeps places in 64ths of one, so two or three of them are its rounding. */
const lettersMoved = (page: Page) =>
  page.$eval(LAYER, (layer) => {
    const words = (box: Element) => {
      const nodes: Text[] = []
      const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT)
      while (walk.nextNode()) nodes.push(walk.currentNode as Text)
      const rects: DOMRect[] = []
      for (const node of nodes)
        for (let at = 0; at < node.length; at++) {
          if (/\s/.test(node.data[at]!)) continue
          const range = document.createRange()
          range.setStart(node, at)
          range.setEnd(node, at + 1)
          rects.push(range.getClientRects()[0] ?? new DOMRect())
        }
      return rects
    }
    const plain = layer.cloneNode(true) as HTMLElement
    plain.firstElementChild!.textContent = layer.textContent
    layer.after(plain)
    const [a, b] = [words(layer), words(plain)]
    plain.remove()
    const far = a.map((one, i) => Math.max(Math.abs(one.x - b[i]!.x), Math.abs(one.y - b[i]!.y)))
    return { letters: a.length === b.length && a.length > 0, far: Math.max(...far) }
  })

/** How many points of the letters are at another place than those that the field itself would
 *  draw: its own letters are shown for one picture, without the layer. */
async function lettersOff(page: Page, field: string): Promise<number> {
  /* the two pictures are of one place: a list that has just opened may still move */
  await stillBox(page, field)
  const box: Area = await page.$eval(field, (el) => {
    const { x, y } = el.getBoundingClientRect()
    /* inside its edge, and without its scroll bar and the button beside its words */
    const [left, beside] = el instanceof HTMLTextAreaElement ? [4, 78] : [8, 16]
    return { x: x + left, y: y + 4, width: el.clientWidth - beside, height: el.clientHeight - 8 }
  })
  const tagged = await screenPixels(page, box)
  const own = await page.addStyleTag({
    content: `${LAYER} { visibility: hidden } ${field} { -webkit-text-fill-color: currentcolor !important }`,
  })
  await nextFrames(page)
  const plain = await screenPixels(page, box)
  await own.evaluate((el) => (el as HTMLElement).remove())
  await nextFrames(page)
  const isOff = (a: string, b: string) => light(a) < 60 && light(b) > 160
  /* a field that shows nothing would have nothing at another place */
  expect(plain.flat().filter((one) => light(one) < 60).length).toBeGreaterThan(40)
  return tagged.flatMap((row, y) => row.filter((one, x) => isOff(one, plain[y]![x]!) || isOff(plain[y]![x]!, one)))
    .length
}

describe.skipIf(!findBrowserPath())('the list behind @', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let maya: EditorPerson
  let cat: EditorPerson
  let noe: EditorPerson
  let secret: string

  beforeAll(async () => {
    rig = await EditorRig.start()
    maya = await rig.signUp('list-maya@test.dev', 'Maya')
    cat = await rig.signUp('list-cat@test.dev', 'Cat')
    noe = await rig.signUp('list-noe@test.dev', 'Noé')
    secret = ((await (await maya.client.post('/api/agent-keys', { name: 'Agents' })).json()) as { secret: string })
      .secret
  }, 120_000)
  afterEach(() => rig.closePages())
  afterAll(() => rig?.stop())

  async function agentCalls(canvasId: string, agent: string, name: string, args: Record<string, unknown>) {
    const res = await maya.client.req('/mcp', {
      method: 'POST',
      headers: { Accept: 'application/json, text/event-stream', Authorization: `Bearer ${secret}` },
      body: JSON.stringify({
        ...{ jsonrpc: '2.0', id: 1, method: 'tools/call' },
        params: { name, arguments: { canvas_id: canvasId, agent_name: agent, ...args } },
      }),
    })
    expect(await res.text()).not.toContain('"isError":true')
  }

  /** A canvas that Noé and Cat share, whose frame Claude Code drew, and these agents beside it. */
  async function board(...agents: string[]) {
    const { id } = (await (await maya.client.post('/api/canvases', { name: 'Names' })).json()) as Canvas
    const url = `/api/canvases/${id}`
    await maya.client.patch(url, { linkAccess: 'comment' })
    await maya.client.post(`${url}/members`, { email: 'list-noe@test.dev' })
    await agentCalls(id, 'Claude Code', 'set_status', { status: 'Drawing' })
    const html = '<body style="margin:0"><h1 style="margin:0;height:300px">Hero</h1><p>Below</p></body>'
    await agentCalls(id, 'Claude Code', 'create_frame', { name: 'Hero', width: 600, height: 560, html })
    for (const agent of agents) await agentCalls(id, agent, 'set_status', { status: 'Looking' })
    const { frames } = (await (await maya.client.get(url)).json()) as { frames: Frame[] }
    const frame = frames[0]!
    const note = async (text: string, y = 60) =>
      (await (
        await cat.client.post(`/api/frames/${frame.id}/comments`, { selector: 'h1', x: 60, y, text })
      ).json()) as ElementComment
    /* a line of the list has its field once somebody answered */
    const answered = async (text: string) => {
      const root = await note(text)
      await cat.client.post(`/api/comments/${root.id}/replies`, { text: 'Like this?' })
    }
    return { id, note, answered }
  }
  type Board = Awaited<ReturnType<typeof board>>

  async function open(who: EditorPerson, { id }: Board, viewport = { width: 1440, height: 900 }) {
    const page = await who.open(id, viewport)
    page.setDefaultTimeout(8_000)
    await page.waitForSelector('[data-frame-surface] iframe')
    return page
  }
  /** Both keys take the one tool. */
  async function takeMark(page: Page, key: 'm' | 'c') {
    await page.keyboard.press(key)
    await page.waitForSelector('[data-tool="mark"][aria-pressed="true"]')
  }
  /** The window for two words on the frame, at this part of its height, after a stroke or a click. */
  async function begin(page: Page, how: 'stroke' | 'click' = 'stroke', at = 0.2) {
    const { x, y, width, height } = await stillBox(page, '[data-frame-surface]')
    const from = { x: x + width * 0.4, y: y + height * at }
    await takeMark(page, how === 'stroke' ? 'm' : 'c')
    if (how === 'stroke') {
      await page.mouse.move(from.x, from.y)
      await page.mouse.down()
      await page.mouse.move(from.x + 60, from.y + 4, { steps: 4 })
      await page.mouse.up()
    } else {
      /* a click that comes before the frame can answer opens nothing */
      const isOpen = async () => {
        await page.mouse.click(from.x, from.y)
        return page.waitForSelector(WINDOW, { timeout: 1_500 }).catch(() => null)
      }
      await expect.poll(isOpen, { timeout: 8_000 }).not.toBeNull()
    }
    await page.waitForFunction((el) => document.activeElement === document.querySelector(el), {}, FIELD)
  }
  async function type(page: Page, text: string) {
    await page.keyboard.type(text)
    await page.waitForSelector(LIST)
    await nextFrames(page)
  }
  /** It is 320px wide, whole in the window of the browser, and not over its field. */
  async function stands(page: Page, field: string) {
    const [list, beside, size] = await Promise.all([
      boxOf(page, LIST),
      boxOf(page, field),
      page.evaluate(() => ({ width: innerWidth, height: innerHeight })),
    ])
    expect(list.right - list.left).toBeCloseTo(320, 0)
    expect([list.left >= 0, list.top >= 0, list.right <= size.width, list.bottom <= size.height]).toEqual(
      Array(4).fill(true),
    )
    expect(apart(list, beside)).toBe(true)
    return list.top >= beside.bottom ? 'under' : 'above'
  }

  it('has the people, the agents, then Diazo and its roles, and the line above the bar says its keys', async () => {
    const page = await open(maya, await board())
    const line = () =>
      page.$eval('[data-tool-line]', (el) => [...el.querySelectorAll('span')].map((part) => part.textContent))
    await takeMark(page, 'm')
    expect(await line()).toEqual(['Mark', 'M', 'Click a thing, or draw on it.'])
    await begin(page)
    await type(page, '@')
    await allNames(page)
    expect(await lines(page)).toEqual([
      ['People', 'Noé, away'],
      ['Your agents', 'Claude Code, drew this page'],
      [
        'Diazo and its roles',
        'Diazo, Generalist designer',
        'UX Lead, Flow, hierarchy, states',
        'Copywriter, Headlines, labels',
        'Brand Compliance, Palette, type, logo',
        'Accessibility, Contrast, focus, size',
        'Visual Polish, Spacing, final detail',
      ],
    ])
    expect(await line()).toEqual(['Mark', '@', 'Type a name. Enter picks the grey line, Esc closes the list.'])
    expect(await stands(page, WINDOW)).toBe('under')

    /* the letters narrow the three groups at once */
    await type(page, 'co')
    expect((await lines(page)).map(([title]) => title)).toEqual(['Your agents', 'Diazo and its roles'])
    expect(await chosen(page)).toBe('agent:Claude Code')
    await press(page, 'Enter')
    await isClosed(page)
    expect(await page.$eval(FIELD, (el) => (el as HTMLTextAreaElement).value)).toBe('@Claude Code ')
    /* the stroke first waits for one more that may join it */
    await expect.poll(line, { timeout: 8_000 }).toEqual(['Mark', 'M', 'It is saved. Draw the next one, or stop here.'])
    await page.waitForSelector(`${WINDOW} ::-p-text(Claude Code will pick this up)`)
  })

  it('goes with the keys: the arrows, Tab, and Escape, which closes the list and nothing else', async () => {
    const on = await board()
    const page = await open(maya, on)
    await begin(page)
    await type(page, 'Bigger @')
    await allNames(page)
    const first = await chosen(page)
    await press(page, 'ArrowUp')
    expect(await chosen(page)).toBe('agent:polish')
    await press(page, 'ArrowDown')
    expect(await chosen(page)).toBe(first)
    await press(page, 'ArrowDown')
    expect(await chosen(page)).toBe('agent:Claude Code')
    /* the field says to a screen reader which line it is on */
    const told = () =>
      page.$eval(FIELD, (el) =>
        document.getElementById(el.getAttribute('aria-activedescendant')!)?.getAttribute('data-mention-option'),
      )
    expect(await told()).toBe('agent:Claude Code')
    await press(page, 'Escape')
    await isClosed(page)
    expect(await page.$eval(FIELD, (el) => [el === document.activeElement, (el as HTMLTextAreaElement).value])).toEqual(
      [true, 'Bigger @'],
    )
    /* Tab picks too, and the keyboard stays in the field */
    await page.keyboard.press('Backspace')
    await type(page, '@cl')
    await press(page, 'Tab')
    await isClosed(page)
    expect(await page.$eval(FIELD, (el) => [el === document.activeElement, (el as HTMLTextAreaElement).value])).toEqual(
      [true, 'Bigger @Claude Code '],
    )
  })

  it('reaches every name of twenty, by the keys and by its letters, and cuts a name of forty', async () => {
    const page = await open(maya, await board(...HELPERS, LONG))
    await begin(page)
    await type(page, '@')
    await page.waitForFunction(
      (list) => document.querySelectorAll(`${list} [data-mention-group="agent"] [data-mention-option]`).length === 22,
      {},
      LIST,
    )
    await allNames(page)
    const names = await page.$$eval(`${LIST} [data-mention-option]`, (all) =>
      all.map((el) => el.getAttribute('data-mention-option')),
    )
    expect(new Set(names).size).toBe(names.length)
    /* each line in turn is the one that Enter picks, and one sees the whole of it */
    for (const name of names) {
      expect(await chosen(page)).toBe(name)
      const isSeen = await page.$eval(`${LIST} [aria-selected="true"]`, (row) => {
        const { left, top, bottom } = row.getBoundingClientRect()
        return [top + 2, bottom - 2].every((y) => row.contains(document.elementFromPoint(left + 40, y)))
      })
      expect([name, isSeen]).toEqual([name, true])
      await press(page, 'ArrowDown')
    }
    await stands(page, WINDOW)

    await type(page, 'forty')
    expect((await lines(page))[0]).toEqual(['Your agents', `${LONG}, connected`])
    const cut = await page.$eval(`${LIST} [title="${LONG}"]`, (el) => {
      const [name, detail] = [el, el.nextElementSibling!].map((part) => part.getBoundingClientRect())
      const row = el.parentElement!.getBoundingClientRect()
      return [name!.right <= detail!.left, detail!.right <= row.right, el.scrollWidth > el.clientWidth]
    })
    expect(cut).toEqual([true, true, true])
    /* nobody has these letters: no list, and Enter closes the window as without one */
    await page.keyboard.type('zzz')
    await isClosed(page)
  })

  it('leaves the line to the keys while the mouse rests on it, and gives it to a mouse that moves', async () => {
    const page = await open(maya, await board(...HELPERS.slice(0, 4)))
    await begin(page)
    await type(page, '@')
    await allNames(page)
    const at = await boxOf(page, `${LIST} [data-mention-option="agent:diazo"]`)
    await press(page, 'Escape')
    await isClosed(page)
    await page.keyboard.press('Backspace')
    /* the mouse waits where the line of Diazo will be */
    await page.mouse.move(at.left + 60, at.top + 10)
    await type(page, '@')
    await allNames(page)
    const first = await chosen(page)
    expect(first).not.toBe('agent:diazo')
    await press(page, 'ArrowDown', 'ArrowDown')
    const third = await chosen(page)
    await nextFrames(page)
    expect(await chosen(page)).toBe(third)
    await page.mouse.move(at.left + 70, at.top + 12, { steps: 3 })
    expect(await chosen(page)).toBe('agent:diazo')
    await page.mouse.click(at.left + 70, at.top + 12)
    await isClosed(page)
    expect(await page.$eval(FIELD, (el) => [el === document.activeElement, (el as HTMLTextAreaElement).value])).toEqual(
      [true, '@diazo '],
    )
  })

  it('picks nothing with the Enter that ends the letters of a composition', async () => {
    const page = await open(maya, await board())
    await begin(page)
    await type(page, '@')
    const keys = await page.createCDPSession()
    await keys.send('Input.imeSetComposition', { text: 'Cl', selectionStart: 2, selectionEnd: 2 })
    await page.waitForFunction(
      (list) => document.querySelector(`${list} [aria-selected="true"]`)?.textContent?.includes('Claude Code'),
      {},
      LIST,
    )
    const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 229 }
    await keys.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...enter })
    await keys.send('Input.insertText', { text: 'Cl' })
    await keys.send('Input.dispatchKeyEvent', { type: 'keyUp', ...enter })
    await nextFrames(page)
    expect(await page.$eval(FIELD, (el) => (el as HTMLTextAreaElement).value)).toBe('@Cl')
    expect(await page.$(LIST)).not.toBeNull()
    await press(page, 'Enter')
    expect(await page.$eval(FIELD, (el) => (el as HTMLTextAreaElement).value)).toBe('@Claude Code ')
  })

  it('stands under or above, whole on the screen, in the window, a thread and the list of a narrow column', async () => {
    const on = await board(...HELPERS.slice(0, 8))
    const page = await open(maya, on)
    await begin(page, 'click', 0.9)
    await type(page, '@')
    await allNames(page)
    await stands(page, WINDOW)
    const [list, bar] = await Promise.all([boxOf(page, LIST), boxOf(page, '[data-bar-dock]')])
    expect(apart(list, bar)).toBe(true)
    await press(page, 'Escape', 'Backspace', 'Escape', 'Escape')
    await page.waitForSelector(WINDOW, { hidden: true })

    await on.answered('Too small')
    await page.locator(pinOf('Too small')).click()
    await page.locator(THREAD_FIELD).click()
    await type(page, '@')
    await allNames(page)
    await stands(page, THREAD_FIELD)
    await press(page, 'Escape')
    await isClosed(page)
    expect(await page.$(THREAD)).not.toBeNull()

    /* the narrowest column there is: floating, with the rulers */
    await page.evaluate(() => {
      localStorage.setItem('doop:panel-layout', 'floating')
      localStorage.setItem('doop:rulers', '1')
    })
    const small = await open(maya, on, { width: 901, height: 700 })
    await small.locator('[data-head-comments]').click()
    const field = `${COLUMN} [data-ask-view="comments"] textarea`
    await small.waitForSelector(field)
    await small.focus(field)
    const width = () => small.$eval(COLUMN, (el) => el.getBoundingClientRect().width)
    await expect.poll(width).toBe(268)
    await type(small, '@')
    await allNames(small)
    await stands(small, field)
    await small.evaluate(() => localStorage.clear())
  })

  it('scrolls and picks under a finger in the sheet of a phone', async () => {
    const on = await board(...HELPERS.slice(0, 8))
    await on.answered('Too small')
    const page = await open(maya, on, { width: 390, height: 844 })
    await page.locator('[data-editor-more]').click()
    await page.locator('[role="menu"] > [role="menuitem"]:last-of-type').click()
    const field = '[data-slot="sheet-content"] textarea'
    await page.locator(field).click()
    await type(page, '@')
    await allNames(page)
    await stands(page, field)
    /* a finger that goes up, then one that presses */
    const { left, top } = await boxOf(page, LIST)
    const finger = await page.touchscreen.touchStart(left + 60, top + 200)
    for (let up = 20; up <= 180; up += 20) await finger.move(left + 60, top + 200 - up)
    await finger.end()
    await page.waitForFunction((list) => document.querySelector(list)!.scrollTop > 100, {}, LIST)
    await page.locator(`${LIST} [data-mention-option="agent:copy"]`).click()
    await isClosed(page)
    expect(await page.$eval(field, (el) => [el === document.activeElement, (el as HTMLTextAreaElement).value])).toEqual(
      [true, '@copy '],
    )
  })

  it('gives somebody who can only comment the people alone, and their words ask nobody', async () => {
    const on = await board()
    const page = await open(cat, on)
    await begin(page, 'click')
    await type(page, '@')
    expect((await lines(page)).map(([title]) => title)).toEqual(['People'])
    await page.keyboard.type('Claude Code bigger')
    await isClosed(page)
    expect(await page.$(`${WINDOW} ::-p-text(will pick this up)`)).toBeNull()
    await press(page, 'Enter')
    await page.waitForSelector(WINDOW, { hidden: true })
    const comments = async () => {
      const room = await maya.client.room(on.id)
      room.close()
      return room.messages.find((m) => m.type === 'init')!.comments as ElementComment[]
    }
    await expect.poll(async () => (await comments())[0]?.text).toBe('@Claude Code bigger')
    expect((await comments())[0]).not.toHaveProperty('forAgent')
  })
  it('draws a name as a tag in the field, and no letter moves for it', async () => {
    await rig.signUp('list-long@test.dev', LONG_PERSON)
    const on = await board('Design Bot')
    await maya.client.post(`/api/canvases/${on.id}/members`, { email: 'list-long@test.dev' })
    await on.answered('Too small')
    const page = await open(maya, on)
    await page.locator(pinOf('Too small')).click()
    await page.locator(THREAD_FIELD).click()
    /* real keys for the first one: no tag, then one, and the keyboard stays */
    await page.keyboard.type('Hey @No')
    expect(await page.$(LAYER)).toBeNull()
    await page.keyboard.type('é and @Claude Code, @Design Bot')
    await page.waitForFunction((el) => document.querySelectorAll(`${el} [data-mention]`).length === 3, {}, LAYER)
    /* the caret is not in a picture: it blinks */
    await page.addStyleTag({ content: 'textarea { caret-color: transparent !important }' })
    expect(await tagsOnScreen(page, LAYER)).toEqual([
      ['@Noé', 'others, black'],
      ['@Claude Code', 'agent, black'],
      ['@Design Bot', 'agent, black'],
    ])
    expect(await page.$eval(THREAD_FIELD, (el) => el === document.activeElement)).toBe(true)

    const write = async (text: string, field = THREAD_FIELD) => {
      await page.$eval(
        field,
        (el, text) => {
          /* the line under a word that is misspelt is the browser's */
          Object.assign(el, { spellcheck: false })
          Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, text)
          el.dispatchEvent(new Event('input', { bubbles: true }))
        },
        text,
      )
      await nextFrames(page)
    }
    for (const text of [
      '(@Noé) two  spaces,  @Maya, and an empty last line\n',
      `A long one ${'abcdefghij'.repeat(6)} @Noé`,
      '👩‍🎨 @Noé 🎉 שלום @Maya مرحبا بالعالم @Noé ok',
      `Could this be softer for @${LONG_PERSON}, please`,
    ]) {
      await write(text)
      const moved = await lettersMoved(page)
      expect([text, moved.letters, moved.far < 0.1, await lettersOff(page, THREAD_FIELD)]).toEqual([
        text,
        true,
        true,
        0,
      ])
    }
    /* a long name breaks with the line, and has its ground on both */
    const long = await tagsOnScreen(page, LAYER)
    expect(long.length).toBeGreaterThan(1)
    expect(new Set(long.map(([, look]) => look))).toEqual(new Set(['others, black']))

    /* past six lines the field scrolls, and the letters go with it to the pixel */
    await write(Array.from({ length: 12 }, (_, i) => `${i} for @Noé and @Maya`).join('\n'))
    for (const top of [0, 37, 90]) {
      await page.$eval(THREAD_FIELD, (el, top) => el.scrollTo({ top }), top)
      await nextFrames(page)
      expect([top, await lettersOff(page, THREAD_FIELD)]).toEqual([top, 0])
    }

    /* in the dark the words around are light, and those on a colour still black */
    await write('@Maya, @Noé, @Claude Code')
    await page.evaluate(() => document.documentElement.classList.add('dark'))
    await nextFrames(page)
    expect((await tagsOnScreen(page, LAYER)).map(([, look]) => look)).toEqual([
      'you, black',
      'others, black',
      'agent, black',
    ])
    /* and what one selects is seen over them */
    for (const isDark of [true, false]) {
      await page.evaluate((isDark) => document.documentElement.classList.toggle('dark', isDark), isDark)
      await page.$eval(THREAD_FIELD, (el) => (el as HTMLTextAreaElement).select())
      await nextFrames(page)
      expect((await tagsOnScreen(page, LAYER)).map(([, look]) => look.split(',')[0])).toEqual(['none', 'none', 'none'])
      /* its letters too: dark on light, or light on dark */
      const { x, y } = await stillBox(page, THREAD_FIELD)
      const letters = (await screenPixels(page, { x: x + 10, y: y + 9, width: 40, height: 18 })).flat().map(light)
      expect(isDark ? Math.max(...letters) : 255 - Math.min(...letters)).toBeGreaterThan(200)
      await page.$eval(THREAD_FIELD, (el) => (el as HTMLTextAreaElement).setSelectionRange(99, 99))
    }

    /* letters that are composed are seen, and the tag is back with the word */
    const keys = await page.createCDPSession()
    await write('@Maya ')
    await page.$eval(THREAD_FIELD, (el) => (el as HTMLTextAreaElement).setSelectionRange(6, 6))
    const ownLetters = () =>
      page.$eval(THREAD_FIELD, (el) => getComputedStyle(el).getPropertyValue('-webkit-text-fill-color'))
    expect(await ownLetters()).toBe('rgba(0, 0, 0, 0)')
    await keys.send('Input.imeSetComposition', { text: 'にほ', selectionStart: 2, selectionEnd: 2 })
    await nextFrames(page)
    expect(await ownLetters()).toBe('rgb(11, 11, 12)')
    await keys.send('Input.insertText', { text: '日本' })
    await nextFrames(page)
    expect([await ownLetters(), await page.$eval(LAYER, (el) => el.textContent)]).toEqual([
      'rgba(0, 0, 0, 0)',
      '@Maya 日本',
    ])

    /* the list's own field, which grows to four lines and then scrolls */
    await write('')
    await page.keyboard.press('Escape')
    await page.locator('[data-head-comments]').click()
    const row = `${COLUMN} [data-ask-view="comments"] textarea`
    await page.locator(row).click()
    await write('Hey @Maya', row)
    expect([await lettersOff(page, row), await tagsOnScreen(page, LAYER)]).toEqual([0, [['@Maya', 'you, black']]])
    await write(`@Maya or @Noé, ${'this is an answer that goes well past the end of its row '.repeat(4)}@Noé ok`, row)
    for (const top of [0, 30]) {
      await page.$eval(row, (el, top) => (el.scrollTop = top), top)
      await nextFrames(page)
      expect([await page.$eval(row, (el) => el.scrollTop), await lettersOff(page, row)]).toEqual([top, 0])
    }
  })

  it('gives the names of one thread their colour, by who reads: in the thread and in the list', async () => {
    const on = await board()
    const { id } = await on.note('@Maya or @Noé, and @Claude Code from somebody who can only comment, a@noé.dev')
    const said = await maya.client.post(`/api/comments/${id}/replies`, {
      text: '@Claude Code softer, for @Noé and @Cat',
    })
    expect(said.status).toBeLessThan(300)
    const look = async (who: EditorPerson) => {
      const page = await open(who, on)
      await page.locator('[data-head-comments]').click()
      /* the names of the people come from the server, after the words */
      await page.waitForFunction((el) => document.querySelectorAll(`${el} [data-mention]`).length === 5, {}, COLUMN)
      const list = await tagsOnScreen(page, COLUMN)
      await page.locator(pinOf('from somebody')).click()
      await page.waitForFunction((el) => document.querySelectorAll(`${el} [data-mention]`).length === 5, {}, THREAD)
      await stillBox(page, THREAD)
      return { list, thread: await tagsOnScreen(page, THREAD) }
    }
    const [mine, his] = [await look(maya), await look(noe)]
    expect(mine.thread).toEqual([
      ['@Maya', 'you, black'],
      ['@Noé', 'others, black'],
      ['@Claude Code', 'agent, black'],
      ['@Noé', 'others, black'],
      ['@Cat', 'others, black'],
    ])
    expect(his.thread.map(([, look]) => look)).toEqual([
      'others, black',
      'you, black',
      'agent, black',
      'you, black',
      'others, black',
    ])
    /* the list has the first words, then the last answer: all there is here */
    expect([mine.list, his.list]).toEqual([mine.thread, his.thread])
  })
})
