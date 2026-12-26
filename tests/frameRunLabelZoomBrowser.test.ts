import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { fixtureUrl, pagePerTest } from './browser'
import type { FrameNoteSource } from '../src/lib/frameRuns'
import type { Run } from '../shared/runs'
import type { Frame } from '../shared/types'

/* The label an agent's run puts after a frame's name, at every zoom and on a
   canvas with many frames: it is never cut, and only its own frame draws again. */

type HarnessWindow = {
  elementPanelHarness: { seed: (frames: Frame[]) => void; setZoom: (zoom: number) => void }
  commentPositionStore: { setState: (state: Partial<FrameNoteSource>) => void }
}

const HTML = '<!doctype html><html><body style="margin:0;background:#ddd"></body></html>'
const NOTED = ['drawn', 'asked', 'changed', 'made'] as const

const frame = (id: string, x: number, y: number, width: number): Frame => ({
  id,
  canvasId: 'c',
  name: `${id}: a page with a rather long name`,
  x,
  y,
  width,
  height: 300,
  createdAt: 0,
  updatedAt: 0,
  updatedBy: 'Tester',
  html: HTML,
})

const run = (id: string, createdAt: number, patch: Partial<Run>): Run => ({
  id,
  canvasId: 'c',
  kind: 'chat',
  agent: 'Diazo',
  owner: { name: 'Ann' },
  state: 'running',
  title: 'Pricing',
  frameIds: [],
  attempt: 1,
  tokensIn: 0,
  tokensOut: 0,
  createdAt,
  ...patch,
})

/** One frame in each of the four states. */
const work: FrameNoteSource = {
  runs: [
    run('draws', 3, { frameIds: ['drawn'], progress: { index: 3, total: 5, label: 'Tiers' } }),
    run('asks', 2, { state: 'needs_input', frameIds: ['asked'] }),
    run('left', 1, { state: 'needs_review', frameIds: ['changed', 'made'] }),
  ],
  pendingFrames: { left: { changed: 'changed', made: 'created' } },
  presences: {
    'agent:Diazo': { clientId: 'agent:Diazo', name: 'Diazo', color: '#5ee6d6', kind: 'agent', activeFrameId: 'drawn' },
  },
  streams: {},
}

describe.skipIf(!findBrowserPath())('the run label on a zoomed-out or large canvas', { timeout: 30_000 }, () => {
  const pages = pagePerTest()
  let page: Page
  const errors: string[] = []

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(20_000)
    page.on('pageerror', (error) => errors.push(String(error)))
    await page.setViewport({ width: 1600, height: 900 })
    await page.goto(fixtureUrl('elementPanel.html'))
    await page.waitForFunction(() => !!(window as unknown as Partial<HarnessWindow>).elementPanelHarness)
  }, 60_000)

  afterAll(() => {
    expect(errors).toEqual([])
  })

  async function seed(frames: Frame[], zoom = 1) {
    await page.evaluate(
      (frames, work, zoom) => {
        const { elementPanelHarness, commentPositionStore } = window as unknown as HarnessWindow
        elementPanelHarness.setZoom(zoom)
        elementPanelHarness.seed(frames)
        commentPositionStore.setState(work)
      },
      frames,
      work,
      zoom,
    )
    await page.waitForFunction((n) => document.querySelectorAll('[data-frame-note]').length === n, {}, NOTED.length)
  }

  /** What shows of each label on a frame this wide on screen, in the order of
   *  NOTED, and whether anything of it is cut off. */
  const shown = () =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('[data-frame-title]')].map((title) => {
        const note = title.querySelector<HTMLElement>('[data-frame-note]')!
        const parts = [...note.children].filter(
          (part) => !part.classList.contains('sr-only') && getComputedStyle(part).display !== 'none',
        )
        const cut = parts.some(
          (part) =>
            part.getBoundingClientRect().right > title.getBoundingClientRect().right + 0.5 ||
            (part instanceof HTMLElement && part.scrollWidth > part.clientWidth + 1 && part.clientWidth > 0),
        )
        const words = parts
          .map((part) => (part.matches('svg, [data-slot="row-mark"]') ? '(glyph)' : part.textContent))
          .join(' ')
        return cut ? `${words} (cut)` : words
      }),
    )

  it('says it all, then its first word, then a glyph, and is never cut', async () => {
    const all = ['drafting · 3/5', 'waiting for your answer', 'changed by Diazo', 'new, by Diazo']
    const words = ['drafting', 'waiting', 'changed', 'new']
    const row = (width: number) => NOTED.map((id, i) => frame(id, 20 + i * (width + 40), 60, width))
    await seed(row(360))
    expect(await shown()).toEqual(all)

    const at = async (zoom: number) => {
      await page.evaluate((zoom) => (window as unknown as HarnessWindow).elementPanelHarness.setZoom(zoom), zoom)
      return shown()
    }
    expect(await at(0.65)).toEqual(all) // 234px on screen
    expect(await at(0.6)).toEqual(words) // 216px
    expect(await at(0.32)).toEqual(words) // 115px, with the name
    expect(await at(0.3)).toEqual(words) // 108px, without it
    expect(await at(0.25)).toEqual(words) // 90px
    expect(await at(0.2)).toEqual(NOTED.map(() => '(glyph)')) // 72px
    expect(await at(0.08)).toEqual(NOTED.map(() => '(glyph)')) // 29px, the lowest zoom
  })

  it('draws only its own frame again as a run moves on, among 300', async () => {
    const others = Array.from({ length: 296 }, (_, i) => frame(`f${i}`, 20 + (i % 20) * 90, 460 + 90 * (i % 15), 80))
    await seed([...NOTED.map((id, i) => frame(id, 20 + i * 400, 60, 360)), ...others], 0.25)
    const changed = await page.evaluate(async (work) => {
      const touched = new Set<string>()
      const seen = new MutationObserver((records) => {
        for (const { target } of records) {
          const el = target instanceof Element ? target : target.parentElement
          touched.add(el?.closest('[data-frame-title]')?.querySelector('[data-frame-name]')?.textContent ?? 'elsewhere')
        }
      })
      seen.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true })
      const { commentPositionStore } = window as unknown as HarnessWindow
      const [draws, ...rest] = work.runs
      for (let index = 1; index <= 5; index++) {
        const at = { ...draws!, tokensOut: index * 100, progress: { index, total: 5, label: 'Tiers' } }
        commentPositionStore.setState({ runs: [at, ...rest] })
        await new Promise((resolve) => requestAnimationFrame(resolve))
      }
      seen.disconnect()
      return [...touched]
    }, work)
    expect(changed).toEqual([frame('drawn', 0, 0, 0).name])
  })
})
