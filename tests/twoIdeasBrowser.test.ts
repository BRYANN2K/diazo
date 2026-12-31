import type { Page } from 'puppeteer-core'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { findBrowserPath } from '../server/screenshot.ts'
import type { Canvas, ElementComment, Frame } from '../shared/types.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { pinOf, stillBox, THREAD, type Box } from './pinRig.ts'

/* The card that compares two ideas of an agent on the page, over the real server. What the server
   does with them: tests/reviewLoop.test.ts and tests/mcp-comments-write.test.ts. */

const AGENT = 'Claude Code'
const CARD = '[data-idea-card]'
const LINE = '[data-ideas-line]'
const NOTICE = '[data-slot="toast"]'
const PIN = pinOf('Show me two')
const OTHER_PIN = pinOf('And two here')
const at = (which: 'before' | 'A' | 'B') => `[data-compare="${which}"]`
const USE = `${CARD} [data-use-idea]`
const OTHERS = `${CARD} [data-two-others]`

const NOW = 'Record your day'
const HTML = `<body style="margin:0;background:#fff;height:500px"><h1 data-doop-id="title0" style="position:absolute;margin:0;left:40px;top:40px;width:300px;font-size:32px">${NOW}</h1><p data-doop-id="words0" style="position:absolute;left:40px;top:300px">Press once</p></body>`
const idea = (words: string, height: number) =>
  `<h1 style="position:absolute;margin:0;left:40px;top:40px;width:300px;height:${height}px;font-size:40px">${words}</h1>`
const IDEAS = [idea('Talk. Done.', 60), idea('Find it again tonight', 160)]
const line = (says: string) => `<p style="position:absolute;left:40px;top:300px">${says}</p>`
const IDEAS_BELOW = [line('Tap to start'), line('Hold to talk')]

describe.skipIf(!findBrowserPath())('two ideas on the page', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let ann: EditorPerson
  let ben: EditorPerson

  beforeAll(async () => {
    rig = await EditorRig.start({ env: { REQUIRE_EMAIL_VERIFICATION: 'false' } })
    ann = await rig.signUp('ideas-ann@test.dev', 'Ann')
    ben = await rig.signUp('ideas-ben@test.dev', 'Ben')
  }, 120_000)
  afterEach(() => rig.closePages())
  afterAll(() => rig?.stop())

  async function send<T>(path: string, body: object = {}, by = ann): Promise<T> {
    const res = await by.client.post(path, body)
    expect(res.status, path).toBeLessThan(300)
    return (await res.json()) as T
  }

  /** A title with two ideas for it, given to Ann. Ben has the link. */
  async function board(linkAccess: 'edit' | 'comment' = 'edit') {
    const { id } = await send<Canvas>('/api/canvases', { name: 'Ideas' })
    await ann.client.patch(`/api/canvases/${id}`, { linkAccess })
    const place = { x: 0, y: 0, width: 400, height: 500 }
    const frame = await send<Frame>(`/api/canvases/${id}/frames`, { name: 'Record', html: HTML, ...place })
    const tool = (name: string, args: Record<string, unknown>) =>
      rig.callTool(ann, name, { canvas_id: id, agent_name: AGENT, ...args })
    await tool('set_status', { status: 'Looking' })
    const give = async (commentId: string, ideas: string[]) => {
      await tool('get_review', { comment_ids: [commentId], claim: true })
      await tool('reply_to_comment', { comment_id: commentId, text: 'A is loud, B is quiet.', ideas })
    }
    /** A comment on something in a frame, with two ideas for it. */
    const ask = async (frameId: string, elementId: string, text: string, y: number, ideas: string[]) => {
      const comment = await send<ElementComment>(`/api/frames/${frameId}/comments`, {
        selector: `[data-doop-id="${elementId}"]`,
        elementId,
        snippet: '',
        text,
        x: 200,
        y,
        elementOrigin: { x: 40, y: y - 20 },
      })
      await send(`/api/canvases/${id}/asks`, { agent: AGENT, commentIds: [comment.id] })
      await give(comment.id, ideas)
      return comment.id
    }
    const commentId = await ask(frame.id, 'title0', 'Show me two ideas', 60, IDEAS)
    const html = async (nth = 0) => {
      const canvas = (await (await ann.client.get(`/api/canvases/${id}`)).json()) as Canvas
      return canvas.frames[nth]!.html
    }
    /** The same page once more, beside the first one. */
    const secondFrame = () =>
      send<Frame>(`/api/canvases/${id}/frames`, { name: 'Copy', html: HTML, ...place, x: place.width + 100 })
    const edit = (from: string, to: string) =>
      tool('edit_frame_html', { frame_id: frame.id, old_str: from, new_str: to })
    return { id, frameId: frame.id, commentId, html, edit, ask, give, secondFrame }
  }

  /** The words of the page as this person sees it. */
  async function seen(page: Page, nth = 0): Promise<string> {
    const doc = await (await page.$$('[data-frame-surface] iframe'))[nth]?.contentFrame()
    return (await doc?.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').trim())) ?? ''
  }
  const shows = (page: Page, words: string, nth = 0) =>
    expect.poll(() => seen(page, nth), { timeout: 8000 }).toContain(words)
  const focused = (page: Page) =>
    page.evaluate(() => {
      const el = document.activeElement as HTMLElement
      return el.dataset.compare ?? el.innerText
    })
  const chosen = (page: Page) => page.$eval(`${CARD} [data-state="on"]`, (el) => (el as HTMLElement).innerText)
  const words = (page: Page, selector: string) =>
    page.$$eval(selector, (all) => all.map((el) => (el as HTMLElement).innerText.replace(/\s+/g, ' ')))
  const openCard = async (page: Page) => {
    await stillBox(page, PIN)
    await page.click(PIN)
    await page.waitForSelector(CARD)
  }
  /** Every place of the card from now on. One that takes the place of another starts again. */
  const watchCard = (page: Page) =>
    page.evaluate((card) => {
      const places: string[] = []
      let last: Element | null = null
      const look = () => {
        const el = document.querySelector(card)
        if (el !== last) places.length = 0
        last = el
        const box = el?.getBoundingClientRect()
        const place = box && `${Math.round(box.x)}, ${Math.round(box.y)}`
        if (place && place !== places.at(-1)) places.push(place)
        requestAnimationFrame(look)
      }
      look()
      Object.assign(window, { places })
    }, CARD)
  const placesOfCard = (page: Page) => page.evaluate(() => (window as unknown as { places: string[] }).places)
  /** A card comes after 3 s whatever the page has drawn. In this tab these never pass: it comes
   *  because its page is there, or not at all. */
  const neverAnyway = (page: Page) =>
    page.evaluateOnNewDocument(() => {
      if (window !== window.top) return
      const later = window.setTimeout.bind(window)
      const but3s = (run: TimerHandler, ms?: number, ...args: unknown[]) => (ms === 3_000 ? 0 : later(run, ms, ...args))
      Object.assign(window, { setTimeout: but3s })
    })
  /** What one does while a card is open brings another: it has its own idea A on the page, and one place. */
  async function newCard(page: Page, act: () => Promise<unknown>, { says, nth = 0 }: { says: string; nth?: number }) {
    await page.$eval(CARD, (el) => el.setAttribute('data-old-card', ''))
    await act()
    await page.waitForSelector(`${CARD}:not([data-old-card])`, { timeout: 10_000 })
    expect(await seen(page, nth)).toContain(says)
    expect(await words(page, `${CARD} [data-state="on"]`)).toEqual(['Idea A'])
    /* longer than a frame takes to answer */
    await new Promise((done) => setTimeout(done, 600))
    expect(await placesOfCard(page)).toHaveLength(1)
    expect(await seen(page, nth)).toContain(says)
  }
  const meet = (a: Box, b: Box) =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

  it('shows the one that is chosen to one person, beside the thing, and nothing to the other', async () => {
    const { id, html } = await board()
    const [page, other] = [await ann.open(id), await ben.open(id)]
    await page.bringToFront()
    await expect.poll(() => words(page, PIN)).toEqual(['A B'])
    expect(await page.$eval(PIN, (el) => el.getAttribute('aria-label'))).toContain(`two ideas from ${AGENT}`)
    expect((await stillBox(page, PIN)).width).toBe(40)
    await openCard(page)

    expect(await words(page, CARD)).toEqual([
      `A B ${NOW} two ideas from ${AGENT} Before Idea A Idea B Two others Use A`,
    ])
    expect(await words(page, LINE)).toEqual(['Two ideas Tab shows the next one on the page. Enter takes it.'])
    expect(await page.$(THREAD)).toBeNull()
    await shows(page, 'Talk. Done.')
    await page.click(at('B'))
    await shows(page, 'Find it again tonight')
    expect(await words(page, USE)).toEqual(['Use B'])
    /* neither the bigger idea nor the pin is under the card */
    const card = await stillBox(page, CARD)
    const [doc, surface] = [await (await page.$('[data-frame-surface] iframe'))!.contentFrame(), await stillBox(page, '[data-frame-surface] iframe')] // prettier-ignore
    const title = await doc.$eval('h1', (el) => {
      const { x, y, width, height } = el.getBoundingClientRect()
      return { x, y, width, height }
    })
    const scale = surface.width / 400
    const onPage = { x: surface.x + title.x * scale, y: surface.y + title.y * scale, width: title.width * scale, height: title.height * scale } // prettier-ignore
    expect(meet(card, onPage)).toBe(false)
    expect(meet(card, await stillBox(page, PIN))).toBe(false)
    await page.click(at('before'))
    await shows(page, NOW)
    expect(await page.$eval(USE, (el) => (el as HTMLButtonElement).disabled)).toBe(true)
    await page.click(at('A'))
    await shows(page, 'Talk. Done.')
    await stillBox(page, CARD).then((now) => expect(now).toEqual(card))

    expect(await seen(other)).toContain(NOW)
    expect(await html()).toContain(NOW)
    /* a press elsewhere closes it, and the page of now is back */
    await page.mouse.click(700, 120)
    await page.waitForSelector(CARD, { hidden: true })
    await shows(page, NOW)
    expect(await page.$(LINE)).toBeNull()
  })

  it('comes once the page has drawn the idea, and does not move under the pointer', async () => {
    const { id, html } = await board()
    /* what the frame says comes late, as on a busy machine */
    const late = (page: Page) =>
      page.evaluateOnNewDocument(() => {
        if (window !== window.top) return
        const LATE = ['doop:about-at', 'doop:html-result']
        const held = new WeakSet<Event>()
        window.addEventListener(
          'message',
          (e) => {
            const { type } = (e.data ?? {}) as { type?: string }
            if (!type || !LATE.includes(type) || held.has(e)) return
            e.stopImmediatePropagation()
            const again = new MessageEvent('message', { data: e.data, origin: e.origin, source: e.source })
            held.add(again)
            setTimeout(() => window.dispatchEvent(again), 400)
          },
          true,
        )
      })
    const page = await ann.open(id, undefined, late)
    await stillBox(page, PIN)
    await watchCard(page)
    await page.click(PIN)
    await page.waitForSelector(CARD)
    /* a press as soon as it is there, held for longer than an answer of the frame takes */
    const { x, y, width, height } = (await (await page.$(USE))!.boundingBox())!
    await page.mouse.move(x + width / 2, y + height / 2)
    await page.mouse.down()
    await new Promise((done) => setTimeout(done, 1_000))
    expect(await placesOfCard(page)).toHaveLength(1)
    await page.mouse.up()
    await page.waitForSelector(CARD, { hidden: true })
    expect(await html()).toContain('Talk. Done.')
  })

  it('goes from one card to another in the same frame, and takes the idea that it shows', async () => {
    const { id, frameId, html, ask } = await board()
    await ask(frameId, 'words0', 'And two here', 320, IDEAS_BELOW)
    const page = await ann.open(id, undefined, neverAnyway)
    await openCard(page)
    await watchCard(page)
    await newCard(page, () => page.click(OTHER_PIN), { says: `${NOW} Tap to start` })
    /* and back, from its idea B */
    await page.click(at('B'))
    await shows(page, `${NOW} Hold to talk`)
    await newCard(page, () => page.click(PIN), { says: 'Talk. Done. Press once' })
    await newCard(page, () => page.click(OTHER_PIN), { says: `${NOW} Tap to start` })
    await page.click(USE)
    await page.waitForSelector(CARD, { hidden: true })
    await expect.poll(() => html()).toContain('Tap to start')
    expect(await html()).toContain(NOW)
    await shows(page, `${NOW} Tap to start`)
  })

  it('goes from one card to another in a copy of the frame, and gives the first one its page back', async () => {
    const { id, html, ask, secondFrame } = await board()
    /* the same page and the same ideas: only the comment tells one card from the other */
    await ask((await secondFrame()).id, 'title0', 'And two here', 60, IDEAS)
    const page = await ann.open(id, undefined, neverAnyway)
    await openCard(page)
    await watchCard(page)
    await newCard(page, () => page.click(OTHER_PIN), { says: 'Talk. Done.', nth: 1 })
    await shows(page, NOW)
    await newCard(page, () => page.click(PIN), { says: 'Talk. Done.' })
    await shows(page, NOW, 1)
    await newCard(page, () => page.click(OTHER_PIN), { says: 'Talk. Done.', nth: 1 })
    await page.keyboard.press('Escape')
    await page.waitForSelector(CARD, { hidden: true })
    await shows(page, NOW)
    await shows(page, NOW, 1)
    /* it is taken where it was shown */
    await page.click(OTHER_PIN)
    await page.waitForSelector(CARD)
    await page.click(USE)
    await page.waitForSelector(CARD, { hidden: true })
    await expect.poll(() => html(1)).toContain('Talk. Done.')
    expect(await html()).toContain(NOW)
  })

  it('starts again when two others come while it is open', async () => {
    const { id, commentId, html, give } = await board()
    const [page, other] = [await ann.open(id, undefined, neverAnyway), await ben.open(id)]
    const askOthers = async () => {
      await other.bringToFront()
      await openCard(other)
      await other.click(OTHERS)
      await other.waitForSelector(CARD, { hidden: true })
      await page.bringToFront()
    }
    await page.bringToFront()
    await openCard(page)
    await watchCard(page)
    await askOthers()
    await page.click(at('B'))
    await shows(page, 'Find it again tonight')
    const quiet = idea('Say it once', 90)
    await newCard(page, () => give(commentId, [quiet, idea('Never lose it', 60)]), { says: 'Say it once' })
    /* the agent may keep one of the two */
    await askOthers()
    await newCard(page, () => give(commentId, [quiet, idea('All in one place', 60)]), { says: 'Say it once' })
    await page.click(USE)
    await page.waitForSelector(CARD, { hidden: true })
    await expect.poll(() => html()).toContain('Say it once')
    await shows(page, 'Say it once')
  })

  it('puts the idea in the new page when somebody changes it meanwhile', async () => {
    const { id, edit } = await board()
    const page = await ann.open(id)
    await openCard(page)
    await shows(page, 'Talk. Done.')
    await edit('Press once', 'Press twice')
    await shows(page, 'Talk. Done. Press twice')
    await page.click(at('before'))
    await shows(page, `${NOW} Press twice`)
  })

  it('is used with the keyboard alone', async () => {
    const { id, html } = await board()
    const page = await ann.open(id)
    await stillBox(page, PIN)
    await page.focus(PIN)
    await page.keyboard.press('Enter')
    await page.waitForSelector(CARD)
    expect(await focused(page)).toBe('A')
    await page.keyboard.down('Shift')
    await page.keyboard.press('Tab')
    await page.keyboard.up('Shift')
    expect([await focused(page), await chosen(page)]).toEqual(['before', 'Before'])
    await shows(page, NOW)
    /* nothing to take there */
    await page.keyboard.press('Enter')
    for (const [name, says] of [
      ['A', 'Talk. Done.'],
      ['B', 'Find it again tonight'],
    ] as const) {
      // prettier-ignore
      await page.keyboard.press('Tab')
      expect([await focused(page), await chosen(page)]).toEqual([name, `Idea ${name}`])
      await shows(page, says)
    }
    for (const button of ['Two others', 'Use B']) {
      await page.keyboard.press('Tab')
      expect(await focused(page)).toBe(button)
    }
    await page.keyboard.press('Tab')
    expect(await focused(page)).toBe('before')

    await page.keyboard.press('Escape')
    await page.waitForSelector(CARD, { hidden: true })
    await shows(page, NOW)
    expect(await html()).toContain(NOW)
    expect(await page.$eval(PIN, (el) => el === document.activeElement)).toBe(true)
    /* and Enter on an idea takes it */
    await page.keyboard.press('Enter')
    await page.waitForSelector(CARD)
    await page.keyboard.press('Tab')
    await shows(page, 'Find it again tonight')
    await page.keyboard.press('Enter')
    await expect.poll(() => html()).toContain('Find it again tonight')
  })

  it('puts an idea on the page: one notice, no pin, and the other person reads who took it', async () => {
    const { id, html } = await board()
    const [page, other] = [await ann.open(id), await ben.open(id)]
    await openCard(other)
    await page.bringToFront()
    await openCard(page)
    await page.click(USE)
    await page.waitForSelector(CARD, { hidden: true })
    await expect.poll(() => words(page, NOTICE)).toEqual(['Idea A is on the page. Undo'])
    await page.waitForSelector('[data-comment-pin]', { hidden: true })
    expect(await page.$(THREAD)).toBeNull()
    expect(await html()).toContain('Talk. Done.')
    /* the card of the other one gives its place to the thread */
    await other.bringToFront()
    await other.waitForSelector(THREAD)
    expect(await other.$(CARD)).toBeNull()
    expect((await words(other, THREAD))[0]).toContain('Ann took idea A')

    await page.bringToFront()
    await page.click(`${NOTICE} button`)
    await page.waitForSelector(PIN)
    await shows(page, NOW)
    /* two others: the ideas stay, and the pin says that the agent was asked */
    await openCard(page)
    await page.click(OTHERS)
    await page.waitForSelector(CARD, { hidden: true })
    await page.waitForSelector('[data-pin-square] [data-agent-square="waiting"]')
    await openCard(page)
    expect(await page.$(OTHERS)).toBeNull()
    expect(await words(page, USE)).toEqual(['Use A'])
  })

  it('lets a commenter look, and opens the thread from the menu and the list, and on a phone', async () => {
    const { id, html } = await board('comment')
    const page = await ben.open(id)
    await openCard(page)
    expect(await words(page, `${CARD} button`)).toEqual(['Before', 'Idea A', 'Idea B'])
    expect(await words(page, LINE)).toEqual(['Two ideas Tab shows the next one on the page.'])
    await page.keyboard.press('Enter')
    await shows(page, 'Talk. Done.')
    expect(await html()).toContain(NOW)
    await page.click(PIN, { button: 'right' })
    await page.locator('::-p-xpath(//*[@role="menuitem"][starts-with(., "Open")])').click()
    await page.waitForSelector(THREAD)
    expect(await page.$(CARD)).toBeNull()
    await shows(page, NOW)

    const phone = await ann.open(id, { width: 390, height: 844 })
    await stillBox(phone, PIN)
    await phone.click(PIN)
    await phone.waitForSelector(`${THREAD} [data-use-idea="B"]`)
    expect(await phone.$(CARD)).toBeNull()
    expect(await seen(phone)).toContain(NOW)
  })
})
