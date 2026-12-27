// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readSliders } from '../shared/sliders'
import type { Canvas, Frame } from '../shared/types'

/* "Tune" for several frames: what the row of each kind shows when they do not agree, and what the
   keys do. The pointer is in severalSlidersBrowser.test.ts, the sums in sharedSliders.test.ts. */

const server = vi.hoisted(() => ({ saves: [] as string[] }))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
vi.mock('../src/lib/auth', () => {
  const session = { data: { user: { id: 'maya', name: 'Maya' } } }
  return { authClient: { useSession: () => session } }
})
vi.mock('../src/lib/api', () => ({
  ApiError: class extends Error {},
  api: {
    canvasPeople: () => Promise.resolve([{ id: 'noe', name: 'Noé' }]),
    updateFrame: (id: string, patch: Partial<Frame>) => {
      server.saves.push(id)
      const frame = { ...ofFrame(id), ...patch, updatedAt: ofFrame(id).updatedAt + 1 }
      useStore.getState().upsertFrame(frame)
      return Promise.resolve(frame)
    },
  },
}))

const { useStore } = await import('../src/lib/store')
const { clearHistory } = await import('../src/lib/history')
const { forgetHands, receiveHand } = await import('../src/lib/otherHands')
const { useSliderHand } = await import('../src/lib/sliderHand')
const { PagePanel } = await import('../src/components/PagePanel')
const { TuneLineSaid } = await import('../src/components/editor/TuneLine')
const { useSlidersToPull } = await import('../src/hooks/use-sliders-to-pull')
const { TooltipProvider } = await import('../src/components/ui/tooltip')

const CLAUDE = 'data-by="Claude Code"'
const corners = (value: number, more = '') =>
  `<style data-doop-slider="Corners" data-min="0" data-max="40" data-step="1" data-unit="px" ${CLAUDE} ${more}>:root{--corners:${value}}</style>`
const other = (name: string, kind: string, value: string, options = '') =>
  `<style data-doop-slider="${name}" data-kind="${kind}" ${options && `data-options="${options}"`} ${CLAUDE}>:root{--${name.toLowerCase()}:${value}}</style>`
const kinds = (paint: string, season: string, birds: string, sign: string) =>
  other('Paint', 'colour', paint, '#1f5c43,#8a3324') +
  other('Season', 'choice', season, 'Summer,Winter') +
  other('Birds', 'switch', birds) +
  other('Sign', 'word', sign)

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root
let box: HTMLDivElement

const ofFrame = (id: string) => useStore.getState().canvas!.frames.find((frame) => frame.id === id)!
const savedIn = (variable: string) =>
  useStore
    .getState()
    .canvas!.frames.map((frame) => readSliders(frame.html).sliders.find((one) => one.variable === variable)?.text)
const row = (variable: string) => box.querySelector<HTMLElement>(`[data-tune-row="${variable}"]`)!
const square = () => row('--corners').querySelector<HTMLElement>('[role="slider"]')!
const titles = () => [...box.querySelectorAll('h3')].map((title) => title.textContent)
const says = (el: Element) => document.getElementById(el.getAttribute('aria-describedby')!)!.textContent
/** The reading of the frames, and what a save takes. */
async function settle() {
  /* `act` draws once it ends, and what was drawn may ask for something */
  for (let round = 0; round < 2; round++) await act(() => new Promise<void>((resolve) => setTimeout(resolve, 15)))
}
const change = (id: string, more: Partial<Frame>) =>
  act(() => useStore.getState().upsertFrame({ ...ofFrame(id), ...more, updatedAt: ofFrame(id).updatedAt + 1 }))

async function open(...frames: (string | Partial<Frame>)[]) {
  act(() => {
    useStore.setState({ canvas: null, streams: {}, drawnFrames: {}, presences: {}, notice: null, selectedIds: [] })
    useStore.getState().setCanvas({
      id: 'c',
      name: 'C',
      role: 'edit',
      pages: [{ id: 'p', name: 'P' }],
      frames: frames.map((one, at) => ({
        ...{ id: 'abcdef'[at], canvasId: 'c', pageId: 'p', name: `Frame ${at}`, html: '', updatedAt: 1 },
        ...{ x: at * 500, y: 0, width: 400, height: 300 },
        ...(typeof one === 'string' ? { html: one } : one),
      })),
    } as unknown as Canvas)
  })
  await settle()
}
function press(key: string, on: Element = document.activeElement!) {
  act(() => void on.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })))
  act(() => void on.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true })))
}
function type(text: string) {
  const input = document.activeElement as HTMLInputElement
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

/** What the line above the bar says of the sliders of a picked frame. */
const Above = () => <TuneLineSaid words={useSlidersToPull()} />

beforeEach(() => {
  server.saves = []
  useStore.setState({ canvas: null })
  clearHistory()
  useSliderHand.setState({ held: null, hasChanged: false, followed: null })
  box = document.createElement('div')
  document.body.append(box)
  root = createRoot(box)
  act(() =>
    root.render(
      <TooltipProvider>
        <PagePanel onConnect={() => {}} />
        <Above />
      </TooltipProvider>,
    ),
  )
})
afterEach(() => {
  act(() => root.unmount())
  box.remove()
})

describe('a number that several frames share', () => {
  const MINE = 'data-left="16" data-set-by="maya"'

  it('tells a screen reader the two values, the ends, and who set the one it stands on', async () => {
    await open(corners(12), corners(20, MINE))
    expect(titles()).toEqual(['Getting started', 'Background', 'Tune the whole app'])
    expect(square().getAttribute('aria-valuetext')).toBe('12 to 20px')
    expect(square().getAttribute('aria-valuenow')).toBe('20')
    expect(square().dataset.tuneSquare).toBe('you')
    expect(says(square())).toBe('20px, set by you. From 0px to 40px')
    change('b', { html: corners(20, 'data-set-by="noe"') })
    await settle()
    expect(says(square())).toContain('20px, set by Noé')
    change('b', { html: corners(12) })
    await settle()
    expect(says(square())).toBe('As Claude Code left it. From 0px to 40px')
  })

  it('goes on from the highest with an arrow, in all of them, once', async () => {
    await open(corners(12), corners(20, MINE), corners(20))
    act(() => square().focus())
    press('ArrowRight')
    press('ArrowRight')
    expect(row('--corners').textContent).toContain('22px')
    expect(server.saves).toEqual([])
    act(() => square().blur())
    await settle()
    expect(savedIn('--corners')).toEqual(['22', '22', '22'])
    expect(server.saves).toEqual(['a', 'b', 'c'])
  })

  it('takes the sentence above the bar away, once it is changed in all of them', async () => {
    const above = () => box.querySelector('[data-tune-said]')!.textContent
    const pick = (...ids: string[]) => act(() => useStore.setState({ selectedIds: ids }))
    await open(corners(12), corners(20))
    act(() => useSliderHand.setState({ followed: { frameId: 'a', hasGrips: false } }))
    pick('a')
    expect(above()).toContain('1 slider.')
    pick()
    act(() => square().focus())
    press('End')
    act(() => square().blur())
    await settle()
    expect(savedIn('--corners')).toEqual(['40', '40'])
    pick('a')
    expect(above()).toBe('')
  })

  it('brings them all to an end one of them has reached already', async () => {
    await open(corners(12), corners(40, MINE))
    act(() => square().focus())
    press('End')
    act(() => square().blur())
    await settle()
    expect(savedIn('--corners')).toEqual(['40', '40'])
    expect(server.saves).toEqual(['a'])
  })

  it('opens an empty field, where Esc and an empty Enter change nothing', async () => {
    await open(corners(12), corners(20))
    for (const key of ['Escape', 'Enter']) {
      act(() => row('--corners').querySelector<HTMLElement>('[data-tune-number]')!.click())
      expect((document.activeElement as HTMLInputElement).value).toBe('')
      press(key)
      await settle()
      expect(row('--corners').textContent).toContain('12 to 20px')
    }
    expect(server.saves).toEqual([])
    act(() => row('--corners').querySelector<HTMLElement>('[data-tune-number]')!.click())
    type('20')
    press('Enter')
    await settle()
    expect(savedIn('--corners')).toEqual(['20', '20'])
    /* the other one had it, and is not written */
    expect(server.saves).toEqual(['a'])
  })

  it('goes back to where the agent left them all, with the tick', async () => {
    await open(corners(16), corners(20, MINE), corners(16))
    const tick = row('--corners').querySelector<HTMLElement>('[data-tune-tick]')!
    expect(tick.getAttribute('aria-label')).toBe('Back to 16px, as Claude Code left it')
    act(() => tick.click())
    await settle()
    expect(savedIn('--corners')).toEqual(['16', '16', '16'])
    expect(server.saves).toEqual(['b'])
    expect(row('--corners').querySelector('[data-tune-tick]')).toBeNull()
  })
})

describe('a question of an agent in one of the frames', () => {
  it('shows nothing in the rows of several frames, whichever has it', async () => {
    const asks = (value: number) =>
      corners(value, 'data-set-by="maya" data-ask="8" data-ask-why="Calmer." data-ask-by="Codex" data-ask-at="1000"')
    for (const frames of [
      [asks(20), corners(12)],
      [corners(12), asks(20)],
      [asks(20), asks(20)],
    ]) {
      await open(...frames)
      expect(['a', 'b'].some((id) => readSliders(ofFrame(id).html).sliders[0]!.ask)).toBe(true)
      expect(square().getAttribute('aria-valuenow')).toBe('20')
      expect(box.querySelector('[data-tune-wish], [data-tune-question], [data-question-said]')).toBeNull()
    }
  })
})

describe('the other kinds, when the frames do not agree', () => {
  const two = [kinds('#1f5c43', 'summer', 'on', '"Lake"'), kinds('#8a3324', 'winter', 'off', '"Sea"')] as const

  it('choose nothing, and say "mixed"', async () => {
    await open(...two)
    for (const variable of ['--paint', '--season']) {
      const group = row(variable).querySelector('[role="radiogroup"]')!
      expect(group.querySelectorAll('[role="radio"]')).toHaveLength(2)
      expect(group.querySelector('[aria-checked="true"]')).toBeNull()
      expect(says(group)).toBe('mixed')
    }
    const birds = row('--birds').querySelector('[role="switch"]')!
    expect([birds.getAttribute('aria-checked'), birds.getAttribute('data-state')]).toEqual(['mixed', 'unchecked'])
    expect(row('--birds').textContent).toContain('mixed')
    const sign = row('--sign').querySelector('input')!
    expect([sign.value, sign.placeholder]).toEqual(['', 'mixed'])
    expect(box.querySelector('[data-tune-setter]')).toBeNull()
  })

  it('take the first press or word for all of them', async () => {
    await open(...two)
    act(() => row('--birds').querySelector<HTMLElement>('[role="switch"]')!.click())
    await settle()
    expect(savedIn('--birds')).toEqual(['on', 'on'])
    act(() => row('--paint').querySelectorAll<HTMLElement>('[role="radio"]')[1]!.click())
    await settle()
    expect(savedIn('--paint')).toEqual(['#8a3324', '#8a3324'])
    act(() => row('--sign').querySelector('input')!.focus())
    press('Enter')
    await settle()
    expect(savedIn('--sign')).toEqual(['"Lake"', '"Sea"'])
    act(() => row('--sign').querySelector('input')!.focus())
    type('River')
    press('Enter')
    await settle()
    expect(savedIn('--sign')).toEqual(['"River"', '"River"'])
    /* once they agree, the square says who, and goes back when the same was left in all */
    expect([...box.querySelectorAll('[data-tune-setter]')].map((el) => el.getAttribute('data-tune-setter'))).toContain(
      'you',
    )
  })
})

describe('which frames are part of it', () => {
  it('is all of the page that have it, hidden ones too, but a locked one and one that is drawn', async () => {
    await open(corners(12), { html: corners(20), hidden: true }, { html: corners(30), locked: true }, corners(16), {
      html: corners(38),
      pageId: 'p',
    })
    const value = () => square().getAttribute('aria-valuetext')
    expect(value()).toBe('12 to 38px')
    act(() => useStore.getState().setStream('e', { name: 'Claude Code' }))
    expect(value()).toBe('12 to 20px')
    act(() => useStore.getState().setStream('e', null))
    await settle()
    expect(value()).toBe('12 to 38px')
    change('c', { locked: false, html: corners(39) })
    await settle()
    expect(value()).toBe('12 to 39px')
  })

  it('comes once, when the HTML of all of them is here', async () => {
    await open(corners(12), corners(20), { html: '', htmlDeferred: true })
    expect(box.querySelector('[data-tune]')).toBeNull()
    act(() => useStore.getState().mergeFrameHtml([{ id: 'c', html: corners(30) }]))
    await settle()
    expect(square().getAttribute('aria-valuetext')).toBe('12 to 30px')
  })

  it('is a group without a row when they share nothing', async () => {
    await open(corners(12), '<p>Nothing</p>')
    expect(titles()).toEqual(['Getting started', 'Background', 'Tune the whole app'])
    expect(box.querySelector('[data-tune]')).toBeNull()
    expect(box.querySelector('[data-tune-none]')).not.toBeNull()
  })
})

describe('the hand of somebody else on some of them', () => {
  afterEach(() => act(forgetHands))
  const pull = (variable: string, text: string, frameIds: string, kept?: true) =>
    act(() => {
      const pulls = [{ variable, text, frameIds: frameIds.split(' '), ...(kept && { kept }) }]
      receiveHand({ type: 'slider:pull', pull: 'one', userId: 'noe', name: 'Noé', pulls })
    })
  const shows = () => [
    square().getAttribute('aria-valuetext'),
    square().dataset.tuneSquare,
    row('--corners').querySelector('[data-tune-hand]')?.textContent,
  ]

  it('moves the row to where the frames are, and is on the square when it has the frame of the square', async () => {
    await open(corners(12), corners(20), corners(16))
    /* the lowest one: the square stands for another frame */
    pull('--corners', '14', 'a')
    expect(shows()).toEqual(['14 to 20px', 'left', undefined])
    pull('--corners', '30', 'a')
    expect(shows()).toEqual(['16 to 30px', 'others', 'Noé'])
    expect(says(square())).toBe('30px, Noé is moving it. From 0px to 40px')
    pull('--corners', '25', 'a b c')
    expect(shows()).toEqual(['25px', 'others', 'Noé'])
    pull('--corners', '25', 'a b c', true)
    expect(shows()).toEqual(['25px', 'others', undefined])
    act(forgetHands)
    expect(shows()).toEqual(['12 to 20px', 'left', undefined])
    expect(server.saves).toEqual([])
  })

  it('shows what somebody else has just chosen, whole or mixed', async () => {
    const one = kinds('#1f5c43', 'summer', 'off', '"Hi"')
    await open(one, one)
    const chosen = () => row('--season').querySelector('[role="radio"][aria-checked="true"]')?.textContent
    expect(chosen()).toBe('Summer')
    pull('--season', 'winter', 'a b', true)
    expect(chosen()).toBe('Winter')
    expect(row('--season').querySelector('[data-tune-setter]')!.getAttribute('data-tune-setter')).toBe('others')
    pull('--season', 'winter', 'b', true)
    expect(chosen()).toBeUndefined()
    expect(row('--season').textContent).toContain('mixed')
  })
})
