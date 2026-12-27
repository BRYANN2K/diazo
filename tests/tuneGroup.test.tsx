// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readSliders, writeSlider } from '../shared/sliders'
import type { Canvas, Frame, Presence } from '../shared/types'
import type { NumberRowProps } from '../src/components/tune/NumberRow'

const server = vi.hoisted(() => ({
  saves: [] as string[],
  people: [] as { id: string; name: string }[],
  /** how many times each row was drawn, by its variable */
  drawn: {} as Record<string, number>,
}))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
vi.mock('../src/lib/auth', () => {
  const session = { data: { user: { id: 'maya', name: 'Maya' } } }
  return { authClient: { useSession: () => session } }
})
vi.mock('../src/lib/api', () => ({
  ApiError: class extends Error {},
  api: {
    canvasPeople: () => Promise.resolve(server.people),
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
const { clearHistory, undo } = await import('../src/lib/history')
const { keepSlidersNow, showSliders, giveSlidersBack } = await import('../src/lib/sliderEdits')
const { agentBegan, agentEnded, agentWrote } = await import('../src/lib/agentMoves')
const { forgetHands, receiveHand } = await import('../src/lib/otherHands')
const { TuneGroup } = await import('../src/components/tune/TuneGroup')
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
      role: 'owner',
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
  Object.assign(server, { saves: [], people: [], drawn: {} })
  clearHistory()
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
  it('are the numbers of the frame, in its order, and there is no group without one', () => {
    expect([...box.querySelectorAll<HTMLElement>('[data-tune-row]')].map((el) => el.dataset.tuneRow)).toEqual([
      '--time',
      '--mist',
    ])
    expect(box.querySelector('h3')!.textContent).toBe('Tune')
    write('<p>Boats</p>')
    expect(box.innerHTML).toBe('')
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
    const stops = () => [...box.querySelectorAll<HTMLElement>('*')].filter((el) => el.tabIndex >= 0).length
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
        pulls: [{ frameId: 'f', variable: '--time', text, ...more }],
      }),
    )
  const over = () => act(() => receiveHand({ type: 'slider:pull', pull: 'one', name: '', pulls: [] }))
  const name = () => row().querySelector('[data-tune-hand]')?.textContent
  const status = () => row().querySelector('[role="status"]')!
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
