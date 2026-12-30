// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { Frame } from '../shared/types'
import { FRAME_CHECKS_VERSION, htmlFingerprint, type FrameChecks } from '../shared/frameChecks'
import {
  sliderlessFingerprint,
  speaksOf,
  type BreakRule,
  type SliderBreak,
  type SliderTrial,
} from '../shared/sliderTrial'
import { writeSlider } from '../shared/sliders'
import type { FrameLint } from '../shared/slopRules'
import { checksWords, FrameChecksBadge } from '../src/components/FrameChecksBadge'
import { Inspector } from '../src/components/Inspector'
import { TooltipProvider } from '../src/components/ui/tooltip'
import { api } from '../src/lib/api'
import { breakSentence, runFrameChecksNow, scheduleFrameChecks, watchSliderTrial } from '../src/lib/frameChecks'
import { translateIn, type Translate } from '../src/lib/i18n'
import { useStore } from '../src/lib/store'

vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const frame: Frame = {
  id: 'f',
  canvasId: 'c',
  name: 'Checkout',
  x: 0,
  y: 0,
  width: 640,
  height: 480,
  html: '<h1>Checkout</h1>',
  createdAt: 1,
  updatedAt: 10,
  updatedBy: 'Designer',
}

const checks: FrameChecks = {
  score: 81,
  errors: 1,
  warnings: 1,
  checkedAt: 20,
  version: FRAME_CHECKS_VERSION,
  htmlHash: htmlFingerprint(frame.html),
  viewports: [
    { width: 375, overflowPx: 120, issues: 2 },
    { width: 768, overflowPx: 0, issues: 0 },
    { width: 1440, overflowPx: 0, issues: 0 },
  ],
  focus: { focusables: 4, reached: 4, withoutVisibleFocus: 1 },
  issues: [
    {
      ruleId: 'FC-OVERFLOW',
      severity: 'error',
      message: 'div runs 120px past the screen edge',
      widths: [375],
      elementId: 'grid',
      selector: '[data-doop-id="grid"]',
    },
    { ruleId: 'FC-FOCUS-VISIBLE', severity: 'warning', message: 'button "Pay" shows no visible change', widths: [] },
  ],
}

let root: Root
let container: HTMLDivElement

function mount(node: React.ReactNode) {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => root.render(<TooltipProvider>{node}</TooltipProvider>))
}

/** The Quality line of the Inspector opens its lists in place. */
function openQuality() {
  act(() => container.querySelector<HTMLButtonElement>('[data-testid="frame-quality"] button')!.click())
}

beforeEach(() => {
  useStore.getState().setCanvas({ id: 'c', name: 'Canvas', frames: [frame], createdAt: 1, updatedAt: 10 })
  useStore.setState({ selectedElement: null, selectedElements: [] })
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

/* what the title line of a frame says under the pointer (230) */
describe('the words of the checks', () => {
  const issue = (widths: number[]): FrameChecks['issues'][number] => ({
    ruleId: 'FC-TAP',
    severity: 'warning',
    message: 'small',
    widths,
  })
  const found = (...widths: number[][]): FrameChecks => ({ ...checks, score: 90, issues: widths.map(issue) })
  const lint = (count: number, errors = 0): FrameLint => ({
    score: 78,
    errors,
    warnings: count - errors,
    checkedAt: 20,
    version: 1,
    engine: 'dom',
    issues: Array.from({ length: count }, () => ({
      ruleId: 'AS-COPY-03' as const,
      severity: 'warning' as const,
      message: 'generic CTA',
    })),
  })
  const line = (patch: Partial<Frame>) => {
    mount(<FrameChecksBadge frame={{ ...frame, ...patch }} fit="full" />)
    return container.querySelector('[data-checks]')
  }

  it('are not there before a first lint nor a first check', () => {
    expect(line({})).toBeNull()
    expect(container.textContent).toBe('')
  })

  it('say that a clean frame is all good, in ink', () => {
    const clean = line({ lint: lint(0), checks: { ...found(), errors: 0 } })!
    expect(clean.textContent).toBe('Design and phone, all good')
    expect(clean.className).toContain('text-ink')
  })

  it('name the one check that ran when it is clean', () => {
    expect(words('en', { lint: lint(0) })!.full).toBe('Design, all good')
    expect(words('en', { checks: { ...found(), errors: 0 } })!.full).toBe('Phone, all good')
  })

  it('count the problems, in the danger colour once one is an error', () => {
    const failed = line({ lint: lint(2, 1) })!
    expect(failed.textContent).toBe('2 design problems')
    expect(failed.className).toContain('text-danger')
  })

  it('keep ink for warnings alone', () => {
    expect(line({ lint: lint(1) })!.className).not.toContain('text-danger')
  })

  /* what a screen reader gets: every word that is not kept from it */
  const heard = () =>
    [...container.querySelectorAll('span')]
      .filter((el) => el.children.length === 0 && !el.closest('[aria-hidden]') && !el.closest('.hidden'))
      .map((el) => el.textContent)

  it.each(['full', 'short', 'none', 'measuring'] as const)(
    'are heard once with the frame at rest, whatever the line has room for (%s)',
    (fit) => {
      mount(<FrameChecksBadge frame={{ ...frame, lint: lint(2, 1) }} fit={fit} />)
      expect(heard()).toEqual(['2 design problems'])
    },
  )

  it('are not said again by a check that finds the same', async () => {
    const at = (checkedAt: number, count: number) => (
      <TooltipProvider>
        <FrameChecksBadge frame={{ ...frame, lint: { ...lint(count), checkedAt } }} fit="full" />
      </TooltipProvider>
    )
    mount(null)
    act(() => root.render(at(20, 2)))
    /* nothing announces itself, and what is read does not move */
    expect(container.querySelector('[aria-live], [role="status"], [role="alert"]')).toBeNull()
    const changes: MutationRecord[] = []
    const observer = new MutationObserver((records) => changes.push(...records))
    observer.observe(container, { childList: true, characterData: true, attributes: true, subtree: true })
    act(() => root.render(at(30, 2)))
    await act(async () => {})
    expect(changes).toEqual([])
    act(() => root.render(at(40, 3)))
    await act(async () => {})
    observer.disconnect()
    expect(changes.length).toBeGreaterThan(0)
    expect(heard()).toEqual(['3 design problems'])
  })

  const words = (locale: 'en' | 'pt-BR', patch: Partial<Frame>) =>
    checksWords((key, ...vars) => translateIn(locale, key, ...vars), { ...frame, ...patch })

  it('tell a phone from the rest, which is elsewhere', () => {
    const phone = [375, 768]
    expect(words('en', { lint: lint(2), checks: found(phone) })).toMatchObject({
      full: '2 design problems, 1 on a phone',
      short: '3 problems',
      scores: 'Design 78 out of 100, phone 90',
    })
    expect(words('en', { lint: lint(2), checks: found(phone, [1440], []) })!.full).toBe(
      '2 design problems, 1 on a phone, 2 elsewhere',
    )
    expect(words('en', { lint: lint(0), checks: found(phone) })!.full).toBe('1 problem on a phone')
    expect(words('en', { checks: found([], []) })!.full).toBe('2 problems elsewhere')
    expect(words('pt-BR', { lint: lint(2), checks: found(phone, [1440]) })!.full).toBe(
      '2 problemas de design, 1 no celular, 1 em outro lugar',
    )
  })
})

it('summarises each width, the keyboard walk and the issues in the Inspector', () => {
  mount(<Inspector frame={{ ...frame, checks }} />)
  openQuality()
  const text = container.textContent ?? ''
  expect(text).toContain('Responsive and accessibility')
  expect(text).toContain('375px')
  expect(text).toContain('scrolls 120px sideways')
  expect(text).toContain('Keyboard: 4/4 reached, 1 without visible focus')
  expect(text).toContain('FC-OVERFLOW')
  expect(text).toContain('(keyboard)')
  expect(text).not.toContain('The design changed since this result')
})

it('flags a result measured on an older document', () => {
  mount(<Inspector frame={{ ...frame, html: '<h1>Changed</h1>', checks }} />)
  openQuality()
  expect(container.textContent).toContain('The design changed since this result')
})

it('says the frame has not been checked yet', () => {
  mount(<Inspector frame={frame} />)
  openQuality()
  expect(container.textContent).toContain('Not checked yet')
})

it('selects the blamed element when an issue is clicked', () => {
  mount(<Inspector frame={{ ...frame, checks }} />)
  openQuality()
  const button = [...container.querySelectorAll('button')].find((b) => b.textContent?.includes('120px past'))
  act(() => button!.click())
  expect(useStore.getState().selectedElement).toEqual({ frameId: 'f', selector: '[data-doop-id="grid"]' })
})

/* the red of a slider: its words, when it is asked for, and what it outlives */
describe('where a slider breaks the layout', () => {
  const say =
    (locale: 'en' | 'pt-BR'): Translate =>
    (key, ...vars) =>
      translateIn(locale, key, ...vars)
  const broken = (ruleId: BreakRule, onPhone: boolean, more: Partial<SliderBreak> = {}): SliderBreak => ({
    holds: 72,
    ruleId,
    onPhone,
    ...more,
  })
  const boats = { label: 'Boats leave at ten' }

  it.each([
    [
      broken('FC-OVERFLOW', true, { title: true }),
      'the title is wider than a phone.',
      'o título fica mais largo que um celular.',
    ],
    [
      broken('FC-OVERFLOW', true, { title: true, hidden: true }),
      'the title is cut on a phone.',
      'o título aparece cortado no celular.',
    ],
    [
      broken('FC-CLIP', true, boats),
      '“Boats leave at ten” is cut on a phone.',
      '“Boats leave at ten” aparece cortado no celular.',
    ],
    [broken('FC-CLIP', false), 'something is cut.', 'algo aparece cortado.'],
    [
      broken('FC-OFF-FRAME', false, boats),
      '“Boats leave at ten” goes past the edge of the frame.',
      '“Boats leave at ten” passa da borda do frame.',
    ],
    [broken('FC-OVERLAP', false), 'something is partly covered.', 'algo fica parcialmente coberto.'],
  ])('is said in one sentence, in English and in Portuguese (%#)', (limit, en, pt) => {
    expect(breakSentence(say('en'), 'past', limit, '72')).toBe(`Past 72, ${en}`)
    expect(breakSentence(say('en'), 'under', limit, '18:45')).toBe(`Under 18:45, ${en}`)
    expect(breakSentence(say('pt-BR'), 'past', limit, '72')).toBe(`Acima de 72, ${pt}`)
    expect(breakSentence(say('pt-BR'), 'under', limit, '18:45')).toBe(`Abaixo de 18:45, ${pt}`)
  })

  const html =
    '<style data-doop-slider="Title" data-min="0" data-max="100" data-step="1">:root{--t:48}</style><h1>A</h1>'
  const trialOf = (of: string, triedAt = 1): SliderTrial => ({
    htmlHash: htmlFingerprint(of),
    sliderlessHash: sliderlessFingerprint(of),
    width: frame.width,
    height: frame.height,
    triedAt,
    limits: { '--t': { past: broken('FC-CLIP', true, { title: true }) } },
  })
  const checksOf = (of: string, sliders?: SliderTrial): FrameChecks => ({
    ...checks,
    htmlHash: htmlFingerprint(of),
    ...(sliders && { sliders }),
  })
  const tuned: Frame = { ...frame, html, checks: checksOf(html) }
  const held = () => useStore.getState().canvas!.frames[0]!
  const put = (next: Frame) =>
    useStore.getState().setCanvas({ id: 'c', name: 'Canvas', frames: [next], createdAt: 1, updatedAt: 10 })
  const settled = () => act(() => vi.advanceTimersByTimeAsync(4_100))

  beforeEach(() => {
    vi.useFakeTimers()
    mount(null)
    useStore.getState().setCanvas(null)
    put(tuned)
  })
  afterEach(() => vi.useRealTimers())

  const pulled = writeSlider(html, '--t', '80', { setBy: 'maya' })!

  it('outlives the checks that come without it after a pull, by any way in, and no other change', () => {
    const s = useStore.getState()
    const red = trialOf(html)
    const hasRed = () => !!held().checks?.sliders && speaksOf(held().checks!.sliders!, held())
    s.patchFrameLocal('f', { checks: checksOf(html, red) })
    s.patchFrameLocal('f', { checks: checksOf(html) })
    expect(hasRed()).toBe(true)
    s.upsertFrame({ ...tuned, html: pulled, checks: checksOf(html) })
    expect(hasRed()).toBe(true)
    s.patchFrameLocal('f', { checks: checksOf(pulled) })
    expect(hasRed()).toBe(true)
    put({ ...tuned, html: pulled, checks: checksOf(pulled) })
    expect(hasRed()).toBe(true)
    s.patchFrameLocal('f', { html: html.replace('<h1>A', '<h1>B') })
    expect(hasRed()).toBe(false)
  })

  it('is asked for once its rows show, once for a document, and at each new one', async () => {
    const run = vi
      .spyOn(api, 'runFrameChecks')
      .mockImplementation(async () => ({ ok: true, checks: checksOf(held().html), reused: true }))
    const stop = watchSliderTrial('f')
    await settled()
    expect(run.mock.calls).toEqual([['f', { force: false, sliders: true }]])
    /* the answer has no red, and is a new frame: nobody asks again for it */
    scheduleFrameChecks(held())
    await settled()
    expect(run).toHaveBeenCalledTimes(1)
    useStore.getState().patchFrameLocal('f', { html: pulled })
    scheduleFrameChecks(held())
    await settled()
    expect(run).toHaveBeenCalledTimes(2)
    stop()
    await runFrameChecksNow('f')
    expect(run).toHaveBeenLastCalledWith('f', { force: true, sliders: false })
  })

  it('is not asked for again when an agent asks about a slider, nor when the question goes', async () => {
    const run = vi
      .spyOn(api, 'runFrameChecks')
      .mockImplementation(async () => ({ ok: true, checks: checksOf(held().html), reused: false }))
    const ask = { text: '60', why: 'Calmer.', by: 'Codex', at: 1000 }
    const asked = writeSlider(pulled, '--t', '80', { setBy: 'maya', ask })!
    put({ ...tuned, html: pulled, checks: checksOf(pulled, trialOf(pulled)) })
    const stop = watchSliderTrial('f')
    for (const next of [asked, pulled]) {
      useStore.getState().patchFrameLocal('f', { html: next })
      scheduleFrameChecks(held())
      await settled()
      expect(held().checks?.sliders && speaksOf(held().checks!.sliders!, held())).toBe(true)
    }
    stop()
    /* the score of the frame is asked for as after any change, without the trial */
    expect(run.mock.calls.map(([, how]) => how.sliders)).toEqual([false, false])
  })

  it('is not asked for without rows, when it is there, or without a number', async () => {
    const run = vi.spyOn(api, 'runFrameChecks')
    scheduleFrameChecks(held())
    await settled()
    put({ ...tuned, checks: checksOf(html, trialOf(html)) })
    watchSliderTrial('f')()
    put({ ...tuned, html: '<h1>A</h1>', checks: checksOf('<h1>A</h1>') })
    watchSliderTrial('f')()
    await settled()
    expect(run).not.toHaveBeenCalled()
  })
})
