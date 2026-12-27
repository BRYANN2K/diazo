import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../server/db/persist.ts', () => ({ saveCanvas: () => {}, saveFrame: () => {}, saveActivity: () => {} }))
const { loadFramePage } = vi.hoisted(() => ({ loadFramePage: vi.fn() }))
vi.mock('../server/screenshot.ts', async (original) => ({
  ...(await original<object>()),
  rendererAvailable: () => true,
  loadFramePage,
}))

import { store } from '../server/store'
import { tryAndStore } from '../server/sliderTrial'
import { htmlFingerprint, scoreFrameChecks, type FrameChecks } from '../shared/frameChecks'
import {
  breakAt,
  isTrialOf,
  sliderlessFingerprint,
  speaksOf,
  triedFingerprint,
  withKnownTrial,
  type SliderTrial,
} from '../shared/sliderTrial'
import { readSliders, stepsToEnd, writeSlider, type NumberSlider } from '../shared/sliders'

/* What is kept of a trial, for which frame it speaks, and the two orders in which checks arrive. */

const ACTOR = { kind: 'user', name: 'Maya', color: '#000' } as const
const slider = (value: number, attrs = 'data-min="0" data-max="100" data-step="1"') =>
  `<style data-doop-slider="Title" ${attrs}>:root{--title:${value}}</style>`
const HTML = `${slider(48)}<h1>Harbour</h1>`
const frameOf = (html: string, width = 640, height = 480) => ({ html, width, height })

const trialOf = (html: string, triedAt = 1, holds = 72): SliderTrial => ({
  htmlHash: htmlFingerprint(html),
  sliderlessHash: sliderlessFingerprint(html),
  width: 640,
  height: 480,
  triedAt,
  limits: { '--title': { past: { holds, ruleId: 'FC-CLIP', onPhone: true, title: true } } },
})
const checksOf = (html: string, sliders?: SliderTrial): FrameChecks => ({
  ...scoreFrameChecks({ viewports: [], focus: null, htmlHash: htmlFingerprint(html), checkedAt: 1 }),
  ...(sliders && { sliders }),
})

describe('the fingerprint of a frame without its sliders', () => {
  it('is the same when a value or who set it differs, and not when anything else does', () => {
    const pulled = writeSlider(HTML, '--title', '80', { setBy: 'maya' })!
    expect(pulled).toContain('data-left')
    expect(sliderlessFingerprint(pulled)).toBe(sliderlessFingerprint(HTML))
    for (const other of [
      HTML.replace('data-max="100"', 'data-max="90"'),
      HTML.replace('Harbour', 'Harbours'),
      `<style data-doop-slider="Tone" data-kind="choice" data-options="a,b">:root{--tone:a}</style>${HTML}`,
    ])
      expect(sliderlessFingerprint(other)).not.toBe(sliderlessFingerprint(HTML))
    const tone = (options: string) =>
      `<style data-doop-slider="Tone" data-kind="choice" data-options="${options}">:root{--tone:a}</style>`
    expect(sliderlessFingerprint(tone('a,b'))).not.toBe(sliderlessFingerprint(tone('a,c')))
  })

  it('keeps the red after a pull, and drops it after any other change or a new size', () => {
    const pulled = writeSlider(HTML, '--title', '80', { setBy: 'maya' })!
    expect(speaksOf(trialOf(HTML), frameOf(pulled))).toBe(true)
    expect(isTrialOf(trialOf(HTML), frameOf(pulled))).toBe(false)
    expect(speaksOf(trialOf(HTML), frameOf(HTML.replace('Harbour', 'Port')))).toBe(false)
    expect(speaksOf(trialOf(HTML), frameOf(HTML, 375))).toBe(false)
  })
})

describe('a question of an agent', () => {
  const mine = writeSlider(HTML, '--title', '80', { setBy: 'maya' })!
  const asked = writeSlider(mine, '--title', '80', {
    setBy: 'maya',
    ask: { text: '60', why: 'Calmer.', by: 'Codex', at: 1000 },
  })!
  const kept = writeSlider(mine, '--title', '80', { setBy: 'maya', refused: '60' })!

  it('comes, goes and is refused with the red of the frame still true, and nothing new to try', () => {
    expect(new Set([mine, asked, kept]).size).toBe(3)
    for (const tried of [mine, asked, kept])
      for (const now of [mine, asked, kept]) {
        const trial = { ...trialOf(tried), htmlHash: triedFingerprint(tried) }
        expect([speaksOf(trial, frameOf(now)), isTrialOf(trial, frameOf(now))]).toEqual([true, true])
      }
    expect(triedFingerprint(mine)).toBe(htmlFingerprint(mine))
  })
})

describe('where a value breaks', () => {
  it('is after the last value that holds, by one step, and not on it', () => {
    const limits = {
      under: { holds: 12, ruleId: 'FC-OFF-FRAME', onPhone: false } as const,
      past: { holds: 72, ruleId: 'FC-CLIP', onPhone: true } as const,
    }
    expect([11, 12, 48, 72, 73].map((value) => breakAt(limits, value)?.holds)).toEqual([
      12,
      undefined,
      undefined,
      undefined,
      72,
    ])
    expect(breakAt(undefined, 73)).toBeUndefined()
  })
})

describe('the steps between a value and an end', () => {
  const steps = (attrs: string, from: number, end: 'min' | 'max') => {
    const { count, at } = stepsToEnd(readSliders(slider(from, attrs)).sliders[0] as NumberSlider, from, end)
    return Array.from({ length: count }, (_, i) => at(i + 1))
  }
  it.each([
    ['on its steps', 'data-min="0" data-max="5" data-step="1"', 2, [3, 4, 5], [1, 0]],
    ['between two steps', 'data-min="0" data-max="5" data-step="1"', 2.5, [3, 4, 5], [2, 1, 0]],
    ['with a last step cut short', 'data-min="0" data-max="10" data-step="3"', 6, [9, 10], [3, 0]],
    ['at an end', 'data-min="0" data-max="10" data-step="3"', 10, [], [9, 6, 3, 0]],
    ['past its ends', 'data-min="0" data-max="4" data-step="2"', 9, [], [4, 2, 0]],
    ['under its ends', 'data-min="0" data-max="4" data-step="2"', -9, [0, 2, 4], []],
    ['with a fine step', 'data-min="0" data-max="0.3" data-step="0.1"', 0.1, [0.2, 0.3], [0]],
  ])('%s', (_, attrs, from, up, down) => {
    expect(steps(attrs, from, 'max')).toEqual(up)
    expect(steps(attrs, from, 'min')).toEqual(down)
  })
})

describe('checks that arrive in any order', () => {
  it('never lose a trial to a result that has none, or an older one', () => {
    const red = checksOf(HTML, trialOf(HTML, 5))
    const bare = checksOf(HTML)
    expect(withKnownTrial(bare, red).sliders).toBe(red.sliders)
    expect(withKnownTrial(red, bare)).toBe(red)
    expect(withKnownTrial(checksOf(HTML, trialOf(HTML, 4, 60)), red).sliders).toBe(red.sliders)
    expect(withKnownTrial(bare, undefined)).toBe(bare)
  })

  it('on the server, whoever writes them, while the trial speaks of the frame', () => {
    const canvas = store.createCanvas('Trial')
    const frame = store.createFrame(canvas.id, { name: 'F', html: HTML, width: 640, height: 480 }, 'Maya')!
    store.setFrameChecks(frame.id, checksOf(HTML, trialOf(HTML)))
    const pulled = writeSlider(HTML, '--title', '80', { setBy: 'maya' })!
    store.updateFrame(frame.id, { html: pulled }, 'Maya')
    expect(store.setFrameChecks(frame.id, checksOf(pulled))!.checks!.sliders).toEqual(trialOf(HTML))
    const other = HTML.replace('Harbour', 'Port')
    store.updateFrame(frame.id, { html: other }, 'Maya')
    expect(store.setFrameChecks(frame.id, checksOf(other))!.checks!).not.toHaveProperty('sliders')
  })
})

describe('the trial of a frame, one at a time', () => {
  /** A page where nothing breaks, that says how many it was asked for. */
  function calmPage() {
    const close = vi.fn(async () => {})
    const evaluate = vi.fn(async () => ({
      screen: null,
      layout: { width: 640, height: 480, problems: [], problemCount: 0 },
    }))
    return { page: { setViewport: async () => {}, evaluate }, close }
  }
  function newFrame(html = HTML) {
    const canvas = store.createCanvas('Trial')
    const frame = store.createFrame(canvas.id, { name: 'F', html, width: 640, height: 480 }, 'Maya')!
    store.setFrameChecks(frame.id, checksOf(html))
    return frame
  }
  beforeEach(() => {
    loadFramePage.mockReset()
  })

  it('is shared by two who ask, kept, and not made again for the same frame', async () => {
    loadFramePage.mockImplementation(async () => calmPage())
    const frame = newFrame()
    const [one, two] = await Promise.all([tryAndStore(frame.id, ACTOR), tryAndStore(frame.id, ACTOR)])
    expect(one).toBe(two)
    expect(store.getFrame(frame.id)!.checks!.sliders).toEqual(one)
    expect(await tryAndStore(frame.id, ACTOR)).toEqual(one)
    expect(loadFramePage).toHaveBeenCalledTimes(1)
    expect(loadFramePage.mock.calls[0]![1]).toMatchObject({ priority: 'idle' })
    await tryAndStore(frame.id, ACTOR, { force: true })
    expect(loadFramePage).toHaveBeenCalledTimes(2)
  })

  it('stops for an HTML that has changed, and keeps the one of the new HTML alone', async () => {
    const waits: (() => void)[] = []
    loadFramePage.mockImplementation(async () => {
      await new Promise<void>((resolve) => waits.push(resolve))
      return calmPage()
    })
    const frame = newFrame()
    const old = tryAndStore(frame.id, ACTOR)
    const html = HTML.replace('Harbour', 'Port')
    store.updateFrame(frame.id, { html }, 'Maya')
    store.setFrameChecks(frame.id, checksOf(html))
    const now = tryAndStore(frame.id, ACTOR)
    await vi.waitFor(() => expect(waits).toHaveLength(2))
    waits.forEach((go) => go())
    expect(await old).toBeNull()
    expect((await now)!.htmlHash).toBe(htmlFingerprint(html))
    expect(store.getFrame(frame.id)!.checks!.sliders!.htmlHash).toBe(htmlFingerprint(html))
  })

  it('goes on when an agent asks something meanwhile, and is not made again for that', async () => {
    let go = () => {}
    loadFramePage.mockImplementation(async () => {
      await new Promise<void>((resolve) => (go = resolve))
      return calmPage()
    })
    const mine = writeSlider(HTML, '--title', '80', { setBy: 'maya' })!
    const ask = { text: '60', why: 'Calmer.', by: 'Codex', at: 1000 }
    const frame = newFrame(mine)
    const trial = tryAndStore(frame.id, ACTOR)
    await vi.waitFor(() => expect(loadFramePage).toHaveBeenCalledTimes(1))
    store.updateFrame(frame.id, { html: writeSlider(mine, '--title', '80', { setBy: 'maya', ask })! }, 'Codex')
    const second = tryAndStore(frame.id, ACTOR)
    go()
    expect(await trial).toMatchObject({ limits: {} })
    expect(await second).toBe(await trial)
    expect(await tryAndStore(frame.id, ACTOR)).toEqual(await trial)
    expect(loadFramePage).toHaveBeenCalledTimes(1)
  })

  it('goes on with the next page when its own is taken away', async () => {
    loadFramePage.mockImplementationOnce(async (_frame, { onTaken }: { onTaken: () => void }) => {
      const taken = calmPage()
      taken.page.evaluate.mockImplementation(async () => {
        onTaken()
        throw new Error('Target closed')
      })
      return taken
    })
    loadFramePage.mockImplementation(async () => calmPage())
    const trial = await tryAndStore(newFrame().id, ACTOR)
    expect(loadFramePage).toHaveBeenCalledTimes(2)
    expect(trial).toMatchObject({ limits: {} })
    expect(trial).not.toHaveProperty('untried')
  })

  it('opens no page for a frame without a number to try', async () => {
    const choice = '<style data-doop-slider="Tone" data-kind="switch">:root{--tone:on}</style>'
    expect(await tryAndStore(newFrame(choice).id, ACTOR)).toBeNull()
    expect(await tryAndStore(newFrame('<h1>Harbour</h1>').id, ACTOR)).toBeNull()
    expect(loadFramePage).not.toHaveBeenCalled()
  })
})
