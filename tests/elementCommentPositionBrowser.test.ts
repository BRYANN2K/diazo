import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { fixtureUrl, nextFrames, pagePerTest } from './browser'
import type { ElementComment, Frame } from '../shared/types'

declare global {
  interface Window {
    commentPositionStore: typeof import('../src/lib/store').useStore
  }
}

const html = (left: number) =>
  `<body style="margin:0"><div data-doop-id="aaaaaa" style="position:absolute;left:${left}px;top:50px;width:200px;height:100px;background:#ddd">Target</div></body>`
const frame: Frame = {
  id: 'f',
  canvasId: 'c',
  name: 'Comments',
  x: 40,
  y: 60,
  width: 600,
  height: 500,
  html: html(100),
  createdAt: 0,
  updatedAt: 0,
  updatedBy: 'Tester',
}
const PIN = '[data-comment-pin][aria-label="Tester: Here"]'
const comment: ElementComment = {
  id: 'comment',
  canvasId: 'c',
  frameId: 'f',
  elementId: 'aaaaaa',
  snippet: '',
  text: 'Here',
  from: 'Tester',
  at: 0,
  x: 145,
  y: 87,
  elementOrigin: { x: 100, y: 50 },
}

describe.skipIf(!findBrowserPath())('element comment pin placement', () => {
  const pages = pagePerTest()
  let page: Page
  const errors: string[] = []

  beforeEach(async () => {
    page = await pages.open()
    page.on('pageerror', (error) => errors.push(String(error)))
    await page.goto(fixtureUrl('elementPanel.html'))
    await page.waitForFunction(() => !!window.commentPositionStore)
    await page.evaluate(
      ({ frame, comment }) => {
        const useStore = window.commentPositionStore
        useStore.getState().setCanvas({ id: 'c', name: 'Comments', frames: [frame], createdAt: 0, updatedAt: 0 })
        useStore.setState({ comments: [comment] })
      },
      { frame, comment },
    )
    await page.waitForSelector(PIN)
  }, 60_000)

  afterAll(() => {
    expect(errors).toEqual([])
  })

  /** The middle of the pin on the screen, from the corner of its frame. */
  const position = () =>
    page.evaluate((selector) => {
      const pin = document.querySelector<HTMLElement>(selector)!
      /* it lands with a spring */
      pin.getAnimations().forEach((landing) => landing.finish())
      const [at, frame] = [pin, document.querySelector('[data-frame-surface]')!].map((el) => el.getBoundingClientRect())
      return { x: Math.round(at!.x + at!.width / 2 - frame!.x), y: Math.round(at!.y + at!.height / 2 - frame!.y) }
    }, PIN)

  it('renders the saved point, follows frame movement, and falls back when the element moves', async () => {
    expect(await position()).toEqual({ x: 145, y: 87 })
    await page.evaluate(
      (frame) => {
        const useStore = window.commentPositionStore
        useStore.getState().setCanvas({ ...useStore.getState().canvas!, frames: [frame] })
      },
      { ...frame, x: 80, y: 90 },
    )
    expect(await position()).toEqual({ x: 145, y: 87 })
    await page.evaluate(
      (frame) => {
        const useStore = window.commentPositionStore
        useStore.getState().setCanvas({ ...useStore.getState().canvas!, frames: [frame] })
      },
      { ...frame, html: html(110), updatedAt: 1 },
    )
    await expect.poll(position).toEqual({ x: 110, y: 50 })
  })

  /** The page of the frame, the comments and who writes it, as the server would send them. */
  const now = (
    html: string,
    { comments = [comment], isWritten = false }: { comments?: ElementComment[]; isWritten?: boolean } = {},
  ) =>
    page.evaluate(
      ({ frame, comments, isWritten }) => {
        const useStore = window.commentPositionStore
        const streams = isWritten ? { f: { html: frame.html, agent: 'Diazo' } } : {}
        useStore.setState({ streams: streams as never, comments })
        useStore.getState().setCanvas({ ...useStore.getState().canvas!, frames: [frame] })
      },
      { frame: { ...frame, html, updatedAt: Math.random() }, comments, isWritten },
    )
  const EMPTY = '<body style="margin:0"><p>Nothing here</p></body>'

  it('stays where one had clicked when its thing leaves, and goes back to it with the thing', async () => {
    await now(html(200))
    await expect.poll(position).toEqual({ x: 200, y: 50 })
    await now(EMPTY)
    await expect.poll(position).toEqual({ x: 145, y: 87 })
    await now(html(200))
    await expect.poll(position).toEqual({ x: 200, y: 50 })
  })

  it('stays when a comment on two things loses the one that has it, and keeps the other', async () => {
    const box = { x: 0, y: 0, width: 9, height: 9 }
    const on = (elementId: string) =>
      ({ frameId: 'f', kind: 'element', relation: 'points', elementId, tag: 'div', bbox: box }) as const
    const both = { ...comment, targets: [on('bbbbbb'), on('aaaaaa')] }
    const other = '<p data-doop-id="bbbbbb">Other</p>'
    await now(html(200) + other, { comments: [both] })
    await expect.poll(position).toEqual({ x: 200, y: 50 })
    await now(EMPTY + other, { comments: [both] })
    await expect.poll(position).toEqual({ x: 145, y: 87 })
  })

  it('does not move while an agent writes the page, and looks again when that is over', async () => {
    await now(html(200))
    await expect.poll(position).toEqual({ x: 200, y: 50 })
    const seen = new Set<string>()
    await now(EMPTY, { isWritten: true })
    for (let i = 0; i < 12; i++) {
      seen.add(JSON.stringify(await position()))
      await nextFrames(page)
    }
    expect([...seen]).toEqual([JSON.stringify({ x: 200, y: 50 })])
    await now(EMPTY)
    await expect.poll(position).toEqual({ x: 145, y: 87 })
  })

  it('of a thing that is hidden is where it was before: the frame gives it no box', async () => {
    await now(html(100).replace('position:absolute', 'display:none;position:absolute'))
    await expect.poll(position).toEqual({ x: 0, y: 0 })
  })

  it('has the top left corner of the frame without a point, and ten there are ten one can see', async () => {
    const { x: _x, y: _y, elementOrigin: _origin, ...bare } = comment
    const ten = Array.from({ length: 10 }, (_, i) => ({ ...bare, id: `c${i}`, text: `Here ${i}`, at: i }))
    await now(EMPTY, { comments: ten })
    await expect.poll(() => page.$$eval('[data-comment-pin]', (all) => all.length)).toBe(10)
    const read = () =>
      page.$$eval('[data-comment-pin]', (all) => {
        const frame = document.querySelector('[data-frame-surface]')!.getBoundingClientRect()
        return all.map((pin) => {
          pin.getAnimations().forEach((landing) => landing.finish())
          const { x, y, width, height } = pin.getBoundingClientRect()
          return { left: x - frame.x, top: y - frame.y, right: x + width - frame.x, bottom: y + height - frame.y }
        })
      })
    /* the frame says a moment later that its thing left */
    await expect.poll(async () => Math.min(...(await read()).map((b) => b.left))).toBeLessThan(10)
    const boxes = await read()
    expect(Math.max(...boxes.map((b) => b.bottom))).toBeLessThan(40)
    const isOver = boxes.some((a, i) =>
      boxes.slice(i + 1).some((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom),
    )
    expect(isOver).toBe(false)
  })
})
