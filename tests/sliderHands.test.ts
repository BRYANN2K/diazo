// @vitest-environment happy-dom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Canvas, ClientMessage, Frame } from '../shared/types'
import type { PulledSlider } from '../shared/sliderPull'

const room = vi.hoisted(() => ({
  said: [] as { at: number; pulls: PulledSlider[] }[],
  save: null as null | ((result: unknown) => void),
}))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
vi.mock('../src/lib/ws', () => ({
  sendWs: (message: ClientMessage) => {
    if (message.type === 'slider:pull') room.said.push({ at: Date.now(), pulls: message.pulls })
    return true
  },
}))
vi.mock('../src/lib/api', () => ({
  ApiError: class extends Error {},
  api: {
    updateFrame: () => new Promise((resolve, reject) => (room.save = (frame) => (frame ? resolve(frame) : reject()))),
    frame: () => Promise.reject(new Error('not asked for')),
  },
}))

import { registerFrameWindow, unregisterFrameWindow } from '../src/lib/frameBridge'
import { HAND_STILL_MS } from '../src/lib/myHand'
import { forgetHands, framesAlone, HAND_LOST_MS, handOn, receiveHand, useOtherHands } from '../src/lib/otherHands'
import { giveSlidersBack, keepSliders, showSliders, useShownSliders } from '../src/lib/sliderEdits'
import { readSliders } from '../shared/sliders'
import { useStore } from '../src/lib/store'

const HTML =
  '<style data-doop-slider="Time" data-min="5" data-max="21" data-step="0.25">:root{--time:16}</style>' +
  '<style data-doop-slider="Paint" data-kind="colour" data-options="#1F5C43,#1D4E89">:root{--paint:#1F5C43}</style>'

const frame = (id: string, more: Partial<Frame> = {}) =>
  ({
    id,
    canvasId: 'c',
    pageId: 'p',
    name: id,
    x: 0,
    y: 0,
    width: 400,
    height: 300,
    html: HTML,
    updatedAt: 1,
    ...more,
  }) as Frame
let canvases = 0
function open(...frames: Frame[]) {
  useStore.setState({ streams: {}, drawnFrames: {}, notice: null })
  useStore
    .getState()
    .setCanvas({ id: `c${++canvases}`, name: 'C', pages: [{ id: 'p', name: 'P' }], frames } as unknown as Canvas)
}

/** The live document of a frame, as far as the bridge goes: what it was told to show, in order. */
function mount(id: string) {
  const tunes: Record<string, string>[] = []
  const types: string[] = []
  const win = {
    postMessage: (data: { type: string; values?: Record<string, string> }) => {
      types.push(data.type)
      if (data.type === 'doop:tune') tunes.push(data.values!)
    },
  } as unknown as Window
  registerFrameWindow(id, win)
  return { win, types, shows: () => tunes.at(-1) ?? {}, count: () => tunes.length }
}

const pull = (text: string, frameId = 'a', variable = '--time') => ({ frameId, variable, text })
/** The same, as the room has it: one value and its frames. */
const said = (text: string, frameIds = 'a', variable = '--time') => ({ variable, text, frameIds: frameIds.split(' ') })
const hear = (hand: string, ...pulls: PulledSlider[]) =>
  receiveHand({ type: 'slider:pull', pull: hand, userId: `account-${hand}`, name: hand, pulls })
const lastSaid = () => room.said.at(-1)?.pulls

/* one clock for all: the throttle remembers when it last let a message go */
beforeAll(() => void vi.useFakeTimers())
afterAll(() => void vi.useRealTimers())
beforeEach(() => {
  open(frame('a'), frame('b'))
  room.said = []
  room.save = null
})
afterEach(() => {
  forgetHands()
  vi.advanceTimersByTime(1_000)
})

describe('what a hand says to the room', () => {
  it('is ten messages a second at most, one for all its frames, and the last value', () => {
    for (let at = 0; at < 60; at++) {
      showSliders([pull(String(5 + at / 4)), pull(String(5 + at / 4), 'b')])
      vi.advanceTimersByTime(1000 / 60)
    }
    vi.advanceTimersByTime(100)
    expect(room.said.length).toBeLessThanOrEqual(11)
    expect(room.said.length).toBeGreaterThanOrEqual(9)
    expect(lastSaid()).toEqual([said('19.75', 'a b')])
    giveSlidersBack([pull(''), pull('', 'b')])
  })

  it('ends once, and no late value comes after the end', () => {
    showSliders([pull('17')])
    showSliders([pull('18')])
    giveSlidersBack([pull('')])
    expect(room.said.map(({ pulls }) => pulls)).toEqual([[said('17')], []])
    vi.advanceTimersByTime(HAND_STILL_MS * 3)
    expect(room.said).toHaveLength(2)
  })

  it('goes on while the hand holds still, sooner than the others would take it for lost', () => {
    showSliders([pull('17')])
    vi.advanceTimersByTime(HAND_LOST_MS)
    expect(room.said).toHaveLength(3)
    expect(HAND_STILL_MS * 2).toBeLessThan(HAND_LOST_MS)
    giveSlidersBack([pull('')])
  })

  it.each(['saved', 'refused'])('says that a value is let go, then that its save is over: %s', async (how) => {
    showSliders([pull('17')])
    const saved = keepSliders([pull('18')], 'me')
    expect(lastSaid()).toEqual([{ ...said('18'), kept: true }])
    await vi.waitFor(() => expect(room.save).toBeTruthy())
    /* another slider is taken before the first is saved: one message has both */
    showSliders([pull('#1D4E89', 'a', '--paint')])
    vi.advanceTimersByTime(100)
    expect(lastSaid()).toEqual([said('#1D4E89', 'a', '--paint'), { ...said('18'), kept: true }])
    room.save!(how === 'saved' ? frame('a', { updatedAt: 2, html: HTML.replace('16', '18') }) : null)
    await vi.runOnlyPendingTimersAsync()
    await saved.catch(() => {})
    expect(lastSaid()).toEqual([said('#1D4E89', 'a', '--paint')])
    giveSlidersBack([pull('', 'a', '--paint')])
    expect(lastSaid()).toEqual([])
  })

  it('says one value once for all its frames, and names five hundred at most', () => {
    const many = Array.from({ length: 510 }, (_, at) => pull('17', `f${at}`))
    showSliders(many.slice(0, 50))
    expect(lastSaid()).toEqual([
      { variable: '--time', text: '17', frameIds: many.slice(0, 50).map((one) => one.frameId) },
    ])
    /* as long as one that names each frame, and little more */
    expect(JSON.stringify(lastSaid()).length).toBeLessThan(500)
    showSliders(many)
    vi.advanceTimersByTime(100)
    expect(lastSaid()!.map((one) => one.frameIds.length)).toEqual([500])
    giveSlidersBack(many)
    expect(lastSaid()).toEqual([])
  })

  it('leaves out of several what somebody locks before it lets go', async () => {
    showSliders([pull('17'), pull('17', 'b')])
    useStore.getState().patchFrameLocal('b', { locked: true })
    const saved = keepSliders([pull('18'), pull('18', 'b')], 'me')
    expect(lastSaid()).toEqual([{ ...said('18'), kept: true }])
    await vi.waitFor(() => expect(room.save).toBeTruthy())
    room.save!(null)
    await vi.runOnlyPendingTimersAsync()
    await saved.catch(() => {})
    expect(lastSaid()).toEqual([])
  })
})

describe('the hand of somebody else', () => {
  it('shows only what the slider of this frame takes', () => {
    const a = mount('a')
    for (const lie of [
      said('blue'),
      said('400'),
      said('1e308'),
      said('4', 'a', '--water'),
      said('#ffffff', 'a', '--paint'),
      said('17', 'gone'),
    ])
      hear('rui', lie)
    expect(a.count()).toBe(0)
    hear('rui', said('17'), said('#1D4E89', 'a', '--paint'), said('x', 'a', '--water'))
    expect(a.shows()).toEqual({ '--time': '17', '--paint': '#1D4E89' })
    /* nothing of it is one's own: not in what this page saves, nor in the frame */
    expect(useShownSliders.getState().shown).toEqual({})
    expect(useStore.getState().canvas!.frames[0]!.html).toBe(HTML)
    hear('rui')
    expect(a.shows()).toEqual({})
    /* the document has what is saved before the value leaves */
    expect(a.types.slice(-2)).toEqual(['doop:sliders', 'doop:tune'])
    unregisterFrameWindow('a', a.win)
  })

  it('is under one’s own, and of two others the last to move shows', () => {
    const a = mount('a')
    hear('rui', said('17'))
    hear('noe', said('12'))
    expect(a.shows()).toEqual({ '--time': '12' })
    /* rui holds still, and says so */
    hear('rui', said('17'))
    expect(a.shows()).toEqual({ '--time': '12' })
    showSliders([pull('20')])
    hear('rui', said('18'))
    expect(a.shows()).toEqual({ '--time': '20' })
    giveSlidersBack([pull('')])
    expect(a.shows()).toEqual({ '--time': '18' })
    const time = readSliders(HTML).sliders[0]!
    expect(handOn(useOtherHands.getState().hands, 'a', time)!.hand.name).toBe('rui')
    hear('rui')
    expect(a.shows()).toEqual({ '--time': '12' })
    unregisterFrameWindow('a', a.win)
  })

  it('is gone after five seconds without a word, or with the connection', () => {
    const a = mount('a')
    hear('rui', said('17'))
    vi.advanceTimersByTime(HAND_LOST_MS - 1)
    hear('rui', said('17'))
    vi.advanceTimersByTime(HAND_LOST_MS - 1)
    expect(a.shows()).toEqual({ '--time': '17' })
    vi.advanceTimersByTime(1)
    expect(a.shows()).toEqual({})
    hear('rui', said('17'))
    forgetHands()
    expect(a.shows()).toEqual({})
    expect(useOtherHands.getState().hands).toEqual({})
    unregisterFrameWindow('a', a.win)
  })

  it('does not show in a frame that an agent draws or that is locked, and does again after', () => {
    const a = mount('a')
    hear('rui', said('17'))
    useStore.getState().setStream('a', { name: 'Claude' })
    expect(a.shows()).toEqual({})
    hear('rui', said('18'))
    expect(a.shows()).toEqual({})
    useStore.getState().setStream('a', null)
    expect(a.shows()).toEqual({ '--time': '18' })
    useStore.getState().patchFrameLocal('a', { locked: true })
    expect(a.shows()).toEqual({})
    unregisterFrameWindow('a', a.win)
  })

  it('costs nothing in a frame that is not drawn here, and is right once it is', () => {
    open(frame('a'), frame('b', { html: '', htmlDeferred: true }))
    hear('rui', said('17'), said('17', 'b'))
    const a = mount('a')
    expect(a.shows()).toEqual({ '--time': '17' })
    const b = mount('b')
    expect(b.shows()).toEqual({})
    useStore.getState().mergeFrameHtml([{ id: 'b', html: HTML }])
    expect(b.shows()).toEqual({ '--time': '17' })
    unregisterFrameWindow('a', a.win)
    unregisterFrameWindow('b', b.win)
  })

  it('makes a picture live for one frame, and not for several, nor for the last of them to be saved', () => {
    const live = () => framesAlone(useOtherHands.getState().hands)
    hear('rui', said('17'))
    expect(live()).toEqual(['a'])
    hear('noe', said('12', 'a b'))
    hear('rui')
    expect(live()).toEqual([])
    hear('noe', { ...said('12', 'b'), kept: true })
    expect(live()).toEqual([])
  })
})
