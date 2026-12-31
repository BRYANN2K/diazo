import { afterAll, beforeAll, expect, describe, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import type { AskAnswer } from '../shared/asks.ts'
import type { Canvas, ElementComment, Frame } from '../shared/types.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { centre, pinNames, pinOf, pinPoint, stillBox, THREAD, THREAD_FIELD, TIP } from './pinRig.ts'
import { COMMENTS } from './rightHeadRig.ts'

/* What an agent did with a comment, over the real server: its pin turns black and waits for its
   author and for whoever asked, and nobody else, and the one who asked reads one notice. Three
   people look at the canvas, each on a page that stays open. */

const AGENT = 'Claude Code'
const NOTICE = '[data-slot="toast"]'
const DONE = '[data-pin-done]'
const OPEN_AGAIN = '[data-open-again]'
/* the ids a page has (shared/elementId.ts): six letters or figures */
const THINGS = ['title0', 'thing1', 'thing2', 'thing3', 'thing4', 'thing5', 'thing6', 'thing7'] as const
const thing = (id: (typeof THINGS)[number], at: number) =>
  `<button data-doop-id="${id}" style="position:absolute;left:40px;top:${30 + at * 45}px;width:200px;height:30px">${id}</button>`
const HTML = `<body style="margin:0;background:#fff;height:400px">${THINGS.map(thing).join('')}</body>`
const FRAME = { name: 'Hero', x: 0, y: 0, width: 600, height: 400 }
const topOf = (id: (typeof THINGS)[number]) => 45 + THINGS.indexOf(id) * 45

describe.skipIf(!findBrowserPath())('the pin of a comment that an agent solved', { timeout: 90_000 }, () => {
  let rig: EditorRig
  /* ann owns the canvas and asks the agent; ben and cat may only comment */
  let ann: EditorPerson
  let ben: EditorPerson
  let cat: EditorPerson
  let canvasId: string
  let frameId: string
  let pages: { ann: Page; ben: Page; cat: Page }

  beforeAll(async () => {
    rig = await EditorRig.start({ env: { REQUIRE_EMAIL_VERIFICATION: 'false' } })
    ann = await rig.signUp('solved-ann@test.dev', 'Ann')
    ben = await rig.signUp('solved-ben@test.dev', 'Ben')
    cat = await rig.signUp('solved-cat@test.dev', 'Cat')
    canvasId = (await send<Canvas>(ann, '/api/canvases', { name: 'Solved' })).id
    await ann.client.patch(`/api/canvases/${canvasId}`, { linkAccess: 'comment' })
    frameId = (await send<Frame>(ann, `/api/canvases/${canvasId}/frames`, { ...FRAME, html: HTML })).id
    /* it has worked on the canvas, so it can be asked */
    await tool('set_status', { status: 'Looking' })
    pages = { ann: await ann.open(canvasId), ben: await ben.open(canvasId), cat: await cat.open(canvasId) }
  }, 180_000)
  afterAll(() => rig?.stop())

  async function send<T>(by: EditorPerson, path: string, body: object): Promise<T> {
    const res = await by.client.post(path, body)
    expect(res.status, path).toBeLessThan(300)
    return (await res.json()) as T
  }
  const tool = (name: string, args: Record<string, unknown>) =>
    rig.callTool(ann, name, { canvas_id: canvasId, agent_name: AGENT, ...args })
  /** A comment on one of the things, with a point on it or without one. Pins at one point hide each other. */
  const comment = (by: EditorPerson, id: (typeof THINGS)[number], text: string, point = true, x = 140) =>
    send<ElementComment>(by, `/api/frames/${frameId}/comments`, {
      selector: `[data-doop-id="${id}"]`,
      elementId: id,
      snippet: '',
      text,
      /* clicked on the thing, which is where the page has it */
      ...(point ? { x, y: topOf(id), elementOrigin: { x: 40, y: topOf(id) - 15 } } : {}),
    })
  /** Ann asks the agent for these, and it takes them. */
  async function give(...comments: ElementComment[]) {
    const commentIds = comments.map((c) => c.id)
    const { asked } = await send<AskAnswer>(ann, `/api/canvases/${canvasId}/asks`, { agent: AGENT, commentIds })
    expect(asked).toHaveLength(commentIds.length)
    await tool('get_review', { comment_ids: commentIds, claim: true })
  }
  const solve = (c: ElementComment, done?: string) =>
    tool('resolve_comment', { comment_id: c.id, ...(done ? { done } : {}) })
  const remove = (id: (typeof THINGS)[number]) =>
    tool('edit_frame_html', { frame_id: frameId, old_str: thing(id, THINGS.indexOf(id)), new_str: '' })
  /* the time of a solve is told from a second on */
  const aSecond = () => new Promise((done) => setTimeout(done, 1100))

  const words = (page: Page, selector: string) =>
    page.$$eval(selector, (all) => all.map((el) => (el as HTMLElement).innerText))
  /** The words of the notice, without the one to press. */
  const notice = (page: Page, pattern: RegExp) =>
    expect
      .poll(async () => (await words(page, NOTICE)).map((said) => said.replace(/\s*Undo$/, '')).join(' | '), {
        timeout: 8000,
      })
      .toMatch(pattern)
  const donePins = (page: Page) =>
    page.$$eval(DONE, (all) => all.map((el) => el.getAttribute('aria-label')!.split(':')[1]!.split('.')[0]!.trim()))
  const expectDone = (page: Page, wanted: string[]) =>
    expect.poll(async () => (await donePins(page)).sort()).toEqual([...wanted].sort())

  it('turns black where it was, for its author and for who asked, with one notice', async () => {
    const bigger = await comment(ben, 'title0', 'Too small')
    const gone = await comment(ben, 'thing1', 'Remove this')
    const corner = [await comment(ben, 'thing2', 'And this', false), await comment(ben, 'thing3', 'That too', false)]
    const softer = await comment(ann, 'thing4', 'Softer words')
    const all = [bigger, gone, ...corner, softer]
    /* one with no point of its own stands on its thing while the thing is there */
    for (const page of Object.values(pages))
      await expect.poll(async () => (await pinNames(page)).length).toBe(all.length)
    const places = async () => {
      const at = []
      for (const said of ['Too small', 'Remove this']) at.push(await pinPoint(pages.ben, said, 'click'))
      return at.flatMap(({ x, y }) => [Math.round(x), Math.round(y)])
    }
    const before = await places()

    await give(...all)
    await solve(bigger, 'Made the title bigger.')
    for (const [id, c] of [
      ['thing1', gone],
      ['thing2', corner[0]!],
      ['thing3', corner[1]!],
    ] as const) {
      await remove(id)
      await solve(c)
    }
    await solve(softer, 'Softened them.')

    /* one notice, for who asked, and nobody else */
    await notice(pages.ann, /Claude Code solved 5 comments/)
    expect((await words(pages.ann, NOTICE)).filter((said) => said.includes(AGENT))).toHaveLength(1)
    for (const page of [pages.ben, pages.cat]) expect(await words(page, NOTICE)).toEqual([])
    expect(await pages.ann.evaluate(() => document.body.innerText)).not.toContain('Saved to Memory')

    await expectDone(pages.ben, ['Too small', 'Remove this', 'And this', 'That too'])
    await expectDone(pages.ann, ['Too small', 'Remove this', 'And this', 'That too', 'Softer words'])
    await expect.poll(() => pinNames(pages.cat)).toEqual([])
    /* the count of open comments has none of them */
    expect((await pages.ann.$eval(COMMENTS, (el) => el.textContent))!.trim()).toBe('')

    /* the same place, also for the one whose thing is gone: where one had clicked */
    expect(await places()).toEqual(before)
    const look = await pages.ben.$eval(pinOf('Too small'), (el) => {
      const { backgroundColor, color } = getComputedStyle(el)
      return { backgroundColor, color, ticks: el.querySelectorAll('svg').length, says: el.getAttribute('aria-label') }
    })
    expect(look).toMatchObject({ backgroundColor: 'rgb(11, 11, 12)', color: 'rgb(255, 255, 255)', ticks: 1 })
    expect(look.says).toContain(`Solved by ${AGENT}`)

    /* those with no point of their own stand side by side at the corner of the frame */
    const [first, second] = [await stillBox(pages.ben, pinOf('And this')), await stillBox(pages.ben, pinOf('That too'))]
    expect(Math.abs(first.x - second.x)).toBeGreaterThanOrEqual(first.width)
    expect(Math.round(first.y)).toBe(Math.round(second.y))
  })

  it('says under the pointer who did it, when, and what', async () => {
    for (const [said, did] of [
      ['Too small', 'Made the title bigger.'],
      ['Remove this', 'Done, without a word.'],
    ] as const) {
      const at = centre(await stillBox(pages.ben, pinOf(said)))
      await pages.ben.mouse.move(at.x, at.y)
      await pages.ben.waitForFunction(
        (tip, text) => document.querySelector(tip)?.textContent?.includes(text),
        {},
        TIP,
        did,
      )
      const [tip] = await words(pages.ben, TIP)
      expect(tip).toMatch(/^Claude Code, (just now|\d+s ago|\d+ min ago)\n/)
      await pages.ben.mouse.move(1000, 800, { steps: 5 })
      await pages.ben.waitForSelector(TIP, { hidden: true })
    }
  })

  it('is hidden by ⇧C with the other pins', async () => {
    const press = async () => {
      await pages.ben.keyboard.down('Shift')
      await pages.ben.keyboard.press('C')
      await pages.ben.keyboard.up('Shift')
    }
    await press()
    await expectDone(pages.ben, [])
    await press()
    await expectDone(pages.ben, ['Too small', 'Remove this', 'And this', 'That too'])
  })

  it('opens its thread with a click, and is gone once it was closed, in every tab, after a reload too', async () => {
    const other = await ben.open(canvasId)
    await expectDone(other, ['Too small', 'Remove this', 'And this', 'That too'])
    await pages.ben.bringToFront()
    await stillBox(pages.ben, pinOf('Too small'))
    await pages.ben.click(pinOf('Too small'))
    await pages.ben.waitForSelector(THREAD)
    const [thread] = await words(pages.ben, THREAD)
    expect(thread).toContain('Made the title bigger.')
    expect(thread).toMatch(/Solved by Claude Code, (just now|\d+s ago|\d+ min ago)/)
    expect(await pages.ben.$(`${THREAD} ${OPEN_AGAIN}`)).not.toBeNull()
    /* a black pin is no way to answer */
    expect(await pages.ben.$(THREAD_FIELD)).toBeNull()

    await pages.ben.keyboard.press('Escape')
    await pages.ben.waitForSelector(THREAD, { hidden: true })
    const left = ['Remove this', 'And this', 'That too']
    await expectDone(pages.ben, left)
    await expectDone(other, left)
    await pages.ben.reload()
    await pages.ben.waitForSelector(DONE)
    await expectDone(pages.ben, left)
    /* what one of them has seen says nothing of the other */
    await pages.ann.reload()
    await pages.ann.waitForSelector(DONE)
    await expectDone(pages.ann, ['Too small', ...left, 'Softer words'])
    await other.close()
  })

  it('says in the notice how long one took, and how many are still open', async () => {
    await pages.ann.bringToFront()
    const dark = await comment(ben, 'thing5', 'Too dark')
    await give(dark)
    await aSecond()
    await solve(dark, 'Lighter now.')
    await notice(pages.ann, /Claude Code solved 1 comment in \d+ seconds?$/)

    const own = await comment(ann, 'thing6', 'Too wide')
    await give(own)
    await aSecond()
    await solve(own, 'Narrower.')
    await notice(pages.ann, /Claude Code solved your comment in \d+ seconds?$/)

    const three = [
      await comment(ben, 'title0', 'Four'),
      await comment(ben, 'thing6', 'Five'),
      await comment(ben, 'thing7', 'Six'),
    ]
    await give(...three)
    for (const c of three) await solve(c, 'Done.')
    await notice(pages.ann, /Claude Code solved 3 comments$/)

    const two = [await comment(ben, 'title0', 'One'), await comment(ben, 'thing6', 'Two')]
    const stays = await comment(ben, 'thing7', 'Three')
    await give(...two, stays)
    for (const c of two) await solve(c, 'Done.')
    await tool('resolve_comment', { comment_id: stays.id, not_done: 'This comes from the code of the app.' })
    await notice(pages.ann, /Claude Code solved 2 comments\. 1 is still open\./)
    for (const page of [pages.ben, pages.cat]) expect(await words(page, NOTICE)).toEqual([])
  })

  describe('the page before it, from the menu of its pin', () => {
    const LOOK = '[data-look-before]'
    const PUT = '[data-put-back]'
    const READY = `${LOOK}:not([aria-disabled])`
    const UNDO = `${NOTICE} [data-notice-action] button`
    const shown = async (page: Page) => {
      const frame = await (await page.$('iframe[title="Hero"]'))!.contentFrame()
      return frame!.evaluate(() => document.querySelector('[data-doop-id="thing7"]')?.textContent)
    }
    const says = (page: Page, words: string) => expect.poll(() => shown(page)).toBe(words)
    const thing7 = (words: string) => thing('thing7', THINGS.indexOf('thing7')).replace('>thing7<', `>${words}<`)
    const rewrite = (from: string, to: string) =>
      tool('edit_frame_html', { frame_id: frameId, old_str: `>${from}</button>`, new_str: `>${to}</button>` })
    /** The agent takes it, writes other words on the thing, and solves it. */
    async function does(c: ElementComment, from: string, to: string) {
      await give(c)
      await rewrite(from, to)
      await solve(c, `Wrote ${to}.`)
    }
    async function openMenu(page: Page, said: string) {
      await page.bringToFront()
      await stillBox(page, pinOf(said))
      await page.click(pinOf(said), { button: 'right' })
    }

    it('shows it to the one who presses, with the pointer and with the keys, and to nobody else', async () => {
      expect(thing7('thing7')).toBe(thing('thing7', 7))
      const [annPage, benPage] = [pages.ann, pages.ben]
      await does(await comment(ben, 'thing7', 'Say welcome'), 'thing7', 'Welcome')
      await expectDone(benPage, [...(await donePins(benPage)).filter((said) => said !== 'Say welcome'), 'Say welcome'])
      for (const page of [annPage, benPage]) await says(page, 'Welcome')

      /* who can only comment has the menu, and neither of the two lines */
      await openMenu(benPage, 'Say welcome')
      await benPage.waitForSelector('[data-comment-menu]')
      expect(await benPage.$(LOOK)).toBeNull()
      expect(await benPage.$(PUT)).toBeNull()
      await benPage.keyboard.press('Escape')

      await openMenu(annPage, 'Say welcome')
      const line = centre(await stillBox(annPage, READY))
      await annPage.mouse.move(line.x, line.y)
      await annPage.mouse.down()
      await says(annPage, 'thing7')
      expect(await shown(benPage)).toBe('Welcome')
      await annPage.mouse.up()
      await says(annPage, 'Welcome')

      await annPage.focus(LOOK)
      for (const key of ['Enter', 'Space'] as const) {
        await annPage.keyboard.down(key)
        await says(annPage, 'thing7')
        expect(await shown(benPage)).toBe('Welcome')
        await annPage.keyboard.up(key)
        await says(annPage, 'Welcome')
      }
      expect(await annPage.$('[data-comment-menu]')).not.toBeNull()
    })

    it('puts it back for everybody, and the comment is open again', async () => {
      const [annPage, benPage] = [pages.ann, pages.ben]
      await annPage.click(PUT)
      for (const page of [annPage, benPage]) {
        await says(page, 'thing7')
        await expect.poll(async () => (await donePins(page)).includes('Say welcome')).toBe(false)
        await page.waitForSelector(pinOf('Say welcome'))
      }
    })

    it('goes back with "Undo" in the notice too, and with none when nothing was changed', async () => {
      const [annPage, benPage] = [pages.ann, pages.ben]
      const shorter = await comment(ben, 'thing7', 'Shorter')
      await does(shorter, 'thing7', 'Hi')
      await notice(annPage, /Claude Code solved 1 comment/)
      await says(annPage, 'Hi')
      await annPage.waitForSelector(`${UNDO}:not([aria-disabled])`)
      expect(await words(annPage, UNDO)).toEqual(['Undo'])
      await annPage.click(UNDO)
      for (const page of [annPage, benPage]) await says(page, 'thing7')
      await expect.poll(async () => (await donePins(annPage)).includes('Shorter')).toBe(false)

      const same = await comment(ben, 'thing6', 'As it is')
      await give(same)
      await solve(same, 'Nothing to change.')
      await notice(annPage, /Claude Code solved 1 comment/)
      await annPage.waitForSelector(UNDO, { hidden: true })
    })
  })

  describe('the menu that a click on it opens, for who can edit', () => {
    const MENU = '[data-done-menu]'
    const ANOTHER = '[data-another-way]'
    const MORE = '[data-say-more]'
    const FIELD = `${THREAD} textarea`
    const lines = (page: Page) => words(page, `${MENU} [data-slot="context-menu-caption"], ${MENU} [role="menuitem"]`)
    async function press(page: Page, said: string) {
      await page.bringToFront()
      await stillBox(page, pinOf(said))
      await page.click(pinOf(said))
      if (page === pages.ann) await page.waitForSelector(`${MENU}:not(:has([data-asking]))`)
    }
    const lastOf = async (c: ElementComment) => {
      const room = await ann.client.room(canvasId)
      room.close()
      const { comments } = room.messages.find((m) => m.type === 'init') as unknown as { comments: ElementComment[] }
      return comments.filter((one) => one.parentId === c.id).sort((a, b) => a.at - b.at)
    }
    const waits = (page: Page, said: string) =>
      page.waitForFunction(
        (pin) => document.querySelector(pin)?.getAttribute('aria-label')?.includes('Waiting for Claude Code'),
        /* a page that is behind another draws nothing */
        { polling: 100 },
        pinOf(said),
      )

    it('has who did it and four lines, and closed, the pin is gone; a commenter has the thread', async () => {
      const wide = await comment(ben, 'thing6', 'Not so wide', true, 60)
      await give(wide)
      await tool('edit_frame_html', { frame_id: frameId, old_str: '>thing6</button>', new_str: '>Six</button>' })
      await solve(wide, 'Done.')
      await pages.ann.bringToFront()
      await pages.ann.waitForSelector(pinOf('Not so wide') + DONE)
      await press(pages.ann, 'Not so wide')
      await pages.ann.waitForSelector(`${MENU} [data-look-before]:not([aria-disabled])`)
      expect(await lines(pages.ann)).toEqual([
        'Done by Claude Code',
        expect.stringMatching(/^Look at before/),
        'Do it another way',
        'Say one more thing',
        'Put it back',
      ])
      expect(await pages.ann.$(THREAD)).toBeNull()
      await pages.ann.keyboard.press('Escape')
      await pages.ann.waitForSelector(MENU, { hidden: true })
      await expect.poll(async () => (await donePins(pages.ann)).includes('Not so wide')).toBe(false)

      await press(pages.ben, 'Not so wide')
      await pages.ben.waitForSelector(THREAD)
      expect(await pages.ben.$(MENU)).toBeNull()
      expect(await pages.ben.$(THREAD_FIELD)).toBeNull()
      await pages.ben.keyboard.press('Escape')
    })

    it('"Do it another way" opens it again for everybody and asks its agent', async () => {
      const blue = await comment(ben, 'thing6', 'In blue', true, 95)
      await give(blue)
      await solve(blue, 'Blue.')
      await pages.ann.bringToFront()
      await pages.ann.waitForSelector(pinOf('In blue') + DONE)
      await press(pages.ann, 'In blue')
      await pages.ann.click(ANOTHER)
      for (const page of [pages.ann, pages.ben]) await waits(page, 'In blue')
      expect((await lastOf(blue)).map((c) => [c.from, c.text])).toEqual([
        [AGENT, 'Blue.'],
        ['Ann', 'Do it another way.'],
      ])
      expect(await pages.ann.$(THREAD)).toBeNull()
      await tool('get_review', { comment_ids: [blue.id], claim: true })
      await solve(blue, 'Darker blue.')
      await pages.ann.waitForSelector(pinOf('In blue') + DONE)
    })

    it('"Say one more thing" has the cursor in the field, keeps the words that did not go, then asks', async () => {
      const page = pages.ann
      await press(page, 'In blue')
      await page.click(MORE)
      await page.waitForSelector(FIELD)
      await page.waitForFunction((field) => document.activeElement === document.querySelector(field), {}, FIELD)
      /* closed with nothing written it stays solved */
      await page.keyboard.press('Escape')
      await page.waitForSelector(THREAD, { hidden: true })
      await expect.poll(async () => (await donePins(page)).includes('In blue')).toBe(false)

      const round = await comment(ben, 'thing6', 'Rounder', true, 200)
      await give(round)
      await solve(round, 'Round.')
      await page.waitForSelector(pinOf('Rounder') + DONE)
      await press(page, 'Rounder')
      /* with the keyboard too */
      await page.waitForSelector(MORE)
      await page.focus(MORE)
      await page.keyboard.press('Enter')
      await page.waitForFunction((field) => document.activeElement === document.querySelector(field), {}, FIELD)
      await page.keyboard.type('And softer')
      await page.setOfflineMode(true)
      await page.keyboard.press('Enter')
      await page.waitForSelector(`${THREAD} [role="alert"]`)
      expect(await page.$eval(FIELD, (el) => (el as HTMLTextAreaElement).value)).toBe('And softer')
      await page.setOfflineMode(false)
      await expect
        .poll(async () => {
          if (await page.$(`${THREAD} [role="alert"]`)) await page.keyboard.press('Enter')
          return page.$eval(FIELD, (el) => (el as HTMLTextAreaElement).value)
        })
        .toBe('')
      await waits(page, 'Rounder')
      expect((await lastOf(round)).map((c) => c.text)).toEqual(['Round.', 'And softer'])
      await page.keyboard.press('Escape')
    })
  })

  it('goes by itself after seven days', async () => {
    const later = await ann.open(canvasId, undefined, (page) =>
      page.evaluateOnNewDocument((ms) => {
        const now = Date.now.bind(Date)
        Date.now = () => now() + ms
      }, 8 * 86_400_000),
    )
    /* the open one is there: the page has its comments */
    await later.waitForSelector(pinOf('Three'))
    expect(await donePins(later)).toEqual([])
    await later.close()
  })
})
