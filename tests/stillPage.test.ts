// @vitest-environment happy-dom
import { createContext, runInContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import { frameCsp } from '../src/lib/frameRuntime'
import { stillPage } from '../src/lib/stillPage'

const PAGE = '<!doctype html>\n<html><head><title>x</title></head><body>Hi</body></html>'

/** The page as a browser opens it: what was put before its own scripts has run. */
function opened(page: string) {
  let now = 0
  let loaded = () => {}
  const draw = vi.fn(() => 1)
  const focus = vi.fn()
  const window: Record<string, unknown> = {
    HTMLElement: Object.assign(() => {}, { prototype: { focus } }),
    requestAnimationFrame: draw,
    performance: { now: () => now },
    document: { fonts: { ready: Promise.resolve() } },
    addEventListener: (_load: string, heard: () => void) => (loaded = heard),
  }
  window.window = window
  const context = createContext(window)
  const run = (code: string) => void runInContext(code, context)
  for (const [, code] of page.matchAll(/<script>(.*?)<\/script>/g)) run(code!)
  return {
    load: async () => {
      loaded()
      await Promise.resolve()
    },
    /** whether something it redraws is drawn at that moment */
    drawsAt: (ms: number) => {
      now = ms
      draw.mockClear()
      run('requestAnimationFrame(function () {})')
      return draw.mock.calls.length > 0
    },
    takesFocus: () => {
      run('HTMLElement.prototype.focus()')
      return focus.mock.calls.length > 0
    },
  }
}

describe('a page to look at', () => {
  it('is itself, under the policy it has on the canvas', () => {
    const page = stillPage(PAGE)
    /* before anything of its own, and after the doctype: without that first a
       browser draws it by other rules */
    expect(
      page.startsWith(
        `<!doctype html><meta http-equiv="Content-Security-Policy" content="${frameCsp(location.origin)}">`,
      ),
    ).toBe(true)
    expect(page.endsWith(PAGE.slice('<!doctype html>'.length))).toBe(true)
  })

  it('without a doctype keeps the look it has without', () => {
    expect(stillPage('<p>Hi</p>').startsWith('<meta http-equiv')).toBe(true)
    expect(stillPage('<p>Hi</p>').endsWith('<p>Hi</p>')).toBe(true)
  })

  it('never takes the keyboard', () => {
    expect(opened(PAGE).takesFocus()).toBe(true)
    for (const plays of [true, false]) expect(opened(stillPage(PAGE, { plays })).takesFocus()).toBe(false)
  })

  it('stops drawing a moment after it is loaded', async () => {
    const still = opened(stillPage(PAGE))
    /* one that takes its time to load is not cut short */
    expect(still.drawsAt(5000)).toBe(true)
    await still.load()
    expect([still.drawsAt(6400), still.drawsAt(6600)]).toEqual([true, false])
  })

  it('goes on when it plays', async () => {
    const playing = opened(stillPage(PAGE, { plays: true }))
    await playing.load()
    expect(playing.drawsAt(60_000)).toBe(true)
  })
})
