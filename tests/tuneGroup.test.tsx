// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FRAME_CHECKS_VERSION, htmlFingerprint, type FrameChecks } from '../shared/frameChecks'
import { readSliders, writeSlider, type OptionSlider, type PlainSlider } from '../shared/sliders'
import { sliderlessFingerprint } from '../shared/sliderTrial'
import type { Canvas, Frame, Presence } from '../shared/types'
import type { NumberRowProps } from '../src/components/tune/NumberRow'

const server = vi.hoisted(() => ({
  saves: [] as string[],
  people: [] as { id: string; name: string }[],
  /** what the route of the answers says to the next one */
  answers: [] as { variable: string; asked: number; answer: string }[],
  answered: (): Promise<unknown> => Promise.resolve(),
  /** the checks that were asked for */
  checks: [] as unknown[],
  /** how many times each row was drawn, by its variable */
  drawn: {} as Record<string, number>,
}))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
vi.mock('../src/lib/auth', () => {
  const session = { data: { user: { id: 'maya', name: 'Maya' } } }
  return { authClient: { useSession: () => session } }
})
vi.mock('../src/lib/api', () => ({
  ApiError: class extends Error {
    constructor(
      readonly status: number,
      readonly body: Record<string, unknown> = {},
    ) {
      super(`${status}`)
    }
  },
  api: {
    canvasPeople: () => Promise.resolve(server.people),
    frame: () => Promise.resolve(now()),
    answerSlider: (_id: string, body: { variable: string; asked: number; answer: string }) => {
      server.answers.push(body)
      return server.answered()
    },
    /* the checks of a frame that waits: their answer is not of these tests */
    runFrameChecks: (_id: string, how: unknown) => {
      server.checks.push(how)
      return new Promise(() => {})
    },
    updateFrame: (_id: string, patch: Partial<Frame>) => {
      server.saves.push(patch.html!)
      const frame = { ...now(), html: patch.html!, updatedAt: now().updatedAt + 1 }
      useStore.getState().upsertFrame(frame)
      return Promise.resolve(frame)
    },
  },
}))
vi.mock('../src/components/tune/NumberRow', async (original) => {
  const { NumberRow } = await original<typeof import('../src/components/tune/NumberRow')>()
  return {
    NumberRow: (props: NumberRowProps) => {
      server.drawn[props.slider.variable] = (server.drawn[props.slider.variable] ?? 0) + 1
      return <NumberRow {...props} />
    },
  }
})

const { useStore } = await import('../src/lib/store')
const { ApiError } = await import('../src/lib/api')
const { clearHistory, undo } = await import('../src/lib/history')
const { keepSlidersNow, showSliders, giveSlidersBack, holdPageForSliders, sendWaitingSliders } =
  await import('../src/lib/sliderEdits')
const { handIsFree, holdInHand } = await import('../src/lib/sliderHand')
const { agentBegan, agentEnded, agentWrote } = await import('../src/lib/agentMoves')
const { forgetHands, receiveHand } = await import('../src/lib/otherHands')
const { TuneGroup } = await import('../src/components/tune/TuneGroup')
const { ColourRow } = await import('../src/components/tune/ColourRow')
const { ChoiceRow } = await import('../src/components/tune/ChoiceRow')
const { SwitchRow } = await import('../src/components/tune/SwitchRow')
const { WordRow } = await import('../src/components/tune/WordRow')
const { TooltipProvider } = await import('../src/components/ui/tooltip')

const slider = (name: string, more: string, value: number | string) =>
  `<style data-doop-slider="${name}" ${more}>:root{--${name.toLowerCase()}:${value}}</style>`
const TIME = 'data-min="5" data-max="21" data-step="0.25" data-unit="time"'
const MIST = 'data-min="0" data-max="100" data-step="1" data-unit="%"'
const BY = ' data-by="Claude Code"'
const lake = (time = slider('Time', TIME + BY, 16), mist = slider('Mist', MIST, 40)) =>
  `<html><head>${time}${mist}<style data-doop-slider="Season" data-options="Summer, Winter">:root{--season:summer}</style></head><body><p>Boats</p></body></html>`

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root
let box: HTMLDivElement
const reachedCanvas = vi.fn()

const now = () => useStore.getState().canvas!.frames.find((frame) => frame.id === 'f')!
const saved = (variable = '--time') => {
  const { text, setBy, left } = readSliders(now().html).sliders.find((one) => one.variable === variable)!
  return { text, setBy, left }
}
const row = (variable = '--time') => box.querySelector<HTMLElement>(`[data-tune-row="${variable}"]`)!
const square = (variable = '--time') => row(variable).querySelector<HTMLElement>('[role="slider"]')!
const tick = () => row().querySelector<HTMLElement>('[data-tune-tick]')
const input = () => box.querySelector('input')
const says = (variable = '--time') =>
  box.ownerDocument.getElementById(square(variable).getAttribute('aria-describedby')!)!.textContent
const settled = () => act(async () => void (await vi.advanceTimersByTimeAsync(20)))

function open(html: string, more: Partial<Frame> = {}) {
  const frame = { id: 'f', canvasId: 'c', pageId: 'p', name: 'Lake', html, updatedAt: 1, ...more } as Frame
  const other = { ...frame, id: 'g', name: 'Other', html: '' }
  act(() => {
    useStore.setState({ canvas: null, streams: {}, drawnFrames: {}, presences: {}, notice: null, selectedIds: [] })
    useStore.getState().setCanvas({
      id: 'c',
      name: 'C',
      role: 'edit',
      pages: [{ id: 'p', name: 'P' }],
      frames: [frame, other],
    } as unknown as Canvas)
  })
}
function Column() {
  const frame = useStore((s) => s.canvas?.frames[0])
  return frame ? (
    <TooltipProvider>
      <TuneGroup key={frame.id} frame={frame} />
    </TooltipProvider>
  ) : null
}
function press(key: string, init: KeyboardEventInit = {}, on: Element = document.activeElement!) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  act(() => void on.dispatchEvent(event))
  act(() => void on.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true })))
  return event
}
function type(text: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(), text)
    input()!.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
/** Somebody else, or an agent, writes the frame. */
const write = (html: string, agent?: string) =>
  act(() => {
    const frame = { ...now(), html, updatedAt: now().updatedAt + 1 }
    if (agent) agentWrote(frame, agent)
    useStore.getState().upsertFrame(frame)
  })
const pick = (...ids: string[]) => act(() => useStore.setState({ selectedIds: ids }))

beforeEach(() => {
  vi.useFakeTimers()
  Object.assign(server, { saves: [], people: [], checks: [], drawn: {}, answers: [] })
  clearHistory()
  handIsFree()
  reachedCanvas.mockClear()
  window.addEventListener('keydown', reachedCanvas)
  open(lake())
  box = document.createElement('div')
  document.body.append(box)
  root = createRoot(box)
  act(() => root.render(<Column />))
})
afterEach(async () => {
  act(() => root.unmount())
  await vi.runAllTimersAsync()
  box.remove()
  window.removeEventListener('keydown', reachedCanvas)
  vi.useRealTimers()
})

describe('the rows', () => {
  it('are the sliders of the frame that work, in its order, and a frame without one says so', () => {
    expect([...box.querySelectorAll<HTMLElement>('[data-tune-row]')].map((el) => el.dataset.tuneRow)).toEqual([
      '--time',
      '--mist',
    ])
    expect(box.querySelector('h3')!.textContent).toBe('Tune')
    write('<p>Boats</p>')
    expect(box.querySelector('[data-tune]')).toBeNull()
    expect(box.querySelector('[data-tune-none]')!.textContent).toBe('No sliders on this page yet.Give me some')
  })

  it('tell a screen reader the name, the value as it is written, the two ends and who set it', () => {
    const el = square()
    expect(document.getElementById(el.getAttribute('aria-labelledby')!)!.textContent).toBe('Time')
    const read = ['aria-valuetext', 'aria-valuenow', 'aria-valuemin', 'aria-valuemax'].map((name) =>
      el.getAttribute(name),
    )
    expect(read).toEqual(['16:00', '16', '5', '21'])
    expect(says()).toBe('As Claude Code left it. From 5:00 to 21:00')
    expect(says('--mist')).toBe('As the agent left it. From 0% to 100%')
  })

  it('are one stop of Tab each, and the tick is another', async () => {
    const rows = () => box.querySelector('[data-tune]')!.querySelectorAll<HTMLElement>('*')
    const stops = () => [...rows()].filter((el) => el.tabIndex >= 0).length
    expect(stops()).toBe(2)
    act(() => square().focus())
    press('ArrowRight')
    expect(stops()).toBe(3)
  })

  it('draw alone while one of twelve is pulled', () => {
    const many = Array.from({ length: 12 }, (_, at) => slider(`S${at}`, MIST, 40)).join('')
    open(`<html><head>${many}</head><body></body></html>`)
    expect(box.querySelectorAll('[data-tune-row]')).toHaveLength(12)
    server.drawn = {}
    for (const text of ['41', '42', '43', '44']) act(() => showSliders([{ frameId: 'f', variable: '--s3', text }]))
    expect(Object.keys(server.drawn)).toEqual(['--s3'])
    act(() => giveSlidersBack([{ frameId: 'f', variable: '--s3' }]))
  })

  it('keep the focus and the number that is typed when an agent adds a slider above', async () => {
    act(() => square('--mist').focus())
    press('Enter')
    type('55')
    const field = input()
    write(lake(slider('Wind', MIST, 3) + slider('Time', TIME + BY, 16)), 'Claude Code')
    expect(input()).toBe(field)
    expect(document.activeElement).toBe(field)
    press('Enter')
    await settled()
    expect(saved('--mist').text).toBe('55')
  })
})

describe('where a number breaks the layout', () => {
  const PAST_18 = 'Past 18:00, the title is cut on a phone.'
  const found = (html: string, holds: number, triedAt = 1): Partial<Frame> => ({
    width: 800,
    height: 600,
    checks: {
      version: FRAME_CHECKS_VERSION,
      htmlHash: htmlFingerprint(html),
      sliders: {
        htmlHash: htmlFingerprint(html),
        sliderlessHash: sliderlessFingerprint(html),
        width: 800,
        height: 600,
        triedAt,
        limits: { '--time': { past: { holds, ruleId: 'FC-CLIP', onPhone: true, title: true } } },
      },
    } as unknown as FrameChecks,
  })
  const red = () => row().querySelector('[data-tune-break]')
  const sentence = () => row().querySelector('[role="status"]')!.textContent
  const show = (text: string) => act(() => showSliders([{ frameId: 'f', variable: '--time', text }]))
  const answer = (holds: number, triedAt: number) =>
    act(() => useStore.getState().patchFrameLocal('f', found(now().html, holds, triedAt)))

  it('is said for the value that shows, and not for the last one that holds', () => {
    open(lake(), found(lake(), 18))
    expect([red() !== null, sentence()]).toEqual([true, ''])
    show('18')
    expect(sentence()).toBe('')
    show('18.25')
    expect(sentence()).toBe(PAST_18)
    expect(row().querySelector('[data-tune-number]')!.className).toContain('text-danger')
    expect(row('--mist').querySelector('[data-tune-break]')).toBeNull()
    act(() => giveSlidersBack([{ frameId: 'f', variable: '--time' }]))
    expect(sentence()).toBe('')
  })

  it('waits for the hand to let go when a new result comes under it', () => {
    open(lake(), found(lake(), 18))
    show('17')
    answer(12, 2)
    expect(sentence()).toBe('')
    act(() => giveSlidersBack([{ frameId: 'f', variable: '--time' }]))
    expect(sentence()).toBe('Past 12:00, the title is cut on a phone.')
  })

  it('follows a value that is pulled on the canvas, and holds its room and a new result until the hand is free', () => {
    open(lake(), found(lake(), 18))
    const time = { frameId: 'f', variable: '--time', name: 'Time' }
    act(() => holdInHand(time))
    show('19')
    expect([sentence(), row().querySelector('p')!.className]).toEqual([
      PAST_18,
      expect.not.stringContaining('invisible'),
    ])
    show('17')
    answer(12, 2)
    expect([sentence(), row().querySelector('p')!.className]).toEqual([PAST_18, expect.stringContaining('invisible')])
    act(() => {
      handIsFree()
      giveSlidersBack([time])
    })
    expect(sentence()).toBe('Past 12:00, the title is cut on a phone.')
  })

  it('moves no row under a hand that is on another one, when somebody else goes into the red', () => {
    open(lake(), found(lake(), 18))
    act(() => holdInHand({ frameId: 'f', variable: '--mist', name: 'Mist' }))
    write(writeSlider(lake(), '--time', '20', { setBy: 'rui' })!)
    expect([square().getAttribute('aria-valuenow'), sentence()]).toEqual(['20', ''])
    act(() => handIsFree())
    expect(sentence()).toBe(PAST_18)
  })

  it('keeps its room while somebody else pulls at the edge of the red, and moves no row under one’s own hand', () => {
    open(lake(), found(lake(), 18))
    const pull = (text: string) =>
      act(() => {
        const pulls = text ? [{ variable: '--time', text, frameIds: ['f'] }] : []
        receiveHand({ type: 'slider:pull', pull: 'one', userId: 'rui', name: 'Rui', pulls })
      })
    pull('20')
    expect(sentence()).toBe(PAST_18)
    pull('17')
    expect(row().querySelector('p')!.className).toContain('invisible')
    pull('')
    expect(sentence()).toBe('')
    act(() => holdInHand({ frameId: 'f', variable: '--mist', name: 'Mist' }))
    pull('20')
    expect([square().getAttribute('aria-valuenow'), sentence()]).toEqual(['20', ''])
    act(() => {
      handIsFree()
      forgetHands()
    })
  })

  it('is not asked for in a frame whose sliders are all of another kind', async () => {
    const birds = '<style data-doop-slider="Birds" data-kind="switch">:root{--birds:on}</style>'
    const later = () => act(async () => void (await vi.advanceTimersByTimeAsync(10_000)))
    open(`<html><head>${birds}</head><body></body></html>`)
    await later()
    expect([row('--birds') !== null, server.checks]).toEqual([true, []])
    write(`<html><head>${birds}${slider('Mist', MIST, 40)}</head><body></body></html>`)
    await later()
    expect(server.checks).toEqual([{ force: false, sliders: true }])
  })

  it('stays when a slider moves, and goes with any other change or a new size', () => {
    open(lake(), found(lake(), 18))
    write(writeSlider(lake(), '--time', '20', { setBy: 'maya' })!)
    expect(sentence()).toBe(PAST_18)
    write(now().html.replace('Boats', 'Ships'))
    expect([red(), sentence()]).toEqual([null, ''])
    open(lake(), found(lake(), 18))
    expect(red()).not.toBeNull()
    act(() => useStore.getState().patchFrameLocal('f', { width: 700 }))
    expect(red()).toBeNull()
  })

  it('is not shown while an agent draws the frame', () => {
    open(lake(), found(lake(), 12))
    expect(sentence()).not.toBe('')
    act(() => useStore.setState({ streams: { f: { name: 'Claude Code' } } as never }))
    expect([red(), sentence()]).toEqual([null, ''])
    act(() => useStore.setState({ streams: {} }))
    expect(red()).not.toBeNull()
  })
})

describe('the keys', () => {
  beforeEach(() => act(() => square().focus()))

  it.each([
    ['ArrowRight', {}, '16.25'],
    ['ArrowUp', {}, '16.25'],
    ['ArrowLeft', {}, '15.75'],
    ['ArrowDown', {}, '15.75'],
    ['ArrowRight', { shiftKey: true }, '18.5'],
    ['ArrowLeft', { shiftKey: true }, '13.5'],
    ['Home', {}, '5'],
    ['End', {}, '21'],
  ])('%s %j sets %s, and does not reach the canvas', async (key, init, text) => {
    expect(press(key, init).defaultPrevented).toBe(true)
    expect(square().getAttribute('aria-valuenow')).toBe(text)
    act(() => keepSlidersNow())
    await settled()
    expect(saved().text).toBe(text)
    expect(reachedCanvas).not.toHaveBeenCalled()
  })

  it('save a held arrow once, half a second after the last key', async () => {
    for (let at = 0; at < 12; at++) {
      press('ArrowRight', { repeat: at > 0 })
      await act(async () => void (await vi.advanceTimersByTimeAsync(100)))
    }
    expect(square().getAttribute('aria-valuenow')).toBe('19')
    await act(async () => void (await vi.advanceTimersByTimeAsync(390)))
    expect(server.saves).toHaveLength(0)
    await act(async () => void (await vi.advanceTimersByTimeAsync(30)))
    expect(server.saves).toHaveLength(1)
    expect(saved()).toEqual({ text: '19', setBy: 'maya', left: '16' })
    await act(() => undo())
    expect(saved().text).toBe('16')
  })

  it.each([
    ['the row loses the focus', () => square().blur()],
    ['the row goes away', () => root.render(null)],
  ])('save it at once when %s', async (_what, leave) => {
    press('ArrowRight')
    act(leave)
    await settled()
    expect(server.saves).toHaveLength(1)
    await act(async () => void (await vi.advanceTimersByTimeAsync(1_000)))
    expect(server.saves).toHaveLength(1)
  })

  it('give the value back with Esc before it is kept', async () => {
    press('ArrowRight')
    press('Escape')
    await act(async () => void (await vi.advanceTimersByTimeAsync(1_000)))
    expect(square().getAttribute('aria-valuenow')).toBe('16')
    expect(server.saves).toEqual([])
    expect(reachedCanvas).not.toHaveBeenCalled()
  })

  it.each([
    ['z', { metaKey: true }],
    ['s', { metaKey: true }],
    ['.', { ctrlKey: true }],
    ['Tab', {}],
  ])('leave %s %j to the app', (key, init) => {
    expect(press(key, init).defaultPrevented).toBe(false)
    expect(reachedCanvas).toHaveBeenCalledTimes(1)
  })

  it.each(['Backspace', 'Delete', 'Escape'])('do not let %s delete the frame or let go of it', (key) => {
    press(key)
    expect(reachedCanvas).not.toHaveBeenCalled()
    expect(square().getAttribute('aria-valuenow')).toBe('16')
  })

  it('that are still down when the row goes away do not move the frame', () => {
    act(() => void square().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })))
    write('<p>Boats</p>')
    const send = (type: string, repeat = false) =>
      document.body.dispatchEvent(new KeyboardEvent(type, { key: 'ArrowRight', repeat, bubbles: true }))
    send('keydown', true)
    expect(reachedCanvas).not.toHaveBeenCalled()
    send('keyup')
    send('keydown')
    expect(reachedCanvas).toHaveBeenCalledTimes(1)
  })
})

describe('a number that is typed', () => {
  const typeIn = (text: string, variable = '--time') => {
    act(() => square(variable).focus())
    press('Enter')
    type(text)
  }

  it.each([
    ['18:45', '18.75'],
    ['18.75', '18.75'],
    ['18,75', '18.75'],
    ['  18:45 ', '18.75'],
    ['99', '21'],
  ])('reads %j as the hour %s', async (typed, text) => {
    typeIn(typed)
    press('Enter')
    await settled()
    expect(saved().text).toBe(text)
    expect(document.activeElement).toBe(square())
    expect(input()).toBeNull()
    expect(reachedCanvas).not.toHaveBeenCalled()
  })

  it.each(['31%', '31 %', ' 31 ', '31.2'])('reads %j as 31', async (typed) => {
    typeIn(typed, '--mist')
    press('Enter')
    await settled()
    expect(saved('--mist').text).toBe('31')
  })

  it.each(['', 'soon', '18:75', '1 2', '16:00'])('changes nothing for %j', async (typed) => {
    typeIn(typed)
    press('Enter')
    await settled()
    expect(server.saves).toEqual([])
    expect(document.activeElement).toBe(square())
  })

  it('is kept when one leaves the field, and not with Esc', async () => {
    typeIn('18')
    act(() => input()!.blur())
    await settled()
    expect(saved().text).toBe('18')
    typeIn('19')
    press('Escape')
    await settled()
    expect(saved().text).toBe('18')
    expect(document.activeElement).toBe(square())
    expect(reachedCanvas).not.toHaveBeenCalled()
  })

  it('is kept when the column goes away', async () => {
    typeIn('18')
    act(() => root.render(null))
    await settled()
    expect(saved().text).toBe('18')
    expect(server.saves).toHaveLength(1)
  })

  it('says so when its slider has left the frame meanwhile', async () => {
    typeIn('18')
    write('<p>Boats</p>')
    await settled()
    expect(server.saves).toEqual([])
    expect(useStore.getState().notice?.text).toBe('“Time” is not in this frame any more. Nothing was changed.')
  })
})

describe('a value on its way when', () => {
  /** The hand has the row and has gone a quarter of it to the left. */
  function pull() {
    Object.assign(row(), {
      setPointerCapture: () => {},
      releasePointerCapture: () => {},
      hasPointerCapture: () => false,
      getBoundingClientRect: () => ({ width: 200 }),
    })
    const send = (type: string, clientX: number) =>
      row().dispatchEvent(
        new PointerEvent(type, { pointerId: 1, isPrimary: true, button: 0, clientX, bubbles: true, cancelable: true }),
      )
    act(() => {
      send('pointerdown', 100)
      send('pointermove', 50)
    })
    expect(square().getAttribute('aria-valuenow')).toBe('12')
  }

  it('the column goes under the hand is kept once', async () => {
    pull()
    act(() => root.render(null))
    await settled()
    expect([saved().text, server.saves.length]).toEqual(['12', 1])
  })

  it('its slider goes under the hand is not written, and a notice says so', async () => {
    pull()
    write('<p>Boats</p>')
    await settled()
    expect(server.saves).toEqual([])
    expect(useStore.getState().notice?.text).toBe('“Time” is not in this frame any more. Nothing was changed.')
  })

  it.each([
    ['short enough leaves with the page', '', false],
    ['too long for that is saved, and the browser asks first', 'x'.repeat(70_000), true],
  ])('the tab closes, in a frame %s', async (_what, more, asks) => {
    open(lake().replace('Boats', `Boats${more}`))
    act(() => square().focus())
    press('ArrowRight')
    const closing = new Event('beforeunload', { cancelable: true })
    act(() => {
      holdPageForSliders(closing as BeforeUnloadEvent)
      sendWaitingSliders()
    })
    await settled()
    expect(closing.defaultPrevented).toBe(asks)
    expect([saved().text, server.saves.length]).toEqual(['16.25', 1])
  })
})

describe('whose value it is', () => {
  const colour = (variable = '--time') => square(variable).dataset.tuneSquare
  const by = (who: string, text = '18') => writeSlider(lake(), '--time', text, { setBy: who })!

  it('is yours, with the way back to where the agent left it', async () => {
    expect([colour(), tick()]).toEqual(['left', null])
    act(() => square().focus())
    press('ArrowRight')
    expect(colour()).toBe('you')
    expect(says()).toMatch(/^Set by you\./)
    act(() => keepSlidersNow())
    await settled()
    expect(colour()).toBe('you')
    expect(tick()!.getAttribute('aria-label')).toBe('Back to 16:00, as Claude Code left it')

    act(() => tick()!.focus())
    act(() => tick()!.click())
    await settled()
    expect(saved()).toMatchObject({ text: '16', setBy: null })
    expect([colour(), tick()]).toEqual(['left', null])
    /* the tick had the focus */
    expect(document.activeElement).toBe(square())
  })

  it('leaves Enter to a tick that has the focus', () => {
    write(by('maya'))
    act(() => tick()!.focus())
    expect(press('Enter').defaultPrevented).toBe(false)
    expect(input()).toBeNull()
  })

  it('goes back with the keyboard right after a release, whose own click is not one', () => {
    write(by('maya'))
    Object.assign(row(), {
      setPointerCapture: () => {},
      releasePointerCapture: () => {},
      hasPointerCapture: () => false,
    })
    const release = () =>
      act(() => {
        for (const type of ['pointerdown', 'pointerup'])
          square().dispatchEvent(new PointerEvent(type, { pointerId: 1, isPrimary: true, button: 0, bubbles: true }))
      })
    release()
    act(() => void tick()!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })))
    expect(square().getAttribute('aria-valuenow')).toBe('18')
    release()
    act(() => void tick()!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 })))
    expect(square().getAttribute('aria-valuenow')).toBe('16')
  })

  it('is somebody else’s, by the name of the people here, or with no name', async () => {
    write(by('rui'))
    await settled()
    expect(colour()).toBe('others')
    expect(says()).toMatch(/^Set by somebody else\./)
    act(() =>
      useStore.setState({ presences: { x: { kind: 'human', userId: 'rui', name: 'Rui' } as unknown as Presence } }),
    )
    expect(says()).toMatch(/^Set by Rui\./)
    expect(now().html).not.toContain('Rui')
  })

  it('has no name for an agent that left none', () => {
    write(writeSlider(lake(), '--mist', '50', { setBy: 'maya' })!)
    const back = row('--mist').querySelector('[data-tune-tick]')!
    expect(back.getAttribute('aria-label')).toBe('Back to 40%, as the agent left it')
  })

  it('is cyan when an agent has moved it, until the frame was picked and let go', () => {
    write(lake(slider('Time', TIME + BY, 19)), 'Claude Code')
    expect([colour(), colour('--mist')]).toEqual(['agent', 'left'])
    expect(says()).toMatch(/^Claude Code has just moved it\./)
    expect(tick()).toBeNull()
    pick('g')
    expect(colour()).toBe('agent')
    pick('f')
    expect(colour()).toBe('agent')
    pick()
    expect(colour()).toBe('left')
  })

  it('is cyan for one that an agent adds to a frame that is there, and white in one it draws from nothing', () => {
    write(lake(undefined, slider('Mist', MIST, 40) + slider('Wind', MIST, 3)), 'Claude Code')
    expect([colour(), colour('--mist'), colour('--wind')]).toEqual(['left', 'left', 'agent'])
    open('<html><head></head><body></body></html>')
    write(lake(), 'Claude Code')
    expect([colour(), colour('--mist')]).toEqual(['left', 'left'])
  })

  it('is cyan, then white, when an agent moves the value of a person', () => {
    write(by('maya'))
    write(lake(slider('Time', TIME + BY, 19)), 'Claude Code')
    expect(colour()).toBe('agent')
    pick('f')
    pick()
    expect(colour()).toBe('left')
  })

  it('is never an agent’s after a person or ⌘Z', () => {
    write(by('rui'))
    write(lake())
    expect(colour()).toBe('left')
  })

  it('compares a drawing that came in pieces once it is over, and keeps the rows meanwhile', () => {
    act(() => {
      agentBegan('f', 'Claude Code')
      useStore.setState({ streams: { f: { name: 'Claude Code' } } as never })
    })
    write('<html><head>', 'Claude Code')
    expect(box.querySelectorAll('[data-tune-row]')).toHaveLength(2)
    expect(square().getAttribute('aria-disabled')).toBe('true')
    expect(says()).toMatch(/^Claude Code is drawing this frame\./)
    write(lake(slider('Time', TIME + BY, 19)), 'Claude Code')
    act(() => {
      useStore.setState({ streams: {} })
      agentEnded('f')
    })
    expect([colour(), colour('--mist')]).toEqual(['agent', 'left'])
    expect(square().hasAttribute('aria-disabled')).toBe(false)
  })

  it('leaves its colour to a value that one set between two drawings that follow at once', () => {
    const draw = (html: string) => {
      act(() => agentBegan('f', 'Claude Code'))
      write(html, 'Claude Code')
      act(() => agentEnded('f'))
    }
    const wind = (more: string, value: number) => lake() + slider('Wind', MIST + more, value)
    draw(wind('', 3))
    expect(colour('--wind')).toBe('agent')
    write(wind(' data-set-by="maya" data-left="3"', 5))
    draw(wind(' data-set-by="maya" data-left="3"', 5) + slider('Rain', MIST, 1))
    expect([colour('--wind'), colour('--rain')]).toEqual(['you', 'agent'])
  })

  it('cannot be changed in a locked frame, which says so', async () => {
    write(by('maya'))
    act(() => useStore.getState().upsertFrame({ ...now(), locked: true }))
    expect(says()).toMatch(/^This frame is locked\./)
    act(() => square().focus())
    press('ArrowRight')
    press('Enter')
    act(() => tick()!.click())
    await act(async () => void (await vi.advanceTimersByTimeAsync(1_000)))
    expect(input()).toBeNull()
    expect(server.saves).toEqual([])
    expect(reachedCanvas).not.toHaveBeenCalled()
  })
})

describe('the hand of somebody else', () => {
  const pull = (text: string, more: { kept?: true } = {}, who = { userId: 'rui', name: 'Rui Costa' }) =>
    act(() =>
      receiveHand({
        type: 'slider:pull',
        pull: 'one',
        ...who,
        pulls: [{ frameIds: ['f'], variable: '--time', text, ...more }],
      }),
    )
  const over = () => act(() => receiveHand({ type: 'slider:pull', pull: 'one', name: '', pulls: [] }))
  const name = () => row().querySelector('[data-tune-hand]')?.textContent
  const status = () => row().querySelector('span[role="status"]')!
  const shows = () => [square().getAttribute('aria-valuetext'), square().dataset.tuneSquare, name()]
  afterEach(() => act(forgetHands))

  it('is on the square, with the name beside it, until it lets go', () => {
    pull('12')
    expect(shows()).toEqual(['12:00', 'others', 'Rui Costa'])
    expect(says()).toBe('Rui Costa is moving it. From 5:00 to 21:00')
    expect(row('--mist').querySelector('[data-tune-hand]')).toBeNull()
    /* let go, and not saved yet: the value and its colour stay, without the name */
    pull('12', { kept: true })
    expect(shows()).toEqual(['12:00', 'others', undefined])
    expect(says()).toBe('Set by Rui Costa. From 5:00 to 21:00')
    over()
    expect(shows()).toEqual(['16:00', 'left', undefined])
    expect(server.saves).toEqual([])
  })

  it('is told to a screen reader once, and the row does not draw again for a hand that is still', () => {
    const region = status()
    let changes = 0
    const watch = new MutationObserver((all) => (changes += all.length))
    watch.observe(region, { childList: true, characterData: true, subtree: true })
    for (const text of ['12', '13', '14']) pull(text)
    changes += watch.takeRecords().length
    expect([status(), region.textContent, changes]).toEqual([region, 'Rui Costa is moving Time', 1])
    const drawn = server.drawn['--time']
    pull('14')
    expect(server.drawn['--time']).toBe(drawn)
    watch.disconnect()
  })

  it('gives way to one’s own, and is yellow when it is one’s own account in another tab', () => {
    pull('12')
    act(() => showSliders([{ frameId: 'f', variable: '--time', text: '18' }]))
    expect(shows()).toEqual(['18:00', 'you', undefined])
    act(() => giveSlidersBack([{ frameId: 'f', variable: '--time' }]))
    expect(shows()).toEqual(['12:00', 'others', 'Rui Costa'])
    pull('13', {}, { userId: 'maya', name: 'Maya' })
    expect(shows()).toEqual(['13:00', 'you', 'Maya'])
  })

  it('does not show in a frame that is locked or that an agent draws, nor a value it does not take', () => {
    pull('99')
    expect(shows()).toEqual(['16:00', 'left', undefined])
    pull('12')
    act(() => useStore.getState().patchFrameLocal('f', { locked: true }))
    expect(shows()).toEqual(['16:00', 'left', undefined])
    act(() => useStore.getState().patchFrameLocal('f', { locked: false }))
    act(() => useStore.getState().setStream('f', { name: 'Claude Code' }))
    expect(shows()).toEqual(['16:00', 'left', undefined])
  })
})

/* ---- the four other kinds ---- */

const KINDS = `<html><head>
<style data-doop-slider="Paint" data-kind="colour" data-options="#1F5C43, #fff, #000, #8a3324" data-by="Claude Code">:root{--paint:#1f5c43}</style>
${slider('Water', MIST, 40)}
<style data-doop-slider="Season" data-kind="choice" data-options="LATE SUMMER, Winter, Dawn" data-by="Claude Code">:root{--season:late-summer}</style>
<style data-doop-slider="Birds" data-kind="switch" data-by="Claude Code">:root{--birds:off}</style>
<style data-doop-slider="Sign" data-kind="word" data-by="Claude Code">:root{--sign:"Brightside"}</style>
</head><body><p>Boats</p></body></html>`

describe('a colour, a choice, a switch and a word', () => {
  const OTHERS = ['--paint', '--season', '--birds', '--sign']
  const radios = (variable: string) => [...row(variable).querySelectorAll<HTMLElement>('[role="radio"]')]
  const chosen = (variable: string) =>
    radios(variable).flatMap((el) => (el.getAttribute('aria-checked') === 'true' ? [el.textContent || el.title] : []))
  const toggle = () => row('--birds').querySelector<HTMLElement>('[role="switch"]')!
  const field = () => row('--sign').querySelector('input')!
  const setter = (variable: string) => row(variable).querySelector<HTMLElement>('[data-tune-setter]')
  const control = (variable: string) =>
    row(variable).querySelector<HTMLElement>('[role="radiogroup"], [role="switch"], input')!
  const heard = (variable: string, attribute = 'aria-describedby') =>
    document.getElementById(control(variable).getAttribute(attribute)!)!.textContent
  const click = (el: HTMLElement) => act(() => el.click())
  const later = () => act(async () => void (await vi.advanceTimersByTimeAsync(1_000)))
  const setBy = (variable: string, text: string, who = 'maya') =>
    write(writeSlider(now().html, variable, text, { setBy: who })!)

  beforeEach(() => open(KINDS))

  it('stand at their place among the numbers', () => {
    const rows = [...box.querySelectorAll<HTMLElement>('[data-tune-row]')].map((el) => el.dataset.tuneRow)
    expect(rows).toEqual(['--paint', '--water', '--season', '--birds', '--sign'])
  })

  it('tell a screen reader the name, the choice, how many there are and who set it', () => {
    expect(OTHERS.map((variable) => heard(variable, 'aria-labelledby'))).toEqual(['Paint', 'Season', 'Birds', 'Sign'])
    expect(OTHERS.map((variable) => heard(variable))).toEqual(OTHERS.map(() => 'As Claude Code left it'))
    const read = (el: HTMLElement) =>
      ['aria-label', 'aria-checked', 'aria-posinset', 'aria-setsize'].map((name) => el.getAttribute(name))
    expect(radios('--paint').map(read)).toEqual([
      ['#1F5C43', 'true', '1', '4'],
      ['#fff', 'false', '2', '4'],
      ['#000', 'false', '3', '4'],
      ['#8a3324', 'false', '4', '4'],
    ])
    expect(radios('--season').map((el) => [el.textContent, ...read(el).slice(1)])).toEqual([
      ['LATE SUMMER', 'true', '1', '3'],
      ['Winter', 'false', '2', '3'],
      ['Dawn', 'false', '3', '3'],
    ])
    expect(toggle().getAttribute('aria-checked')).toBe('false')
    expect(field().value).toBe('Brightside')
  })

  it.each([
    ['a colour', '--paint', () => radios('--paint')[2]!, '#000'],
    ['an option', '--season', () => radios('--season')[1]!, 'winter'],
    ['a switch', '--birds', () => toggle(), 'on'],
  ])('keep %s once, as soon as one clicks, and one ⌘Z takes it back', async (_what, variable, at, text) => {
    const before = saved(variable).text
    click(at())
    await settled()
    expect(saved(variable)).toEqual({ text, setBy: 'maya', left: before })
    expect(server.saves).toHaveLength(1)
    await act(() => undo())
    await later()
    expect(saved(variable)).toMatchObject({ text: before, setBy: null })
  })

  it('write nothing for a choice that is already the one of now', async () => {
    click(radios('--paint')[0]!) // "#1F5C43", and the frame has "#1f5c43"
    click(radios('--season')[0]!) // "LATE SUMMER"
    act(() => field().focus())
    press('Enter')
    await later()
    expect(server.saves).toEqual([])
    expect([setter('--paint'), setter('--season'), setter('--sign')]).toEqual([null, null, null])
  })

  it('go round their options with the arrows, and are kept once at the end', async () => {
    act(() => radios('--paint')[0]!.focus())
    const seen = ['ArrowRight', 'ArrowDown', 'ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowUp'].map((key) => {
      expect(press(key).defaultPrevented).toBe(true)
      expect(document.activeElement).toBe(radios('--paint').find((el) => el.getAttribute('aria-checked') === 'true'))
      return chosen('--paint')[0]
    })
    expect(seen).toEqual(['#fff', '#000', '#8a3324', '#1F5C43', '#8a3324', '#000'])
    expect(server.saves).toEqual([])
    await later()
    expect(server.saves).toHaveLength(1)
    expect(saved('--paint').text).toBe('#000')

    act(() => radios('--season')[0]!.focus())
    press('End')
    expect(chosen('--season')).toEqual(['Dawn'])
    press('Home')
    expect(chosen('--season')).toEqual(['LATE SUMMER'])
    press('ArrowRight')
    press('Escape')
    expect([chosen('--season'), document.activeElement]).toEqual([['LATE SUMMER'], radios('--season')[0]])
    await later()
    expect(server.saves).toHaveLength(1)
    expect(reachedCanvas).not.toHaveBeenCalled()
  })

  it('keep what waits when one leaves the row, not when one goes from an option to the next', async () => {
    act(() => radios('--paint')[0]!.focus())
    press('ArrowRight')
    press('ArrowRight')
    await settled()
    expect(server.saves).toHaveLength(0)
    act(() => toggle().focus())
    await settled()
    expect(server.saves).toHaveLength(1)
  })

  it('leave no key to the canvas but the chords and Tab', () => {
    const keys = ['ArrowLeft', 'ArrowUp', 'Home', 'End', 'Escape', 'Backspace', 'Delete', ' ', 'Enter']
    for (const el of [radios('--paint')[0]!, radios('--season')[0]!, toggle(), row('--sign')])
      for (const key of keys) press(key, {}, el)
    expect(reachedCanvas).not.toHaveBeenCalled()
    for (const init of [
      { key: 'z', metaKey: true },
      { key: 's', ctrlKey: true },
      { key: '.', metaKey: true },
    ])
      press(init.key, init, toggle())
    press('Tab', {}, toggle())
    expect(reachedCanvas).toHaveBeenCalledTimes(4)
  })

  it('press a switch once, however long Enter is held', () => {
    expect(press('Enter', {}, toggle()).defaultPrevented).toBe(false)
    expect(press('Enter', { repeat: true }, toggle()).defaultPrevented).toBe(true)
  })

  describe('the word', () => {
    const typeWord = (text: string) =>
      act(() => {
        field().focus()
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), text)
        field().dispatchEvent(new Event('input', { bubbles: true }))
      })
    const word = () => JSON.parse(saved('--sign').text.replaceAll('<\\/', '</')) as string

    it.each(['Say "hi" \\ \'bye\'', '</style><b>x', 'Lake 🚤 côté', ''])('keeps %j with Enter', async (text) => {
      typeWord(text)
      press('Enter')
      await settled()
      expect(word()).toBe(text)
      expect(readSliders(now().html).sliders).toHaveLength(5)
      expect(field().value).toBe(text)
      expect([server.saves.length, document.activeElement]).toEqual([1, row('--sign')])
    })

    it('is kept when one leaves the field or the row goes away, and not with Esc', async () => {
      typeWord('Lakeside')
      act(() => field().blur())
      await settled()
      expect(word()).toBe('Lakeside')
      typeWord('Seaside')
      press('Escape')
      await settled()
      expect([word(), field().value, document.activeElement]).toEqual(['Lakeside', 'Lakeside', row('--sign')])
      typeWord('Hillside')
      act(() => root.render(null))
      await settled()
      expect(word()).toBe('Hillside')
      expect(server.saves).toHaveLength(2)
    })

    it('does not take the Enter of an accent for the end', async () => {
      typeWord('Caf´')
      press('Enter', { isComposing: true })
      await settled()
      expect([server.saves.length, document.activeElement]).toEqual([0, field()])
    })

    it('stays while somebody else changes it, and the last one kept wins', async () => {
      typeWord('Mine')
      setBy('--sign', '"Theirs"', 'rui')
      expect(field().value).toBe('Mine')
      press('Enter')
      await settled()
      expect(word()).toBe('Mine')
      /* typed and taken back by hand: nothing to keep over the word of somebody else */
      typeWord('Mine!')
      typeWord('Mine')
      setBy('--sign', '"Theirs"', 'rui')
      press('Enter')
      await settled()
      expect([word(), field().value]).toEqual(['Theirs', 'Theirs'])
    })

    it('opens again with Enter on the row', () => {
      typeWord('Lakeside')
      press('Enter')
      press('Enter')
      expect(document.activeElement).toBe(field())
    })
  })

  describe('the square beside the name', () => {
    const LEFT = [
      ['--paint', '#000', 'Back to #1F5C43, as Claude Code left it'],
      ['--season', 'winter', 'Back to LATE SUMMER, as Claude Code left it'],
      ['--birds', 'on', 'Back to off, as Claude Code left it'],
      ['--sign', '"Lakeside"', 'Back to Brightside, as Claude Code left it'],
    ] as const

    it('is there once the value is not the agent’s, and goes back to it', async () => {
      expect(OTHERS.map(setter)).toEqual([null, null, null, null])
      for (const [variable, text, words] of LEFT) {
        const { left } = saved(variable)
        setBy(variable, text)
        expect([setter(variable)!.dataset.tuneSetter, setter(variable)!.getAttribute('aria-label')]).toEqual([
          'you',
          words,
        ])
        expect(heard(variable)).toBe('Set by you')
        act(() => setter(variable)!.focus())
        expect(press('ArrowRight').defaultPrevented).toBe(true)
        expect(press('Enter').defaultPrevented).toBe(false)
        click(setter(variable)!)
        await settled()
        expect(saved(variable)).toMatchObject({ text: left, setBy: null })
        expect(setter(variable)).toBeNull()
        expect(row(variable).contains(document.activeElement)).toBe(true)
      }
      expect(document.activeElement).toBe(row('--sign'))
    })

    it('is pink for somebody else, and has words for an empty word', () => {
      const empty = KINDS.replace('"Brightside"', '""')
      write(writeSlider(empty, '--sign', '"Lakeside"', { setBy: 'rui' })!)
      expect([setter('--sign')!.dataset.tuneSetter, heard('--sign')]).toEqual(['others', 'Set by somebody else'])
      expect(setter('--sign')!.getAttribute('aria-label')).toBe('Back to no word, as Claude Code left it')
    })

    it('is cyan for one an agent has just moved or added, and does nothing', async () => {
      const added = `<style data-doop-slider="Sky" data-kind="colour" data-options="#123,#456">:root{--sky:#123}</style>`
      write(KINDS.replace('--birds:off', '--birds:on').replace('</head>', `${added}</head>`), 'Claude Code')
      for (const variable of ['--birds', '--sky']) {
        expect(setter(variable)!.dataset.tuneSetter).toBe('agent')
        expect(setter(variable)!.getAttribute('role')).toBe('img')
        expect(setter(variable)!.getAttribute('aria-label')).toBe('Claude Code has just moved it')
        click(setter(variable)!)
      }
      await later()
      expect([server.saves, setter('--paint')]).toEqual([[], null])
    })
  })

  it('show their value and do nothing in a locked frame, which says so', async () => {
    setBy('--birds', 'on')
    act(() => useStore.getState().upsertFrame({ ...now(), locked: true }))
    expect(OTHERS.map((variable) => heard(variable))).toEqual([
      'This frame is locked. As Claude Code left it',
      'This frame is locked. As Claude Code left it',
      'This frame is locked. Set by you',
      'This frame is locked. As Claude Code left it',
    ])
    expect(OTHERS.map((variable) => control(variable).getAttribute('aria-disabled'))).toEqual(OTHERS.map(() => 'true'))
    click(radios('--paint')[2]!)
    click(radios('--season')[1]!)
    click(toggle())
    click(setter('--birds')!)
    press('ArrowRight', {}, radios('--paint')[0])
    await later()
    expect(field().readOnly).toBe(true)
    expect(server.saves).toEqual([])
    expect(toggle().getAttribute('aria-checked')).toBe('true')
  })

  it('show nothing chosen when they are for several frames that do not agree', () => {
    const nothing = { who: null, says: '', tick: null, off: null, onGiveBack() {}, onLeave() {}, onKeepSoon() {} }
    const [paint, , season, birds, sign] = readSliders(KINDS).sliders
    const kept: string[] = []
    const onKeep = (text: string) => void kept.push(text)
    act(() =>
      root.render(
        <>
          <ColourRow {...nothing} slider={paint as OptionSlider} text={null} onKeep={onKeep} />
          <ChoiceRow {...nothing} slider={season as OptionSlider} text={null} onKeep={onKeep} />
          <SwitchRow {...nothing} slider={birds as PlainSlider} text={null} onKeep={onKeep} />
          <WordRow {...nothing} slider={sign as PlainSlider} text={null} onKeep={onKeep} />
        </>,
      ),
    )
    expect([...chosen('--paint'), ...chosen('--season'), field().value]).toEqual([''])
    click(radios('--paint')[0]!)
    click(radios('--season')[0]!)
    click(toggle())
    expect(kept).toEqual(['#1F5C43', 'late-summer', 'on'])
  })
})

describe('what an agent asks', () => {
  const WHY = 'It looks better <b>so</b>.'
  /** Set by `who`, and Codex would like `wish`. */
  const asked = (name: string, more: string, value: string, wish: string, at = 1000, who = 'maya') =>
    slider(
      name,
      `${more} data-set-by="${who}" data-ask="${wish}" data-ask-why="${WHY.replaceAll('<', '&lt;')}" data-ask-by="Codex" data-ask-at="${at}"`,
      value,
    )
  const question = (variable = '--time') => box.querySelector<HTMLElement>(`[data-tune-question="${variable}"]`)
  const part = (what: string, variable?: string) => question(variable)?.querySelector(`[data-tune-${what}]`)
  const buttons = () => [...question()!.querySelectorAll('button')]
  const notice = () => useStore.getState().notice?.text
  const said = () => box.querySelector('[data-question-said]')!.textContent
  const ofTime = (at?: number, who?: string) => lake(asked('Time', TIME + BY, '18.75', '16', at, who))

  it.each([
    ['a number, which has its line', 'Time', TIME, '18.75', '16', 'You set Time to 18:45.', undefined],
    [
      'a colour',
      'Paint',
      'data-kind="colour" data-options="#1F5C43,#ffffff"',
      '#1F5C43',
      '#ffffff',
      'You set Paint to #1F5C43.',
      '#FFFFFF',
    ],
    [
      'a choice',
      'Season',
      'data-kind="choice" data-options="Late summer,Winter"',
      'late-summer',
      'winter',
      'You set Season to Late summer.',
      'Winter',
    ],
    ['a switch', 'Birds', 'data-kind="switch"', 'on', 'off', 'You set Birds to on.', 'off'],
    ['a word', 'Sign', 'data-kind="word"', '"Pier"', '&quot;Boats&quot;', 'You set Sign to Pier.', 'Boats'],
  ])('is said in words for %s', (_what, name, more, value, wish, set, would) => {
    open(`<html><head>${asked(name, more, value, wish)}</head><body></body></html>`)
    const variable = `--${name.toLowerCase()}`
    /* what comes from an agent is text */
    expect(part('why', variable)!.textContent).toBe(`${set} ${WHY}`)
    const sentence = part('would', variable)?.textContent
    expect(sentence?.toLowerCase()).toBe(would && `codex would like ${would.toLowerCase()}.`)
    expect(!!part('would-swatch', variable)).toBe(name === 'Paint')
    expect(!!row(variable).querySelector('[data-tune-wish]')).toBe(name === 'Time')
  })

  it('says whom it asks to the others, by the name of now or with none, and they may answer', async () => {
    server.people = [{ id: 'noe', name: 'Noé' }]
    open(ofTime(1000, 'noe'))
    await settled()
    expect([part('asks')!.textContent, part('why')!.textContent]).toEqual(['asks Noé', `Noé set Time to 18:45. ${WHY}`])
    open(ofTime(1000, 'gone'))
    await settled()
    expect([part('asks')!.textContent, part('why')!.textContent]).toEqual([
      'asks somebody else',
      `Somebody else set Time to 18:45. ${WHY}`,
    ])
    expect(buttons().map((el) => [el.textContent, el.disabled])).toEqual([
      ['Move it', false],
      ['Keep mine', false],
    ])
  })

  it('is heard once when it comes, and read again with its group', () => {
    write(ofTime(7001))
    expect(said()).toBe(`Codex asks you about Time. ${WHY}`)
    const group = question()!
    expect([group.getAttribute('role'), group.getAttribute('aria-label')]).toEqual(['group', 'A question about Time'])
    const read = document.getElementById(group.getAttribute('aria-describedby')!)!.textContent
    expect(read).toContain(`Codexasks you`)
    expect(read).toContain(WHY)
    /* one comes back to the frame: nothing is said by itself */
    open(ofTime(7001))
    act(() => root.render(<div key="again" />))
    act(() => root.render(<Column />))
    expect(said()).toBe('')
    write(ofTime(7002))
    expect(said()).toBe(`Codex asks you about Time. ${WHY}`)
  })

  it('adds two stops of Tab, and none for its cyan square', () => {
    open(ofTime())
    const stops = [...box.querySelector('[data-tune]')!.querySelectorAll<HTMLElement>('*')].filter(
      (el) => el.tabIndex >= 0,
    )
    expect(stops.map((el) => el.textContent || el.getAttribute('role'))).toEqual([
      'slider',
      'Move it',
      'Keep mine',
      'slider',
    ])
    expect(row().querySelector('[data-tune-wish]')!.getAttribute('aria-hidden')).toBe('true')
  })

  it('stays after a pull that ends where it began, and goes with one that does not', async () => {
    open(ofTime())
    act(() => square().focus())
    press('ArrowRight')
    press('ArrowLeft')
    act(() => keepSlidersNow())
    await settled()
    expect(question()).not.toBeNull()
    press('ArrowRight')
    act(() => keepSlidersNow())
    await settled()
    expect([saved().text, question()]).toEqual(['19', null])
    act(() => void undo())
    await settled()
    expect([saved().text, !!question()]).toEqual(['18.75', true])
  })

  it('comes and goes once the hand has let go, so that no row moves under it', () => {
    write(ofTime())
    act(() => holdInHand({ frameId: 'f', variable: '--mist', name: 'Mist' }))
    const time = (more: string, value: string) => lake(slider('Time', `${TIME + BY} data-set-by="maya"${more}`, value))
    write(time('', '12'))
    expect([!!question(), square().getAttribute('aria-valuetext')]).toEqual([true, '12:00'])
    act(handIsFree)
    expect(question()).toBeNull()
    act(() => holdInHand({ frameId: 'f', variable: '--mist', name: 'Mist' }))
    write(ofTime(7003))
    expect([question(), said()]).toEqual([null, ''])
    act(handIsFree)
    expect([!!question(), said()]).toEqual([true, `Codex asks you about Time. ${WHY}`])
  })

  it('is answered once, with its own time, and says why an answer did nothing', async () => {
    open(ofTime(5000))
    let refuse = (_error: unknown) => {}
    server.answered = () => new Promise((_, reject) => (refuse = reject))
    const [move] = buttons()
    act(() => move!.click())
    expect(server.answers).toEqual([{ variable: '--time', asked: 5000, answer: 'move' }])
    expect(buttons().every((el) => el.disabled)).toBe(true)
    const moved = { ...now(), html: lake(), updatedAt: now().updatedAt + 1 }
    await act(async () =>
      refuse(
        new ApiError(409, {
          refusal: 'over',
          answered: { how: 'moved', name: 'Noé', shown: '16:00' },
          frame: moved,
        } as never),
      ),
    )
    expect([notice(), question(), saved().text]).toEqual(['Noé has already moved “Time” to 16:00.', null, '16'])

    for (const [error, words] of [
      [
        new ApiError(409, { refusal: 'locked' } as never),
        'This frame cannot be changed now. The question still waits.',
      ],
      [new ApiError(500, {} as never), 'Your answer could not be saved. The question still waits.'],
    ] as const) {
      open(ofTime(5000))
      server.answered = () => Promise.reject(error)
      await act(async () => buttons()[1]!.click())
      expect([notice(), !!question(), buttons().some((el) => el.disabled)]).toEqual([words, true, false])
    }
  })

  it('cannot be answered in a locked frame', () => {
    open(ofTime(), { locked: true })
    expect(buttons().every((el) => el.disabled)).toBe(true)
  })

  it('waits while somebody else has a hand on the slider, whose value is the answer once it lets go', () => {
    open(ofTime())
    const pull = (text: string, kept?: true) =>
      act(() => {
        const pulls = text ? [{ variable: '--time', text, frameIds: ['f'], ...(kept && { kept }) }] : []
        receiveHand({ type: 'slider:pull', pull: 'one', userId: 'rui', name: 'Rui', pulls })
      })
    const areOff = () => buttons().map((el) => el.disabled)
    expect(areOff()).toEqual([false, false])
    pull('12')
    expect(row().querySelector('[data-tune-hand]')!.textContent).toBe('Rui')
    expect(row().querySelector('[data-tune-wish]')).not.toBeNull()
    expect(part('why')!.textContent).toBe(`You set Time to 18:45. ${WHY}`)
    expect(areOff()).toEqual([true, true])
    pull('12', true)
    expect(areOff()).toEqual([true, true])
    /* it gave the value back: the question is yours again */
    pull('')
    expect(areOff()).toEqual([false, false])
    act(forgetHands)
  })

  it('stands under the sentence in danger, which neither its coming nor its going takes away', () => {
    const html = lake(slider('Time', `${TIME + BY} data-left="16" data-set-by="maya"`, '18.75'))
    const checks = {
      version: FRAME_CHECKS_VERSION,
      htmlHash: htmlFingerprint(html),
      sliders: {
        htmlHash: htmlFingerprint(html),
        sliderlessHash: sliderlessFingerprint(html),
        width: 800,
        height: 600,
        triedAt: 1,
        limits: { '--time': { past: { holds: 18, ruleId: 'FC-CLIP', onPhone: true, title: true } } },
      },
    } as unknown as FrameChecks
    const red = () => [
      !!row().querySelector('[data-tune-break]'),
      row().querySelector('[role="status"]')!.textContent,
      !!question(),
    ]
    const SAID = 'Past 18:00, the title is cut on a phone.'
    open(html, { width: 800, height: 600, checks })
    expect(red()).toEqual([true, SAID, false])
    const ask = { text: '16', why: WHY, by: 'Codex', at: 1000 }
    write(writeSlider(html, '--time', '18.75', { setBy: 'maya', ask })!)
    expect(red()).toEqual([true, SAID, true])
    expect(row().compareDocumentPosition(question()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    write(writeSlider(html, '--time', '18.75', { setBy: 'maya', refused: '16' })!)
    expect(red()).toEqual([true, SAID, false])
  })
})
