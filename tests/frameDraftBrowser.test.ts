import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { pagePerTest } from './browser'
import { canvasFrame, prepareCanvasPage, showCanvasPage } from './canvasPageFixture'
import type { Run } from '../shared/runs'
import type { AgentTask, Frame, Presence } from '../shared/types'

/* A frame an agent draws, on the real canvas page: its line and its squares, the
   sketch of an empty one, the placeholder of an agent that has none yet, and
   the agent standing beside its frame. */

const DESIGN = '<!doctype html><html><body><h1>Pricing</h1></body></html>'

const frame = (id: string, column: number, html = DESIGN): Frame => ({
  ...canvasFrame({ id, name: id, x: column * 1600, y: 0, width: 1440, height: 900 }),
  html,
})

interface Work {
  runs: Run[]
  presences: Record<string, Presence>
  tasks: AgentTask[]
  pendingFrames: Record<string, Record<string, 'created' | 'changed'>>
}

/** One agent with a card: at work on `on`, or on no frame yet. */
function atWork(agent: string, on?: string, patch: Partial<Run> = {}): Work {
  const id = `run-${agent}`
  const card = {
    id: `card-${agent}`,
    agentName: agent,
    color: '#000',
    status: 'Pricing',
    startedAt: 1,
    queuedBy: 'Ann',
  }
  const run: Run = {
    id,
    canvasId: 'c',
    taskId: card.id,
    kind: 'chat',
    agent,
    owner: { name: 'Ann' },
    state: 'running',
    title: 'Pricing',
    frameIds: on ? [on] : [],
    attempt: 1,
    tokensIn: 0,
    tokensOut: 0,
    createdAt: 1,
    progress: { index: 3, total: 5, label: 'Tiers' },
    ...patch,
  }
  const presence: Presence = {
    clientId: `agent:${agent}`,
    name: agent,
    color: '#000',
    kind: 'agent',
    status: 'Reading the brief',
    activeFrameId: on ?? null,
  }
  return {
    runs: [run],
    presences: { [presence.clientId]: presence },
    tasks: [card],
    pendingFrames: on ? { [id]: { [on]: 'created' } } : {},
  }
}

const together = (...all: Work[]): Work => ({
  runs: all.flatMap((work) => work.runs),
  presences: Object.assign({}, ...all.map((work) => work.presences)) as Work['presences'],
  tasks: all.flatMap((work) => work.tasks),
  pendingFrames: Object.assign({}, ...all.map((work) => work.pendingFrames)) as Work['pendingFrames'],
})

describe.skipIf(!findBrowserPath())('a frame an agent draws', { timeout: 60_000 }, () => {
  const pages = pagePerTest()
  const errors: string[] = []
  let page: Page

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(20_000)
    page.on('pageerror', (error) => errors.push(String(error)))
    await page.setViewport({ width: 1440, height: 900 })
    await prepareCanvasPage(page)
  }, 60_000)

  afterAll(() => {
    expect(errors).toEqual([])
  })

  const open = async (frames: Frame[], work: Work, zoom = 0.25) => {
    await showCanvasPage(page, frames)
    await hear({ ...work, viewport: { x: 40, y: 200, zoom } })
  }

  /** Set the state, and wait for the browser to have drawn it. */
  const hear = (state: object) =>
    page.evaluate(async (state) => {
      window.canvasPageHarness.set(state)
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    }, state)

  /** What of the look is on the canvas now. */
  const seen = () =>
    page.evaluate(() => {
      const count = (selector: string) => document.querySelectorAll(selector).length
      return {
        edges: count('[data-holder-squares=agent]'),
        sketches: count('[data-draft-sketch]'),
        placeholders: count('[data-ghost-frame]'),
        agents: [...document.querySelectorAll('[data-cursor=agent]')].map((el) => el.textContent),
      }
    })

  const NOTHING = { edges: 0, sketches: 0, placeholders: 0, agents: [] }

  it('has a thin line and four cyan squares, the same at every zoom, until the run is over', async () => {
    const work = atWork('Diazo', 'pricing', { state: 'running' })
    await open([frame('pricing', 0), frame('by-hand', 1, '')], work)
    /* its design is there, so no sketch; the empty frame a person made keeps its own look */
    expect(await seen()).toEqual({ ...NOTHING, edges: 1, agents: ['Diazo'] })
    for (const zoom of [0.1, 0.25, 0.6, 1]) {
      await hear({ viewport: { x: 40, y: 200, zoom } })
      const drawn = await page.evaluate(() => {
        const line = getComputedStyle(document.querySelector('[data-frame-held=agent]')!, '::before').boxShadow
        const squares = [...document.querySelectorAll('[data-holder-squares=agent] > *')]
        return {
          line: Number(/ ([\d.]+)px$/.exec(line)?.[1]),
          squares: squares.map((el) => [
            Math.round(el.getBoundingClientRect().width * 10) / 10,
            getComputedStyle(el).backgroundColor,
          ]),
        }
      })
      expect(drawn.line * zoom, `at ${zoom}`).toBeCloseTo(1, 1)
      expect(drawn.squares, `at ${zoom}`).toEqual(Array(4).fill([7, 'rgb(16, 203, 255)']))
    }
    await hear({ runs: [{ ...work.runs[0]!, state: 'needs_review' }] })
    expect(await seen()).toEqual(NOTHING)
  })

  it('stands beside the frame, a cyan arrow with its name in black on cyan', async () => {
    await open([frame('pricing', 0)], atWork('Diazo', 'pricing'))
    const at = await page.evaluate(() => {
      const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect()
      const css = (selector: string) => getComputedStyle(document.querySelector(selector)!)
      const edge = box('[data-frame-held=agent]')
      const arrow = box('[data-cursor=agent] path')
      const name = box('[data-cursor=agent] [data-slot=tag]')
      const tag = css('[data-cursor=agent] [data-slot=tag]')
      return {
        gap: arrow.left - edge.right,
        name: [name.left > arrow.left, name.top > arrow.top],
        fill: css('[data-cursor=agent] path').fill,
        edge: css('[data-cursor=agent] path').stroke,
        tag: [tag.backgroundColor, tag.color],
        jelly: !!document.querySelector('[data-cursor=agent] canvas'),
      }
    })
    /* off the frame, not inside it, and clear of its line and squares */
    expect(at.gap).toBeGreaterThan(3)
    expect(at.gap).toBeLessThan(8)
    expect(at).toMatchObject({
      name: [true, true],
      fill: 'rgb(16, 203, 255)',
      edge: 'rgb(11, 11, 12)',
      tag: ['rgb(16, 203, 255)', 'rgb(11, 11, 12)'],
      jelly: false,
    })
  })

  it('draws the place to come in white and soft ink in the dark theme', async () => {
    /* the theme as a person picks it: the tone of the page is read from it, not from the class alone */
    await page.evaluateOnNewDocument(() => {
      /* a frame's own document is sandboxed and has no storage */
      if (window === window.top) localStorage.setItem('doop-theme', 'dark')
    })
    await open([frame('landing', 0)], atWork('Diazo'), 0.6)
    await page.evaluate(() => document.documentElement.classList.add('dark'))
    const drawn = await page.evaluate(() => {
      const of = (selector: string) => getComputedStyle(document.querySelector(selector)!)
      return {
        line: of('[data-ghost-line] rect').stroke,
        words: of('[data-ghost-title] > :last-child').color,
      }
    })
    expect(drawn).toEqual({ line: 'rgb(255, 255, 255)', words: 'rgb(164, 164, 171)' })
    if (process.env.GHOST_SHOT) await page.screenshot({ path: process.env.GHOST_SHOT })
    /* the pages of the other tests share this storage */
    await page.evaluate(() => localStorage.removeItem('doop-theme'))
  })

  it('shows where an agent will draw next: a dashed line, its name, still blocks', async () => {
    const work = atWork('Diazo')
    await open([frame('landing', 0)], work)
    const read = () =>
      page.evaluate(() => {
        const ghost = document.querySelector('[data-ghost-frame]')!
        const line = ghost.querySelector<SVGRectElement>('[data-ghost-line] rect')!
        const title = ghost.querySelector('[data-ghost-title]')!
        const [tag, words] = [...title.children] as [HTMLElement, HTMLElement]
        const name = tag.firstElementChild!
        const [row, box, frame] = [title, words, ghost].map((el) => el.getBoundingClientRect()) as [
          DOMRect,
          DOMRect,
          DOMRect,
        ]
        const px = (length: string) => Math.round(parseFloat(length) * line.getScreenCTM()!.a * 10) / 10
        const { strokeWidth, strokeDasharray, stroke } = getComputedStyle(line)
        return {
          line: [px(strokeWidth), ...strokeDasharray.split(',').map(px)],
          stroke,
          tag: [getComputedStyle(tag).backgroundColor, getComputedStyle(name).color],
          ink: getComputedStyle(words).color,
          /* on the row of the name, not on the line below, which is out of sight */
          words: box.top < row.bottom - 1,
          cut: [
            name.scrollWidth > name.clientWidth,
            box.top < row.bottom - 1 && box.right > row.right + 1,
            tag.getBoundingClientRect().right > row.right + 1,
          ],
          above: Math.round(frame.top - row.bottom),
          left: Math.round(row.left - frame.left),
        }
      })
    const BLACK = 'rgb(11, 11, 12)'
    const WHITE = 'rgb(255, 255, 255)'
    const whole = {
      line: [1, 4, 4],
      stroke: BLACK,
      tag: ['rgb(16, 203, 255)', BLACK],
      ink: 'rgb(102, 102, 107)',
      words: true,
      cut: [false, false, false],
      above: 5,
      left: 0,
    }
    for (const zoom of [1, 0.6, 0.25, 0.1]) {
      await hear({ viewport: { x: -1300 * zoom, y: 200, zoom } })
      /* the name goes last */
      expect(await read(), `at ${zoom}`).toEqual({ ...whole, words: zoom > 0.1 })
    }
    const long = 'The agent of the research team with a very long name'
    await hear(atWork(long))
    expect(await read(), 'a long name').toMatchObject({ words: false, cut: [true, false, false] })

    /* a page that somebody painted: the line and the words follow it, in either theme */
    const painted = (background: string) => ({
      canvas: {
        id: 'c',
        name: 'Canvas',
        frames: [frame('landing', 0)],
        role: 'edit',
        pages: [{ id: 'c:page1', name: 'Page 1', background }],
      },
    })
    await hear({ ...work, ...painted('#12324a'), viewport: { x: -1300 * 0.6, y: 200, zoom: 0.6 } })
    expect(await read(), 'on dark blue').toEqual({ ...whole, stroke: WHITE, ink: WHITE })
    await page.evaluate(() => document.documentElement.classList.add('dark'))
    await hear(painted('#ffe9a8'))
    expect(await read(), 'on light yellow').toEqual({ ...whole, ink: BLACK })

    /* nothing moves, though an animation is allowed */
    expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(false)
    const clip = await page.$eval('[data-ghost-frame]', (el) => {
      const { x, y, width, height } = el.getBoundingClientRect()
      return { x: x - 4, y: y - 30, width: width + 8, height: height + 34 }
    })
    const before = await page.screenshot({ clip, encoding: 'base64' })
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 400)))
    expect((await page.screenshot({ clip, encoding: 'base64' })) === before, 'the same picture').toBe(true)
  })

  it('has a placeholder first, which yields to the real frame, which is sketched until its design arrives', async () => {
    await open([frame('landing', 0)], atWork('Diazo'))
    expect(await seen()).toEqual({ ...NOTHING, placeholders: 1 })

    const work = atWork('Diazo', 'pricing')
    const canvas = (html: string) => ({
      canvas: { id: 'c', name: 'Canvas', frames: [frame('landing', 0), frame('pricing', 1, html)], role: 'edit' },
    })
    await hear({ ...canvas(''), ...work })
    expect(await seen()).toEqual({ ...NOTHING, edges: 1, sketches: 1, agents: ['Diazo'] })
    await hear(canvas(DESIGN))
    expect(await seen()).toEqual({ ...NOTHING, edges: 1, agents: ['Diazo'] })
  })

  it('swims in one sketch at a time, the first on screen, whatever number of agents is at work', async () => {
    const names = ['Ada', 'Bo', 'Cy']
    const work = (busy: string[]) => together(...busy.map((name) => atWork(name, name)))
    await open(
      names.map((name, i) => frame(name, i, '')),
      work(names),
    )
    const states = () =>
      page.$$eval('[data-jelly=sketch]', (all) => all.map((el) => (el as HTMLElement).dataset.jellyState))
    await expect.poll(states).toEqual(['running', 'paused', 'paused'])
    /* the first one's design arrives */
    const frames = names.map((name, i) => frame(name, i, i === 0 ? DESIGN : ''))
    await hear({ canvas: { id: 'c', name: 'Canvas', frames, role: 'edit' } })
    await expect.poll(states).toEqual(['running', 'paused'])
    /* the second one leaves the screen */
    await hear({ viewport: { x: -3300 * 0.25, y: 200, zoom: 0.25 } })
    await expect.poll(states).toEqual(['paused', 'running'])
  })

  it('holds still under reduced motion', async () => {
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
    await open([frame('landing', 0), frame('pricing', 1, '')], together(atWork('Diazo', 'pricing'), atWork('Codex')))
    expect(await seen()).toEqual({ edges: 1, sketches: 1, placeholders: 1, agents: ['Diazo'] })
    const picture = () =>
      page.evaluate(() =>
        [...document.querySelectorAll<HTMLCanvasElement>('[data-draft-sketch] canvas')].map((canvas) => [
          canvas.dataset.jellyState,
          canvas.toDataURL(),
        ]),
      )
    /* the glyphs are drawn once more when their font has loaded, and never again */
    await page.evaluate(async () => {
      await document.fonts.ready
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    })
    const before = await picture()
    expect(before.map(([state]) => state)).toEqual(['still'])
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 300)))
    expect(await picture()).toEqual(before)
  })
})
