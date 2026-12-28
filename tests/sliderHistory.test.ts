// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Canvas, Frame } from '../shared/types'

/* the server, as far as a slider goes: it saves on a condition, or answers 409 with the newer frame */
const server = vi.hoisted(() => {
  class ApiError extends Error {
    constructor(
      readonly status: number,
      readonly body: Record<string, unknown> = {},
    ) {
      super(`${status}`)
    }
  }
  return {
    ApiError,
    frames: new Map<string, { id: string; html: string; updatedAt: number }>(),
    saves: [] as string[],
    /** what happens on the server just before each save, one after the other */
    before: [] as (() => void)[],
    /** what happens while a frame is read, one after the other */
    reading: [] as (() => void)[],
    /** how long it takes to answer, and how many saves were under way at most */
    delay: 0,
    underWay: 0,
    most: 0,
    /** the network is cut: nothing gets there and nothing comes back */
    isCut: false,
  }
})
/* how many times an HTML was parsed */
const reads = vi.hoisted(() => ({ count: 0 }))
vi.mock('parse5', async (original) => {
  const parse5 = await original<typeof import('parse5')>()
  const parse = (...args: [string]) => {
    reads.count++
    return parse5.parse(...args)
  }
  return { ...parse5, parse }
})
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
vi.mock('../src/lib/api', () => ({
  ApiError: server.ApiError,
  api: {
    frame: (id: string) => {
      if (server.isCut) return Promise.reject(new TypeError('Failed to fetch'))
      const frame = server.frames.get(id)
      server.reading.shift()?.()
      return frame ? Promise.resolve({ ...frame }) : Promise.reject(new server.ApiError(404))
    },
    updateFrame: async (id: string, patch: Partial<Frame>, expected?: number, more?: { givenBack?: string[] }) => {
      server.saves.push(id)
      server.most = Math.max(server.most, ++server.underWay)
      if (server.delay) await new Promise((resolve) => setTimeout(resolve, server.delay))
      server.underWay--
      server.before.shift()?.()
      if (server.isCut) return Promise.reject(new TypeError('Failed to fetch'))
      const frame = server.frames.get(id)
      if (!frame) return Promise.reject(new server.ApiError(404))
      if (expected !== undefined && expected !== frame.updatedAt)
        return Promise.reject(new server.ApiError(409, { frame: { ...frame } }))
      /* a question comes back by ⌘Z alone, as on the server */
      write(id, withQuestionsOf(patch.html!, frame.html, more?.givenBack))
      return Promise.resolve({ ...server.frames.get(id) })
    },
  },
}))

import { keepReadings, readSliders, withQuestionsOf, writeSlider } from '../shared/sliders'
import { clearHistory, recordUpdate, redo, undo } from '../src/lib/history'
import {
  giveSlidersBack,
  holdPageForSliders,
  keepSliders,
  keepSlidersNow,
  keepSlidersSoon,
  sendWaitingSliders,
  showSliders,
  useShownSliders,
} from '../src/lib/sliderEdits'
import { useSliderHand } from '../src/lib/sliderHand'
import { withKeptSliders } from '../src/lib/sliderSaves'
import { beginFrameSave } from '../src/lib/frameSaves'
import { useStore } from '../src/lib/store'

const ME = 'account-maya'
const NOE = 'account-noe'
const TIME = '--time'
const NEVER = Infinity

const page = (time: string, more = '', body = '<p>Boats</p>') =>
  `<style data-doop-slider="Time" data-min="5" data-max="21" data-step="0.25"${more}>:root{--time:${time}}</style>` +
  `<style data-doop-slider="Water" data-min="0" data-max="100" data-step="1">:root{--water:40}</style>${body}`

const ofFrame = (id: string) => useStore.getState().canvas!.frames.find((frame) => frame.id === id)!
const saved = (id = 'a') => server.frames.get(id)!.html
const time = (id = 'a') => {
  const { text, setBy, left } = readSliders(saved(id)).sliders.find((slider) => slider.variable === TIME)!
  return { text, setBy, left }
}
const shownNow = () => useShownSliders.getState().shown
const pull = (text: string, ...ids: string[]) =>
  (ids.length ? ids : ['a']).map((frameId) => ({ frameId, variable: TIME, text }))

/** Somebody's save reaches the server, and the room tells this page: at once, or `late` by so many
 *  milliseconds, after the server has answered whoever saved at the same moment. */
function write(id: string, html: string, late = 0) {
  const frame = { ...ofFrame(id), html, updatedAt: server.frames.get(id)!.updatedAt + 1 }
  server.frames.set(id, frame)
  const hear = () => useStore.getState().upsertFrame(frame)
  if (late === NEVER) return
  if (late) setTimeout(hear, late)
  else hear()
}
const setBy = (who: string | null, text: string, id = 'a') =>
  write(id, writeSlider(saved(id), TIME, text, { setBy: who })!)

function open(htmls: Record<string, string>) {
  const frames = Object.entries(htmls).map(
    ([id, html], at) =>
      ({
        id,
        canvasId: 'c',
        pageId: 'p',
        name: id,
        x: at * 500,
        y: 0,
        width: 400,
        height: 300,
        html,
        updatedAt: 1,
      }) as Frame,
  )
  server.frames = new Map(frames.map((frame) => [frame.id, frame]))
  useStore.setState({ canvas: null, streams: {}, drawnFrames: {}, notice: null })
  useStore.getState().setCanvas({ id: 'c', name: 'C', pages: [{ id: 'p', name: 'P' }], frames } as unknown as Canvas)
}

const lock = (id: string, locked: boolean) => {
  const frame = { ...server.frames.get(id)!, locked, updatedAt: server.frames.get(id)!.updatedAt + 1 }
  server.frames.set(id, frame)
  useStore.getState().upsertFrame({ ...ofFrame(id), ...frame })
}
/** A page of so many frames, no two with the same HTML. */
function many(count: number, words = '') {
  const ids = Array.from({ length: count }, (_, at) => `f${at}`)
  open(Object.fromEntries(ids.map((id) => [id, page('16', '', `<p>${id}${words}</p>`)])))
  return ids
}

beforeEach(() => {
  vi.useRealTimers()
  server.saves = []
  Object.assign(server, { before: [], reading: [], delay: 0, most: 0, isCut: false })
  clearHistory()
  open({ a: page('16'), b: page('12'), d: page('20') })
})

const notice = () => useStore.getState().notice?.text

describe('a value that shows', () => {
  it('saves nothing, and leaves nothing behind when it is given back', () => {
    for (let at = 0; at < 60; at++) showSliders(pull(String(5 + at / 4)))
    expect(shownNow()).toEqual({ a: { [TIME]: '19.75' } })
    giveSlidersBack(pull(''))
    expect(shownNow()).toEqual({})
    expect(server.saves).toEqual([])
    expect(ofFrame('a').html).toBe(page('16'))
  })
})

describe('a value that is kept', () => {
  it('changes its own element, once, with the account and what the agent had left', async () => {
    showSliders(pull('18'))
    await keepSliders(pull('18'), ME)
    expect(server.saves).toEqual(['a'])
    expect(saved()).toBe(page('18', ` data-left="16" data-set-by="${ME}"`))
    expect(shownNow()).toEqual({})
  })

  it('is the agent’s again at the value the agent had left', async () => {
    open({ a: page('18', ` data-left="16.0" data-set-by="${NOE}"`) })
    await keepSliders(pull('16'), ME)
    expect(saved()).toBe(page('16.0', ' data-left="16.0"'))
  })

  it('writes nothing when the frame has it already', async () => {
    showSliders(pull('16.0'))
    await keepSliders(pull('16.0'), ME)
    expect(server.saves).toEqual([])
    expect(shownNow()).toEqual({})
  })

  it('goes in the newer frame, and is saved again three times at most', async () => {
    const other = (words: string) => () => write('a', page('16', '', `<p>${words}</p>`), 5)
    server.before = [other('one'), other('two'), other('three')]
    await keepSliders(pull('18'), ME)
    expect(server.saves).toHaveLength(4)
    expect(saved()).toBe(page('18', ` data-left="16" data-set-by="${ME}"`, '<p>three</p>'))

    server.before = [other('1'), other('2'), other('3'), other('4')]
    await keepSliders(pull('19'), ME)
    expect(server.saves).toHaveLength(8)
    expect(saved()).toBe(page('16', '', '<p>4</p>'))
    expect(notice()).toBe('“Time” could not be saved. The frame shows what is saved.')
    expect(ofFrame('a').html).toContain('--time:16}')
    /* the step that is left is the first one */
    setBy(NOE, '9')
    await undo()
    expect(server.saves).toHaveLength(9)
    expect(time().text).toBe('16')
  })

  it('stays with the value that another slider got at the same moment', async () => {
    server.before = [() => write('a', writeSlider(saved(), '--water', '70', { setBy: NOE })!, 5)]
    await keepSliders(pull('18'), ME)
    expect(readSliders(saved()).sliders.map(({ text, setBy }) => [text, setBy])).toEqual([
      ['18', ME],
      ['70', NOE],
    ])
  })

  it.each([
    ['is gone', '<p>New</p>', '“Time” is not in this frame any more. Nothing was changed.'],
    [
      'has another kind',
      '<style data-doop-slider="Time" data-kind="switch">:root{--time:on}</style>',
      '“Time” does not take this value any more. The frame shows what is saved.',
    ],
  ])('has no step when its slider %s', async (_, html, words) => {
    server.before = [() => write('a', html)]
    await keepSliders(pull('18'), ME)
    expect(notice()).toBe(words)
    expect(saved()).toBe(html)
    expect(ofFrame('a').html).toBe(html)
    expect(shownNow()).toEqual({})
    const saves = server.saves.length
    await undo()
    expect(server.saves).toHaveLength(saves)
  })

  describe('when it is refused and the room is silent', () => {
    const GONE = '<p>New</p>'
    const SWITCH = '<style data-doop-slider="Time" data-kind="switch">:root{--time:on}</style><p>New</p>'
    beforeEach(() => void vi.useFakeTimers())

    /** Keep 18, and give the room the time it takes to be waited for. */
    async function keepRefused() {
      const kept = keepSliders(pull('18'), ME)
      await vi.advanceTimersByTimeAsync(9_000)
      await kept
    }

    it.each([
      ['gone', GONE, 10_000],
      ['gone', GONE, NEVER],
      ['of another kind', SWITCH, 10_000],
      ['of another kind', SWITCH, NEVER],
    ])('shows the frame of the server: slider %s, %#', async (_, html, late) => {
      server.before = [() => write('a', html, late)]
      await keepRefused()
      expect(ofFrame('a').html).toBe(html)
      expect(shownNow()).toEqual({})
      await vi.advanceTimersByTimeAsync(5_000)
      expect(ofFrame('a').html).toBe(html)
      await undo()
      await redo()
      expect(ofFrame('a').html).toBe(html)
      expect(server.saves).toEqual(['a'])
    })

    it('leaves out an older step too, and does not bring the value back', async () => {
      vi.useRealTimers()
      await keepSliders(pull('17'), ME)
      vi.useFakeTimers()
      vi.advanceTimersByTime(2_000)
      server.before = [() => write('a', GONE, NEVER)]
      await keepRefused()
      for (const press of [undo, redo]) {
        const done = press()
        await vi.advanceTimersByTimeAsync(5_000)
        await done
      }
      expect(ofFrame('a').html).toBe(GONE)
      expect(saved()).toBe(GONE)
      expect(server.saves).toEqual(['a', 'a'])
    })

    it('shows it as well when every try has failed and the slider is gone at last', async () => {
      const other = (words: string) => () => write('a', page('16', '', `<p>${words}</p>`), NEVER)
      server.before = [other('1'), other('2'), other('3'), () => write('a', GONE, NEVER)]
      await keepRefused()
      expect(server.saves).toHaveLength(4)
      expect(notice()).toBe('“Time” could not be saved. The frame shows what is saved.')
      expect(ofFrame('a').html).toBe(GONE)
    })

    it.each([
      ['still on its way', 'before', 4_000],
      ['saved before the room says so', 'before', 1_000],
      ['started while the frame is read', 'reading', 1_000],
    ] as const)('keeps a text of this page that is %s', async (_, when, ms) => {
      const text = '<p>My text</p>'
      /* no answer of the server has this text yet, only the page */
      const type = () => {
        useStore.getState().patchFrameLocal('a', { html: page('16', '', text) })
        const end = beginFrameSave('a')
        setTimeout(() => {
          write('a', text, NEVER)
          end()
        }, ms)
      }
      server.before = [
        () => {
          write('a', GONE, NEVER)
          if (when === 'before') setTimeout(type, 100)
        },
      ]
      if (when === 'reading') server.reading = [type]
      const seen: string[] = []
      const stop = useStore.subscribe(() => seen.push(ofFrame('a').html))
      await keepRefused()
      stop()
      expect(ofFrame('a').html).toBe(text)
      expect(seen).not.toContain(GONE)
    })

    it('leaves a frame alone that the room has brought further, or that an agent draws', async () => {
      const further = '<p>Further</p>'
      server.before = [
        () => {
          write('a', GONE, NEVER)
          setTimeout(() => useStore.getState().upsertFrame({ ...ofFrame('a'), html: further, updatedAt: 9 }), 500)
        },
      ]
      await keepRefused()
      expect(ofFrame('a').html).toBe(further)

      open({ a: page('16') })
      let part = ''
      server.before = [
        () => {
          write('a', GONE, NEVER)
          setTimeout(() => {
            useStore.getState().setStream('a', { name: 'Claude Code' })
            part = ofFrame('a').html
          }, 500)
        },
      ]
      const kept = keepSliders(pull('18'), ME)
      await vi.advanceTimersByTimeAsync(9_000)
      expect(ofFrame('a').html).toBe(part)
      useStore.getState().setStream('a', null)
      await vi.advanceTimersByTimeAsync(9_000)
      await kept
      expect(ofFrame('a').html).toBe(GONE)
    })

    it('does not take along another slider that somebody holds or that waits', async () => {
      const water = (text: string) => [{ frameId: 'a', variable: '--water', text }]
      const noTime = page('16').replace(/^.*?<\/style>/, '')
      server.before = [() => write('a', noTime, NEVER)]
      const kept = keepSliders(pull('18'), ME)
      await vi.advanceTimersByTimeAsync(100)
      showSliders(water('70'))
      const other = keepSliders(water('80'), ME)
      showSliders(water('90'))
      await vi.advanceTimersByTimeAsync(20_000)
      await Promise.all([kept, other])
      expect(shownNow()).toEqual({ a: { '--water': '90' } })
      expect(readSliders(saved()).sliders.map(({ text }) => text)).toEqual(['80'])
      expect(readSliders(ofFrame('a').html).sliders.map(({ text }) => text)).toEqual(['80'])
      giveSlidersBack(water(''))
    })

    it('says so and touches nothing when its canvas was left meanwhile', async () => {
      server.before = [
        () => {
          write('a', GONE, NEVER)
          useStore.getState().setCanvas(null)
        },
      ]
      const kept = keepSliders(pull('18'), ME)
      await vi.advanceTimersByTimeAsync(1_000)
      await kept
      expect(useStore.getState().canvas).toBeNull()
      expect(shownNow()).toEqual({})
      expect(saved()).toBe(GONE)
      expect(notice()).toBe('“Time” is not in this frame any more. Nothing was changed.')
    })
  })

  it('has no step when the save fails, and the frame shows what is saved', async () => {
    server.before = [
      () => {
        throw new server.ApiError(500)
      },
    ]
    await keepSliders(pull('18'), ME)
    expect(notice()).toBe('“Time” could not be saved. The frame shows what is saved.')
    expect(ofFrame('a').html).toBe(page('16'))
    expect(shownNow()).toEqual({})
    await undo()
    expect(server.saves).toEqual(['a'])
  })

  it.each([
    ['as the agent had written it', page('12', ' data-left="16.0"'), '16'],
    ['as one wrote it', page('12'), '16.0'],
  ])('leaves the page when the network is cut, %s', async (_, html, text) => {
    open({ a: html })
    server.isCut = true
    await keepSliders(pull(text), ME)
    expect(notice()).toBe('“Time” could not be saved. The frame shows what is saved.')
    expect(ofFrame('a').html).toBe(html)
    expect(shownNow()).toEqual({})
  })

  it('leaves the page when the network is cut and a text had put it there', async () => {
    /* the page takes the value from the text alone: an agent was drawing when one let go of it */
    useStore.getState().setStream('a', { name: 'Claude Code' })
    const kept = keepSliders(pull('18'), ME)
    server.before = [
      () => {
        useStore.getState().patchFrameLocal('a', { html: withKeptSliders('a', page('16', '', '<p>Mine</p>')) })
        expect(ofFrame('a').html).toContain('--time:18')
        server.isCut = true
      },
    ]
    useStore.getState().setStream('a', null)
    await kept
    expect(ofFrame('a').html).toBe(page('16', '', '<p>Mine</p>'))
  })

  it('is kept after all, with its step, when a text had taken it to the server before the refusal', async () => {
    const GONE = '<p>New</p>'
    server.before = [
      () => {
        write('a', GONE)
        /* a text that was open: the whole older document goes, with the value in it */
        const html = withKeptSliders('a', page('18', ` data-left="16" data-set-by="${ME}"`, '<p>Mine</p>'))
        useStore.getState().patchFrameLocal('a', { html })
        const end = beginFrameSave('a')
        setTimeout(() => {
          write('a', html)
          end()
        }, 50)
      },
    ]
    /* the answer has the frame from before that text */
    await keepSliders(pull('18'), ME)
    expect(notice()).toBeUndefined()
    expect(time()).toEqual({ text: '18', setBy: ME, left: '16' })
    expect(ofFrame('a').html).toBe(saved())
    await undo()
    expect(time()).toEqual({ text: '16', setBy: null, left: '16' })
  })

  it.each(['told by the room', 'not told'])('is let go when the frame was deleted, %s', async (how) => {
    server.before = [
      () => {
        server.frames.delete('a')
        if (how === 'told by the room') useStore.getState().removeFrame('a')
      },
    ]
    await keepSliders(pull('18'), ME)
    expect(notice()).toBe('“Time” could not be saved. The frame shows what is saved.')
    expect(useStore.getState().canvas!.frames.find((frame) => frame.id === 'a')?.html).toBe(
      how === 'not told' ? page('16') : undefined,
    )
    expect(shownNow()).toEqual({})
  })

  it.each([
    ['at the same moment', 0],
    ['a moment later', 100],
  ])('is refused alone when another slider was let go of %s', async (_, ms) => {
    const noTime = page('16').replace(/^.*?<\/style>/, '')
    server.before = [() => write('a', noTime, NEVER)]
    const time = keepSliders(pull('18'), ME)
    if (ms) await new Promise((resolve) => setTimeout(resolve, ms))
    const water = keepSliders([{ frameId: 'a', variable: '--water', text: '70' }], ME)
    await Promise.all([time, water])
    expect(notice()).toBe('“Time” is not in this frame any more. Nothing was changed.')
    for (const html of [saved(), ofFrame('a').html])
      expect(readSliders(html).sliders.map(({ variable, text }) => [variable, text])).toEqual([['--water', '70']])
    expect(shownNow()).toEqual({})
  })

  it('is in the text that is saved while it is on its way', () => {
    const typed = page('16', '', '<p>Boats leave</p>')
    void keepSliders(pull('18'), ME)
    /* the room answers with a frame from before the value */
    useStore.getState().upsertFrame({ ...ofFrame('a'), html: page('16') })
    expect(withKeptSliders('a', typed)).toBe(page('18', ` data-left="16" data-set-by="${ME}"`, '<p>Boats leave</p>'))
  })

  it('reaches a frame whose HTML is not loaded, and so does ⌘Z', async () => {
    const defer = () =>
      useStore
        .getState()
        .patchFrameLocal('a', { html: '', htmlDeferred: true, updatedAt: server.frames.get('a')!.updatedAt })
    defer()
    await keepSliders(pull('18'), ME)
    expect(time()).toEqual({ text: '18', setBy: ME, left: '16' })
    defer()
    await undo()
    expect(time()).toEqual({ text: '16', setBy: null, left: '16' })
  })
})

describe('while an agent draws the frame', () => {
  const draw = (on: boolean) => useStore.getState().setStream('a', on ? { name: 'Claude Code' } : null)
  /** The server has the whole; the page has a part of it only, with the date of the whole. */
  const drawn = () => {
    write('a', page('10', '', '<p>Whole</p>'))
    useStore.getState().upsertFrame({ ...ofFrame('a'), html: page('10', '', '') })
  }
  const soon = () => new Promise((resolve) => setTimeout(resolve, 20))

  it('waits, keeps showing, and is written once in the finished HTML', async () => {
    draw(true)
    drawn()
    showSliders(pull('17'))
    const first = keepSliders(pull('17'), ME)
    const last = keepSliders(pull('18'), ME)
    await soon()
    expect(server.saves).toEqual([])
    expect(shownNow()).toEqual({ a: { [TIME]: '18' } })
    draw(false)
    await Promise.all([first, last])
    expect(server.saves).toEqual(['a'])
    expect(saved()).toBe(page('18', ` data-left="10" data-set-by="${ME}"`, '<p>Whole</p>'))
    expect(shownNow()).toEqual({})
  })

  it('⌘Z does not wait for it, and is what gets written', async () => {
    showSliders(pull('18'))
    draw(true)
    const kept = keepSliders(pull('18'), ME)
    drawn()
    await undo()
    expect(shownNow()).toEqual({ a: { [TIME]: '16' } })
    expect(server.saves).toEqual([])
    draw(false)
    await kept
    await vi.waitFor(() => expect(shownNow()).toEqual({}))
    expect(server.saves).toEqual(['a'])
    expect(time()).toEqual({ text: '16', setBy: ME, left: '10' })
  })

  it('goes on when its canvas is left', async () => {
    vi.useFakeTimers()
    draw(true)
    const kept = keepSliders(pull('18'), ME)
    useStore.getState().setCanvas(null)
    await vi.advanceTimersByTimeAsync(10_000)
    server.frames.set('a', { id: 'a', html: page('16', '', '<p>Last line</p>'), updatedAt: 9 })
    await vi.advanceTimersByTimeAsync(30_000)
    expect(server.saves).toEqual([])
    /* `write` tells the page of this frame, which has no canvas open */
    useStore.getState().setCanvas({
      id: 'other',
      name: 'Other',
      pages: [{ id: 'p', name: 'P' }],
      frames: [{ id: 'a' }],
    } as unknown as Canvas)
    await vi.advanceTimersByTimeAsync(10_000)
    await kept
    expect(server.saves).toEqual(['a'])
    expect(saved()).toBe(page('18', ` data-left="16" data-set-by="${ME}"`, '<p>Last line</p>'))
  })
})

describe('a value for several frames', () => {
  it('leaves alone one that is locked, deleted or drawn by the time the hand lets go', async () => {
    showSliders(pull('18', 'a', 'b', 'd'))
    lock('a', true)
    useStore.getState().setStream('b', { name: 'Claude Code' })
    await keepSliders(pull('18', 'a', 'b', 'd'), ME)
    expect(server.saves).toEqual(['d'])
    expect([shownNow(), notice()]).toEqual([{}, undefined])
    await undo()
    expect(server.saves).toEqual(['d', 'd'])
  })

  it('leaves alone one that is locked while it waits for its turn, and names it', async () => {
    const ids = many(9)
    const kept = keepSliders(pull('18', ...ids), ME)
    lock('f8', true)
    await kept
    expect(server.saves).toEqual(ids.slice(0, 8))
    expect(notice()).toBe('“Time” could not be changed in f8.')
    expect([time('f8').text, shownNow()]).toEqual(['16', {}])
  })

  it('leaves at once one that was locked meanwhile, before the room says so', async () => {
    vi.useFakeTimers()
    server.before = [
      () => {
        const frame = { ...server.frames.get('a')!, locked: true }
        server.frames.set('a', { ...frame, updatedAt: frame.updatedAt + 1 })
      },
    ]
    const inPage = () => readSliders(ofFrame('a').html).sliders[0]!.text
    const kept = keepSliders(pull('18', 'a', 'b'), ME)
    await vi.waitFor(() => expect(server.saves).toContain('a'))
    await vi.advanceTimersByTimeAsync(100)
    expect(inPage()).toBe('16')
    await vi.advanceTimersByTimeAsync(3_000)
    await kept
    expect([inPage(), time('a').text, time('b').text]).toEqual(['16', '16', '18'])
    expect(notice()).toBe('“Time” could not be changed in a.')
  })

  it('is saved in four at a time, those in view first', async () => {
    const ids = many(9)
    /* 500px each, in a window of 1024: the camera is on the last two */
    useStore.setState({ viewport: { x: -3500, y: 0, zoom: 1 } })
    server.delay = 5
    await keepSliders(pull('18', ...ids), ME)
    expect(server.saves).toEqual(['f7', 'f8', ...ids.slice(0, 7)])
    expect(server.most).toBe(4)
    useStore.setState({ viewport: { x: 0, y: 0, zoom: 1 } })
  })

  it('is taken back at once with ⌘Z, and the frames that waited are not written', async () => {
    const ids = many(12)
    const kept = keepSliders(pull('18', ...ids), ME)
    await undo()
    expect(Object.values(shownNow()).every((texts) => texts[TIME] === '16')).toBe(true)
    await kept
    await vi.waitFor(() => expect(shownNow()).toEqual({}))
    expect(ids.map((id) => time(id).text)).toEqual(ids.map(() => '16'))
    expect(new Set(server.saves).size).toBeLessThan(ids.length)
  })

  it('makes the browser ask before the page closes, until all are saved', async () => {
    const asks = () => {
      const event = new Event('beforeunload', { cancelable: true })
      holdPageForSliders(event as BeforeUnloadEvent)
      return event.defaultPrevented
    }
    const kept = keepSliders(pull('18', ...many(6)), ME)
    expect(asks()).toBe(true)
    await kept
    expect(asks()).toBe(false)
  })

  it('is read once in each frame for each HTML it has', async () => {
    const ids = many(50, 'read')
    keepReadings(100)
    for (const id of ids) readSliders(saved(id))
    reads.count = 0
    for (let at = 0; at < 20; at++) showSliders(pull(String(10 + at / 4), ...ids))
    expect(reads.count).toBe(0)
    await keepSliders(pull('18', ...ids), ME)
    expect([reads.count, server.saves.length]).toEqual([50, 50])
    keepReadings(0)
  })
})

describe('a question of an agent in one of several frames', () => {
  const ASK = { text: '9', why: 'Morning light.', by: 'Codex', at: 1000 }
  const asked = (words = '') =>
    writeSlider(page('18', ' data-left="16"', `<p>${words}</p>`), TIME, '18', { setBy: NOE, ask: ASK })!
  const all = (ids: string[]) =>
    ids.map((id) => {
      const { text, setBy, ask } = readSliders(saved(id)).sliders[0]!
      return [text, setBy, ask?.at ?? null]
    })

  it('is answered by the pull of all of them, and one ⌘Z gives each its value, who had set it and its question', async () => {
    open({ a: page('12'), b: asked(), d: page('20', ` data-left="16" data-set-by="${ME}"`) })
    const ids = ['a', 'b', 'd']
    const before = ids.map((id) => saved(id))
    const first = [
      ['12', null, null],
      ['18', NOE, 1000],
      ['20', ME, null],
    ]
    expect(all(ids)).toEqual(first)
    showSliders(pull('10', ...ids))
    await keepSliders(pull('10', ...ids), ME)
    expect(all(ids)).toEqual(ids.map(() => ['10', ME, null]))
    await undo()
    await vi.waitFor(() => expect(shownNow()).toEqual({}))
    expect(all(ids)).toEqual(first)
    expect(saved('b')).toBe(before[1])
    await redo()
    await vi.waitFor(() => expect(shownNow()).toEqual({}))
    expect(all(ids)).toEqual(ids.map(() => ['10', ME, null]))
  })

  it('comes back also when a text is saved in that frame while its ⌘Z waits for its turn', async () => {
    const ids = many(5)
    write('f4', asked('f4'))
    await keepSliders(pull('10', ...ids), ME)
    expect(all(['f4'])).toEqual([['10', ME, null]])
    server.delay = 40
    const back = undo()
    /* four are under way: the text of the fifth goes first, and the room is late to say so */
    await vi.waitFor(() => expect(shownNow().f4).toEqual({ [TIME]: '18' }), { interval: 1 })
    const typed = withKeptSliders('f4', ofFrame('f4').html.replace('<p>f4', '<p>Boats'))
    expect(typed).toContain('data-ask=')
    useStore.getState().patchFrameLocal('f4', { html: typed })
    const { updatedAt } = server.frames.get('f4')!
    server.frames.set('f4', {
      ...server.frames.get('f4')!,
      html: withQuestionsOf(typed, saved('f4')),
      updatedAt: updatedAt + 1,
    })
    expect(all(['f4'])).toEqual([['18', NOE, null]])
    await back
    /* the room says nothing at all here, and the page waits for it a moment */
    await vi.waitFor(() => expect(shownNow()).toEqual({}), { timeout: 3000 })
    expect(all(['f4'])).toEqual([['18', NOE, 1000]])
    expect(saved('f4')).toContain('<p>Boats')
  })
})

describe('the first value that somebody changes', () => {
  const KEY = 'doop:slider-pulled'
  const noted = () => [useSliderHand.getState().hasChanged, localStorage.getItem(KEY)]
  beforeEach(() => {
    localStorage.removeItem(KEY)
    useSliderHand.setState({ hasChanged: false })
  })

  it('is noted once it is kept, now, a moment later or as the page closes', async () => {
    const doors = [
      () => keepSliders(pull('18'), ME),
      () => (keepSlidersSoon(pull('19'), ME), keepSlidersNow()),
      () => (keepSlidersSoon(pull('20'), ME), sendWaitingSliders()),
    ]
    for (const keep of doors) {
      localStorage.removeItem(KEY)
      useSliderHand.setState({ hasChanged: false })
      await keep()
      expect(noted()).toEqual([true, '1'])
    }
  })

  it('is not one that only shows, that is there already, whose slider is gone, or that is an agent’s', async () => {
    showSliders(pull('18'))
    giveSlidersBack(pull(''))
    showSliders(pull('18'))
    await keepSliders(pull('16.0'), ME)
    keepSlidersSoon(pull('18'), ME)
    keepSlidersSoon(pull('16'), ME)
    sendWaitingSliders()
    setBy(null, '12')
    write('b', '<p>New</p>')
    await keepSliders(pull('18', 'b'), ME)
    expect(noted()).toEqual([false, null])
  })
})

describe('⌘Z on a slider', () => {
  it('gives back the value from before the pull, with who had set it, whatever others did since', async () => {
    setBy(NOE, '12')
    showSliders(pull('17'))
    await keepSliders(pull('18'), ME)
    setBy(NOE, '9')
    write('a', saved().replace('Boats', 'Ferries'))
    await undo()
    expect(saved()).toBe(page('12', ` data-left="16" data-set-by="${NOE}"`, '<p>Ferries</p>'))
    await redo()
    expect(saved()).toBe(page('18', ` data-left="16" data-set-by="${ME}"`, '<p>Ferries</p>'))
  })

  it('goes back to the value from before the hand took it, not to the one that came meanwhile', async () => {
    showSliders(pull('17'))
    setBy(NOE, '9')
    await keepSliders(pull('18'), ME)
    await undo()
    expect(time()).toEqual({ text: '16', setBy: null, left: '16' })
  })

  it('is who pressed it when nobody had set the value and the agent has left another one since', async () => {
    await keepSliders(pull('18'), ME)
    write('a', page('10', ' data-left="10"'))
    await undo()
    expect(time()).toEqual({ text: '16', setBy: ME, left: '10' })
  })

  it('changes nothing when the slider is gone, and says so', async () => {
    await keepSliders(pull('18'), ME)
    write('a', '<p>New</p>')
    await undo()
    expect(saved()).toBe('<p>New</p>')
    expect(notice()).toBe('“Time” is not in this frame any more. Nothing was changed.')
    await redo()
    expect(server.saves).toEqual(['a'])
  })

  it('takes two quick values as one step, and two slow ones as two', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    await keepSliders(pull('17'), ME)
    vi.advanceTimersByTime(1400)
    await keepSliders(pull('18'), ME)
    vi.advanceTimersByTime(1600)
    await keepSliders(pull('19'), ME)
    await undo()
    expect(time().text).toBe('18')
    await undo()
    expect(time()).toEqual({ text: '16', setBy: null, left: '16' })
    await undo()
    expect(time().text).toBe('16')
  })

  it('starts a new step after a press on another slider, even one that changed nothing', async () => {
    await keepSliders(pull('17'), ME)
    const water = [{ frameId: 'a', variable: '--water', text: '40' }]
    showSliders(water)
    giveSlidersBack(water)
    await keepSliders(pull('18'), ME)
    await undo()
    expect(time().text).toBe('17')
  })

  it('is one step for several frames, and each gets its own value back', async () => {
    showSliders(pull('19', 'a', 'b', 'd'))
    /* the third has the value at first, and is written by the second gesture only */
    await keepSliders(pull('20', 'a', 'b', 'd'), ME)
    expect(server.saves).toEqual(['a', 'b'])
    await keepSliders(pull('21', 'a', 'b', 'd'), ME)
    expect([time('a').text, time('b').text, time('d').text]).toEqual(['21', '21', '21'])
    await undo()
    expect([time('a').text, time('b').text, time('d').text]).toEqual(['16', '12', '20'])
    await redo()
    expect([time('a').text, time('b').text, time('d').text]).toEqual(['21', '21', '21'])
  })

  it('leaves out of the step the frame that could not be saved', async () => {
    server.frames.delete('b')
    await keepSliders(pull('18', 'a', 'b'), ME)
    expect(notice()).toBe('“Time” could not be changed in b.')
    expect(ofFrame('b').html).toBe(page('12'))
    server.saves = []
    await undo()
    expect(server.saves).toEqual(['a'])
    expect(time().text).toBe('16')
  })

  it('gives each its own value, with who had set it and what was left, and names those it cannot', async () => {
    setBy(NOE, '14', 'd')
    server.saves = []
    await keepSliders(pull('18', 'a', 'b', 'd'), ME)
    const all = () => ['a', 'b', 'd'].map((id) => time(id))
    const kept = ['16', '12', '20'].map((left) => ({ text: '18', setBy: ME, left }))
    const before = [
      { text: '16', setBy: null, left: '16' },
      { text: '12', setBy: null, left: '12' },
      { text: '14', setBy: NOE, left: '20' },
    ]
    expect(all()).toEqual(kept)
    await undo()
    expect(all()).toEqual(before)
    await redo()
    expect(all()).toEqual(kept)
    expect(server.saves).toHaveLength(9)

    /* one changed by somebody goes back to its value from before all the same; one is locked, one deleted */
    setBy(NOE, '9', 'a')
    lock('b', true)
    server.frames.delete('d')
    useStore.getState().removeFrame('d')
    await undo()
    expect([time('a'), time('b')]).toEqual([before[0], kept[1]])
    expect(notice()).toBe('“Time” could not be put back in b and d.')
    /* those two are out of the step */
    lock('b', false)
    await redo()
    expect([time('a').text, time('b').text]).toEqual(['18', '18'])
    await undo()
    expect([time('a').text, time('b').text]).toEqual(['16', '18'])
  })

  it('names three frames at most, then how many more', async () => {
    const ids = ['Home', 'Prices', 'Map', 'About', 'Help', 'Crew']
    open(Object.fromEntries(ids.map((id) => [id, page('16')])))
    for (const id of ids.slice(1)) server.frames.delete(id)
    await keepSliders(pull('18', ...ids), ME)
    expect(notice()).toBe('“Time” could not be changed in Prices, Map, About, and 2 more.')
    expect(time('Home').text).toBe('18')
  })

  it('comes after the steps around it', async () => {
    const before = saved()
    const after = before.replace('Boats', 'Ferries')
    write('a', after)
    recordUpdate('a', { html: before }, { html: after })
    await keepSliders(pull('18'), ME)
    await undo()
    expect(saved()).toContain('Ferries')
    expect(time().text).toBe('16')
    await undo()
    expect(saved()).toBe(before)
  })
})
