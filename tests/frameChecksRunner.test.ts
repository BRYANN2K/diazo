import { afterEach, describe, expect, it, vi } from 'vitest'
import { runChecksOnPage, walkFocus, type CheckPage } from '../server/frameChecks'
import { trySliders, type TrialPage } from '../server/sliderTrial'
import {
  FRAME_CHECK_WIDTHS,
  htmlFingerprint,
  type CheckElement,
  type FocusStep,
  type LayoutProblem,
  type ViewportSnapshot,
} from '../shared/frameChecks'
import type { TrialSnapshot } from '../shared/sliderTrialCollect'
import { readSliders, type NumberSlider } from '../shared/sliders'
import { FOCUS_SETUP_EXPR, FOCUS_STEP_EXPR, VIEWPORT_CHECKS_EXPR } from '../shared/frameChecksCollect'

/* The renderer driver against a fake page: which widths it lays the frame
   out at, how the Tab walk stops, and what reaches the scorer. The real
   collectors run in tests/frameChecksBrowser.test.ts when Chromium exists. */

interface FakeOptions {
  /** the snapshot the viewport collector answers at a width */
  viewport?: (width: number) => Partial<ViewportSnapshot>
  focusables?: { selector: string; tag: string; tabIndex: number }[]
  /** what each Tab press lands on; null = focus left the elements */
  stops?: (FocusStep | null)[]
}

function fakePage(opts: FakeOptions = {}) {
  const log: string[] = []
  let width = 0
  let presses = 0
  const page: CheckPage = {
    setViewport: async (vp) => {
      const size = vp ?? { width: 0, height: 0 }
      width = size.width
      log.push(`viewport ${size.width}x${size.height}`)
    },
    evaluate: (async (expr: unknown) => {
      if (expr === VIEWPORT_CHECKS_EXPR) {
        log.push(`collect ${width}`)
        return { width, clientWidth: width, scrollWidth: width, elements: [], ...opts.viewport?.(width) }
      }
      if (expr === FOCUS_SETUP_EXPR) return opts.focusables ?? []
      if (expr === FOCUS_STEP_EXPR) {
        const stop = opts.stops?.[presses - 1]
        return stop === undefined ? null : stop
      }
      return undefined
    }) as CheckPage['evaluate'],
    keyboard: {
      press: async (key) => {
        presses++
        log.push(`press ${key}`)
      },
    },
  }
  return { page, log, presses: () => presses }
}

function stop(selector: string, over: Partial<FocusStep> = {}): FocusStep {
  return { selector, tag: 'a', rect: { x: 0, y: 0, w: 80, h: 30 }, index: 0, visibleChange: true, ...over }
}

describe('runChecksOnPage', () => {
  it('measures every width in order, then walks the keyboard at desktop width', async () => {
    const { page, log } = fakePage()
    const checks = await runChecksOnPage(page, '<p>x</p>', 7)
    const collected = log.filter((l) => l.startsWith('collect')).map((l) => Number(l.split(' ')[1]))
    expect(collected).toEqual([...FRAME_CHECK_WIDTHS])
    expect(log).toContain('viewport 375x812')
    /* the walk resizes back to desktop before its first Tab press */
    expect(log.slice(-2)).toEqual(['viewport 1440x900', 'press Tab'])
    expect(checks.viewports.map((v) => v.width)).toEqual([375, 768, 1440])
    expect(checks.htmlHash).toBe(htmlFingerprint('<p>x</p>'))
    expect(checks.checkedAt).toBe(7)
    expect(checks.focus).toEqual({ focusables: 0, reached: 0, withoutVisibleFocus: 0 })
  })

  it('scores what the collector found at each width', async () => {
    const { page } = fakePage({
      viewport: (w) =>
        w === 375
          ? {
              scrollWidth: 520,
              elements: [{ selector: '#grid', tag: 'div', rect: { x: 0, y: 0, w: 520, h: 10 }, overflowPx: 145 }],
            }
          : {},
    })
    const checks = await runChecksOnPage(page, '')
    expect(checks.issues.map((i) => [i.ruleId, i.widths])).toEqual([['FC-OVERFLOW', [375]]])
    expect(checks.viewports[0]!.overflowPx).toBe(145)
  })

  it('keeps the responsive result when the keyboard walk throws', async () => {
    const { page } = fakePage()
    page.keyboard.press = async () => {
      throw new Error('target closed')
    }
    const checks = await runChecksOnPage(page, '')
    expect(checks.focus).toBeNull()
    expect(checks.viewports).toHaveLength(3)
  })
})

describe('walkFocus', () => {
  const focusables = [
    { selector: '#a', tag: 'a', tabIndex: 0 },
    { selector: '#b', tag: 'button', tabIndex: 0 },
  ]

  it('stops when focus comes back to the start', async () => {
    const { page, presses } = fakePage({ focusables, stops: [stop('#a'), stop('#b', { index: 1 }), null] })
    const audit = await walkFocus(page)
    expect(audit.steps.map((s) => s.selector)).toEqual(['#a', '#b'])
    expect(audit.wrapped).toBe(true)
    expect(presses()).toBe(3)
  })

  it('caps the walk a few presses past the focusable count', async () => {
    const endless = Array.from({ length: 50 }, (_, i) => stop(`#x${i}`))
    const { page, presses } = fakePage({ focusables, stops: endless })
    const audit = await walkFocus(page)
    expect(presses()).toBe(focusables.length + 5)
    expect(audit.wrapped).toBe(false)
  })

  it('treats a page with nothing to focus as fully walked', async () => {
    const { page } = fakePage({ focusables: [], stops: [] })
    const audit = await walkFocus(page)
    expect(audit.steps).toEqual([])
    expect(audit.wrapped).toBe(true)
  })
})

/* The trial of the sliders against a page that says at once what breaks with which values. */
describe('trySliders', () => {
  afterEach(() => void vi.useRealTimers())

  const WORST = 674
  const RECT = { x: 0, y: 0, w: 100, h: 20 }
  type Values = Record<string, number>
  interface Broken {
    screen?: Partial<CheckElement>[]
    problems?: Partial<LayoutProblem>[]
  }
  /** what is broken at 375px and at the size of the frame, with these values */
  type Layout = { phone?: (values: Values) => Broken; frame?: (values: Values) => Broken }

  const slider = (name: string, value: number, attrs = '', ends = 'data-min="0" data-max="100" data-step="1"') =>
    `<style data-doop-slider="${name}" ${ends} ${attrs}>:root{--${name.toLowerCase()}:${value}}</style>`
  const title = { selector: 'body > h1', tag: 'h1', rect: RECT, title: true }
  const card = { selector: '#card', tag: 'div', rect: RECT, label: 'Boats leave at ten' }
  const cutTitle: Broken = { problems: [{ ...title, type: 'clipped', cut: title }] }
  const cardOut: Broken = { problems: [{ ...card, type: 'off-frame', past: { right: 9 } }] }

  async function tryOn(
    html: string,
    layout: Layout,
    opts: { ms?: number; onMeasure?: (count: number) => Promise<void> | void } = {},
  ) {
    const sliders = readSliders(html).sliders as readonly NumberSlider[]
    const now = Object.fromEntries(sliders.map(({ variable, text }) => [variable.slice(2), Number(text)]))
    const measured: string[] = []
    const page: TrialPage = {
      setViewport: async () => {},
      evaluate: (async (expr: string) => {
        const call = /^window\.__doopTrial\((\{.*?\}), (\{.*\})\)$/.exec(expr)
        if (!call) return undefined
        const values = { ...now }
        for (const [name, text] of Object.entries(JSON.parse(call[1]!) as Record<string, string>))
          values[name.slice(2)] = Number(text)
        const size = JSON.parse(call[2]!) as { width: number; height: number; phone: boolean }
        measured.push(`${size.phone ? 'phone' : 'frame'} ${JSON.stringify(values)}`)
        await opts.onMeasure?.(measured.length)
        const { screen = [], problems = [] } = (size.phone ? layout.phone : layout.frame)?.(values) ?? {}
        const { width, height } = size
        return {
          screen: size.phone ? { width, clientWidth: width, scrollWidth: width, elements: screen } : null,
          layout: { width, height, problems, problemCount: problems.length },
        } as TrialSnapshot
      }) as TrialPage['evaluate'],
    }
    const until = Date.now() + (opts.ms ?? 5_000)
    const result = await trySliders(page, { html, width: 640, height: 480 }, sliders, { until, isWanted: () => true })
    return { ...result, measured }
  }

  it('finds the last value that holds on each side, to one step, and names what breaks after it', async () => {
    const { limits, done } = await tryOn(slider('Title', 48), {
      phone: ({ title: at }) => (at! > 72 ? cutTitle : {}),
      frame: ({ title: at }) => (at! < 12 ? cardOut : {}),
    })
    expect(limits).toEqual({
      '--title': {
        past: { holds: 72, ruleId: 'FC-CLIP', onPhone: true, title: true },
        under: { holds: 12, ruleId: 'FC-OFF-FRAME', onPhone: false, label: 'Boats leave at ten' },
      },
    })
    expect(done).toEqual(['--title'])
  })

  it('takes the nearer of the two sizes, and the phone when both break at the same step', async () => {
    const over = (most: number, broken: Broken) => (values: Values) => (values.title! > most ? broken : {})
    const past = async (phone: number, frame: number) =>
      (await tryOn(slider('Title', 48), { phone: over(phone, cutTitle), frame: over(frame, cardOut) })).limits[
        '--title'
      ]!.past
    expect(await past(72, 60)).toMatchObject({ holds: 60, ruleId: 'FC-OFF-FRAME', onPhone: false })
    expect(await past(60, 72)).toMatchObject({ holds: 60, ruleId: 'FC-CLIP', onPhone: true })
    expect(await past(60, 60)).toMatchObject({ holds: 60, ruleId: 'FC-CLIP', onPhone: true })
  })

  it('counts from the value the agent left, also when the value of now is past the last one that holds', async () => {
    const { limits, measured } = await tryOn(slider('Title', 90, 'data-left="48"'), {
      phone: ({ title: at }) => (at! > 72 ? cutTitle : {}),
    })
    expect(measured[0]).toBe('phone {"title":48}')
    expect(limits['--title']).toEqual({ past: { holds: 72, ruleId: 'FC-CLIP', onPhone: true, title: true } })
  })

  it('leaves the others at the value they have now', async () => {
    const { measured } = await tryOn(slider('Title', 48) + slider('Mist', 62, 'data-left="40"'), {})
    expect(measured).toContain('phone {"title":0,"mist":62}')
    expect(measured).toContain('phone {"title":48,"mist":40}')
  })

  it('says nothing of what was broken before, and still finds what breaks beside it', async () => {
    const layout: Layout = {
      phone: ({ title: at }) => ({ problems: [...(at! > 72 ? cutTitle.problems! : []), { ...card, type: 'clipped' }] }),
      /* the same one, all past the bottom of the frame, whatever leads it */
      frame: ({ title: at }) => ({
        problems: [{ ...(at! > 50 ? card : title), type: 'off-frame', past: { bottom: at! }, below: 2 }],
      }),
    }
    const { limits } = await tryOn(slider('Title', 48), layout)
    expect(limits['--title']).toEqual({ past: { holds: 72, ruleId: 'FC-CLIP', onPhone: true, title: true } })
  })

  it('has no red when it breaks where the agent left it, nor when it breaks in the middle and holds at the ends', async () => {
    expect((await tryOn(slider('Title', 48), { phone: () => cutTitle })).limits).toEqual({})
    const inTheMiddle = ({ title: at }: Values) => (at! > 60 && at! < 80 ? cutTitle : {})
    expect((await tryOn(slider('Title', 48), { phone: inTheMiddle })).limits).toEqual({})
  })

  it('says a page that scrolls sideways once, whatever the distance', async () => {
    const wide = (px: number): Partial<CheckElement> => ({ ...card, selector: undefined, overflowPx: px })
    const { limits } = await tryOn(slider('Title', 48), { phone: ({ title: at }) => ({ screen: [wide(at! + 2)] }) })
    expect(limits).toEqual({})
  })

  it.each([
    [
      'the phone before the size of the frame, and the screen before the text',
      [{ ...card, overflowPx: 9 }],
      'FC-OVERFLOW',
    ],
    ['the text that is cut when nothing is wider', [], 'FC-CLIP'],
  ])('always says the same one of several: %s', async (_, screen, ruleId) => {
    const { limits } = await tryOn(slider('Title', 48), {
      phone: ({ title: at }) => (at! > 72 ? { ...cutTitle, screen } : {}),
      frame: ({ title: at }) => (at! > 72 ? cardOut : {}),
    })
    expect(limits['--title']!.past).toMatchObject({ holds: 72, ruleId })
  })

  it('holds back what a page that moves by itself seems to break', async () => {
    let count = 0
    const { limits, done } = await tryOn(slider('Title', 48), { phone: () => (count++ % 2 ? cutTitle : {}) })
    expect(limits).toEqual({})
    expect(done).toEqual([])
  })

  it('cuts the words of a thing at 24 characters, and never half of one', async () => {
    const label = `Harbour at dusk, in ${'👩‍🚀'.repeat(5)}`
    const { limits } = await tryOn(slider('Title', 48), {
      frame: ({ title: at }) => (at! > 72 ? { problems: [{ ...card, label, type: 'clipped' }] } : {}),
    })
    const cut = limits['--title']!.past!.label!
    expect(cut).toBe('Harbour at dusk, in…')
    expect(cut.length).toBeLessThanOrEqual(24)
  })

  it('stops when the time is over: a slider tried to its end has its red, the next one has none', async () => {
    /* the clock is the real one: the timer that ends the trial rings before the clock says so */
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const breaksPast72 = (name: string) => (values: Values) => (values[name]! > 72 ? cutTitle : {})
    const never = new Promise<void>(() => {})
    const { limits, done } = await tryOn(
      slider('Title', 48) + slider('Mist', 40),
      { phone: (values) => ({ ...breaksPast72('title')(values), ...breaksPast72('mist')(values) }) },
      {
        ms: 60_000,
        /* a script that never stops, once Mist is pulled to its low end: all the time goes by */
        onMeasure: (count) => {
          if (count <= 15) return
          setImmediate(() => vi.advanceTimersByTime(60_000))
          return never
        },
      },
    )
    expect(done).toEqual(['--title'])
    expect(Object.keys(limits)).toEqual(['--title'])
  })

  it('takes this many measures at worst, for twelve numbers with a step of 0.01', async () => {
    const names = Array.from({ length: 12 }, (_, i) => `S${i}`)
    const html = names.map((name) => slider(name, 50, '', 'data-min="0" data-max="100" data-step="0.01"')).join('')
    const isPast = (values: Values, by: number) => Object.values(values).some((at) => Math.abs(at - 50) > by)
    /* nothing breaks: the start, once, and two ends each, at both sizes */
    expect((await tryOn(html, {})).measured).toHaveLength(2 + 12 * 4)
    /* the whole line to search on a phone, then the whole of it again at the size of the frame */
    const worst = await tryOn(
      html,
      {
        phone: (values) => (isPast(values, 49.99) ? cutTitle : {}),
        frame: (values) => (isPast(values, 0.01) ? cardOut : {}),
      },
      { ms: 60_000 },
    )
    expect(worst.done).toHaveLength(12)
    expect(worst.limits['--s0']!.past).toMatchObject({ holds: 50.01, onPhone: false })
    expect(worst.measured).toHaveLength(WORST)
  })
})
