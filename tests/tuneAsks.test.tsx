// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { liveFrameHtml } from '../shared/liveFrame'
import type { RunEventBody, RunState } from '../shared/runs'
import type { Canvas, Frame } from '../shared/types'
import { aCanvas, aFrame, aRun, asked, eventsOf, moved, told } from './askRows'

/* "+" and what stands under the last row of "Tune": which group has them, the keys, the focus and what
   a screen reader hears. What is sent and which state a request is in: askForSlider.test.ts. */

const mocks = vi.hoisted(() => ({ sendChat: vi.fn(), answerRun: vi.fn() }))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
vi.mock('../src/lib/auth', () => {
  const session = { data: { user: { id: 'ann', name: 'Ann' } } }
  return { authClient: { useSession: () => session } }
})
vi.mock('../src/lib/api', () => ({
  ApiError: class extends Error {},
  api: { ...mocks, canvasPeople: () => Promise.resolve([]), runFrameChecks: () => new Promise(() => {}) },
  errorMessage: (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback),
}))

const { useStore } = await import('../src/lib/store')
const { useAskField } = await import('../src/lib/askField')
const { flushWords, setWordsOwner } = await import('../src/lib/parkedWords')
const { watchSliderAsks, useSliderAsks } = await import('../src/lib/sliderAsks')
const { TuneGroup } = await import('../src/components/tune/TuneGroup')
const { SharedTune } = await import('../src/components/tune/SharedTune')
const { SliderAskSaid } = await import('../src/components/tune/TuneAsks')
const { setLocale } = await import('../src/lib/i18n')
const { DESKTOP_AWAY_REASON } = await import('../shared/localAgent')
const { TooltipProvider } = await import('../src/components/ui/tooltip')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const slider = (name: string) =>
  `<style data-doop-slider="${name}" data-min="0" data-max="9" data-step="1">:root{--${name.toLowerCase()}:4}</style>`
const lake = (...names: string[]) => `<html><head>${names.map(slider).join('')}</head><body><p>Boats</p></body></html>`

let root: Root
let box: HTMLDivElement
let stop = () => {}
let picked: string[] | null
const find = (selector: string) => box.querySelector<HTMLElement>(selector)
const plus = () => find('[data-tune-plus]')
const some = () => find('[data-tune-some]')
const field = () => find('[data-tune-field] input') as HTMLInputElement | null
const row = () => find('[data-tune-ask]')
const settle = async () => {
  for (let round = 0; round < 2; round++) await act(() => new Promise<void>((resolve) => setTimeout(resolve, 15)))
}
const press = (key: string, init: KeyboardEventInit = {}) =>
  act(async () => {
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }),
    )
  })
const click = (el: HTMLElement | null) => act(async () => el!.click())
const type = (text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), text)
    field()!.dispatchEvent(new Event('input', { bubbles: true }))
  })
/** The frames that are picked, or none: then it is the page. */
function Column() {
  const frames = useStore((s) => s.canvas?.frames) ?? []
  const chosen = picked ? frames.filter(({ id }) => picked!.includes(id)) : frames
  if (picked?.length === 1) return chosen[0] ? <TuneGroup key={picked[0]} frame={chosen[0]} /> : null
  return picked ? (
    <SharedTune title="Tune" frames={chosen} />
  ) : (
    <SharedTune title="Tune the whole app" frames={chosen} pageId="p" />
  )
}
async function open(frames: Frame[], pick: string[] | null, more: Partial<Canvas> = {}) {
  picked = pick
  act(() => useStore.setState({ canvas: aCanvas('edit', { frames, ...more }) }))
  act(() =>
    root.render(
      <TooltipProvider>
        <Column key={String(pick)} />
        <SliderAskSaid />
      </TooltipProvider>,
    ),
  )
  await settle()
}
const frame = (id: string, html = '<p>Boats</p>', more: Partial<Frame> = {}) => aFrame(id, { html, ...more })
const run = (state: RunState, bodies: RunEventBody[] = [], chatMessageId = useSliderAsks.getState().asks[0]!.id) =>
  act(() => useStore.setState({ runs: [aRun(state, { chatMessageId })], runEvents: { run_1: eventsOf(bodies) } }))
/** "birds", from the field to its row. */
async function askForBirds() {
  await click(plus())
  type('birds')
  await press('Enter')
}

beforeEach(async () => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  localStorage.clear()
  setWordsOwner('ann')
  mocks.sendChat.mockImplementation((_: string, { id, text }: { id: string; text: string }) =>
    Promise.resolve(asked(id, text, 1)),
  )
  useStore.setState({ canvas: null, runs: [], runEvents: {}, chat: [], streams: {}, notice: null, limitWall: false })
  stop = watchSliderAsks('c')
  box = document.createElement('div')
  document.body.append(box)
  root = createRoot(box)
  await open([frame('lake', lake('Water'))], ['lake'])
})
afterEach(() => {
  act(() => root.unmount())
  stop()
  flushWords()
  setWordsOwner(null)
  box.remove()
  vi.restoreAllMocks()
})

describe('where one can ask', () => {
  it('is every frame that can have a slider', async () => {
    expect(plus()).not.toBeNull()
    expect(find('[data-tune-none]')).toBeNull()
    await open([frame('a')], ['a'])
    expect(find('[data-tune-none]')!.textContent).toBe('No sliders on this page yet.Give me some')
    await open([frame('a', '', { htmlDeferred: true })], ['a'])
    expect(box.querySelector('section')).toBeNull()
  })

  it('is not the page of the components, an app that runs live, nor what is drawn on the canvas', async () => {
    const pages = [{ id: 'p', name: 'Components' }]
    await open([frame('a')], ['a'], { pages })
    expect(box.querySelector('section')).toBeNull()
    await open([frame('a'), frame('b')], null, { pages })
    expect(box.querySelector('section')).toBeNull()
    for (const html of [liveFrameHtml('http://localhost:3000'), '<body data-doop-canvas-element="path"></body>']) {
      await open([frame('a', html), frame('b')], ['a'])
      expect(box.querySelector('section')).toBeNull()
      /* one frame is left that could */
      await open([frame('a', html), frame('b')], null)
      expect(box.querySelector('section')).toBeNull()
    }
  })

  it('is a page with two frames, and several frames that share a slider', async () => {
    await open([frame('a'), frame('b')], null)
    expect(some()).not.toBeNull()
    await open([frame('a')], null)
    expect(box.querySelector('section')).toBeNull()
    await open([frame('a'), frame('b')], ['a', 'b'])
    expect(box.querySelector('section')).toBeNull()
    await open([frame('a', lake('Water')), frame('b', lake('Water'))], ['a', 'b'])
    expect(plus()).not.toBeNull()
  })

  it('is off in a locked frame and past twelve, and says why', async () => {
    const isOff = async (el: HTMLElement | null, why: string) => {
      expect(el!.getAttribute('aria-disabled')).toBe('true')
      expect(document.getElementById(el!.getAttribute('aria-describedby')!)!.textContent).toBe(why)
      await click(el)
      expect(field()).toBeNull()
    }
    await open([frame('a', '<p>x</p>', { locked: true })], ['a'])
    await isOff(plus(), 'This frame is locked')
    await isOff(some(), 'This frame is locked')
    const many = Array.from({ length: 13 }, (_, at) => frame(`f${at}`))
    await open(many, null)
    await isOff(plus(), 'One request takes 12 frames at most')
    await isOff(some(), 'One request takes 12 frames at most')
    await open(many.slice(1), null)
    expect(plus()!.getAttribute('aria-disabled')).toBeNull()
    await open([frame('a', '<p>x</p>', { locked: true }), frame('b')], null)
    await isOff(plus(), 'These frames are locked')
    expect(mocks.sendChat).not.toHaveBeenCalled()
  })

  it('stays open while an agent draws the frame', async () => {
    act(() => useStore.getState().setStream('lake', { name: 'Diazo' }))
    expect(plus()!.getAttribute('aria-disabled')).toBeNull()
    await askForBirds()
    expect(mocks.sendChat).toHaveBeenCalledTimes(1)
  })
})

describe('the field', () => {
  it('has the cursor, and says what to write', async () => {
    await click(plus())
    expect(document.activeElement).toBe(field())
    expect(find('[data-tune-field]')!.textContent).toContain('Say what you want to pull.')
    expect(plus()!.getAttribute('aria-expanded')).toBe('true')
    expect(useSliderAsks.getState().field).toBe('f:lake')
    type('x'.repeat(60))
    expect(find('[data-tune-field]')!.textContent).toContain('60 characters, the most it takes.')
  })

  it('closes with Esc and gives the focus back to "+", and Enter with nothing sends nothing', async () => {
    await click(plus())
    await press('Enter')
    expect(mocks.sendChat).not.toHaveBeenCalled()
    type('birds')
    /* the Enter that ends a word being composed */
    await press('Enter', { isComposing: true })
    expect(mocks.sendChat).not.toHaveBeenCalled()
    await press('Escape')
    expect(field()).toBeNull()
    expect(document.activeElement).toBe(plus())
  })

  it('stays with its words when one clicks elsewhere, and closes without any', async () => {
    await click(plus())
    act(() => field()!.blur())
    expect(field()).toBeNull()
    await click(plus())
    type('birds')
    act(() => field()!.blur())
    expect(field()!.value).toBe('birds')
    /* and when another frame was picked meanwhile, without taking the keyboard */
    const { frames } = useStore.getState().canvas!
    await open([...frames, frame('b')], ['b'])
    expect(field()).toBeNull()
    expect(useSliderAsks.getState().field).toBeNull()
    await open(frames, ['lake'])
    expect(field()!.value).toBe('birds')
    expect(document.activeElement).not.toBe(field())
  })

  it('keeps the words and says why when it could not be sent', async () => {
    mocks.sendChat.mockRejectedValueOnce(new Error('Could not reach the server'))
    await askForBirds()
    expect(field()!.value).toBe('birds')
    expect(field()!.getAttribute('aria-invalid')).toBe('true')
    expect(find('[data-tune-field]')!.textContent).toContain('Could not reach the server')
    await press('Enter')
    expect(field()).toBeNull()
    const ids = mocks.sendChat.mock.calls.map(([, { id }]) => id as string)
    expect(ids[0]).toBe(ids[1])
  })
})

describe('the row', () => {
  const question = (options?: string[]): RunEventBody => ({
    type: 'question',
    payload: { text: 'Morning or evening?', ...(options ? { options } : {}) },
  })
  const heard = () => find('[data-tune-ask-said]')!.textContent

  it('has the words and who makes it, and the focus of the field', async () => {
    await askForBirds()
    run('running', [moved('running')])
    expect(row()!.textContent).toBe('birdsDiazo makes it')
    expect(document.activeElement).toBe(row())
    expect(find('[data-tune-dashes]')).not.toBeNull()
    expect(row()!.querySelector('[role="slider"]')).toBeNull()
    expect(heard()).toBe('birds. Diazo makes it')
    act(() =>
      useStore.setState((s) => ({
        runs: [aRun('running', { id: 'run_0', chatMessageId: 'q0', createdAt: 0 }), ...s.runs],
      })),
    )
    expect(row()!.textContent).toBe('birdsDiazo makes it next')
    expect(find('[data-tune-wait="next"]')).not.toBeNull()
    /* only its turn: nobody hears it again */
    expect(heard()).toBe('birds. Diazo makes it')
  })

  it('leaves its place and its focus to the slider, and takes no other row away', async () => {
    await askForBirds()
    await click(plus())
    type('clouds')
    await press('Enter')
    const [birds] = useSliderAsks.getState().asks
    act(() => find(`[data-tune-ask="${birds!.id}"]`)!.focus())
    const made: RunEventBody = { type: 'sliders', payload: { frameId: 'lake', added: ['--flock'], skipped: [] } }
    run('running', [moved('running'), made])
    act(() => useStore.getState().upsertFrame(frame('lake', lake('Water', 'Flock'), { updatedAt: 9 })))
    await settle()
    expect(box.querySelectorAll('[data-tune-row]')).toHaveLength(2)
    expect([...box.querySelectorAll('[data-tune-ask]')].map((el) => el.getAttribute('aria-label'))).toEqual(['clouds'])
    expect(document.activeElement).toBe(find('[data-tune-row="--flock"] [role="slider"]'))
    expect(heard()).toBe('The slider for birds is there.')
  })

  it('asks what the agent asks: one press answers, and its row waits again', async () => {
    mocks.answerRun.mockImplementation(() => Promise.resolve({ run: aRun('queued', { chatMessageId: id }) }))
    await askForBirds()
    const { id } = useSliderAsks.getState().asks[0]!
    run('needs_input', [moved('running'), question(['Morning', 'Evening']), moved('needs_input')])
    expect(row()!.textContent).toBe('No slider for birdsMorning or evening?MorningEvening')
    expect(heard()).toContain('Morning or evening?')
    await settle()
    /* the focus came along */
    expect(document.activeElement).toBe(row())
    await click(find('[data-run-option="Evening"]'))
    expect(mocks.answerRun.mock.calls).toEqual([['run_1', { option: 'Evening' }]])
    run('queued', [question(['Morning']), moved('queued', 'needs_input')])
    expect(row()!.textContent).toBe('birdsDiazo makes it')
    await settle()
    expect(document.activeElement).toBe(row())
  })

  it('opens the conversation in Agent for what cannot be answered with a press', async () => {
    await askForBirds()
    const { id } = useSliderAsks.getState().asks[0]!
    run('needs_input', [question(), moved('needs_input')])
    expect(find('[data-tune-thread]')!.textContent).toBe('Answer in Agent')
    await click(find('[data-tune-thread]'))
    expect(useAskField.getState()).toMatchObject({ threadId: id })
    const plan: RunEventBody = { type: 'plan', payload: { summary: 'Birds', screens: [] } as never }
    run('needs_input', [plan, moved('needs_input')])
    expect(row()!.textContent).toBe('birdsA plan waits in Agent.Open it in Agent')
  })

  it('says why no slider came, as text, until it is put away', async () => {
    await askForBirds()
    const { id } = useSliderAsks.getState().asks[0]!
    const text = 'There is <b>no</b> sky on [this page](https://x.test).'
    act(() => useStore.setState({ chat: [told('a', text, 5, { threadId: id })] }))
    /* the row of the run is here before its last event */
    run('done', [moved('running')])
    await settle()
    expect(document.activeElement).toBe(row())
    run('done', [moved('running'), moved('done', 'running')])
    await settle()
    expect(document.activeElement).toBe(row())
    expect(find('[data-tune-ask-why]')!.textContent).toBe('There is <b>no</b> sky on this page.')
    expect(find('[data-tune-ask-why] :is(a, b)')).toBeNull()
    expect(heard()).toBe('No slider for birds. There is <b>no</b> sky on this page.')
    await click(find('[aria-label^="Put it away"]'))
    expect(row()).toBeNull()
    expect(document.activeElement).toBe(plus())
  })
})

describe('"Give me some"', () => {
  it('gives its place to the wait, and comes back when nothing came', async () => {
    await open([frame('a')], ['a'])
    await click(some())
    run('running', [moved('running')])
    expect(some()).toBeNull()
    expect(find('[data-tune-none]')!.textContent).toContain('Diazo makes them')
    run('failed', [moved('failed', 'running')])
    const failed = aRun('failed', { chatMessageId: useSliderAsks.getState().asks[0]!.id, error: 'It took too long.' })
    act(() => useStore.setState({ runs: [failed] }))
    expect(find('[data-tune-ask-why]')!.textContent).toBe('It took too long.')
    expect(some()).not.toBeNull()
    await click(some())
    expect(find('[data-tune-ask-why]')).toBeNull()
    expect(mocks.sendChat).toHaveBeenCalledTimes(2)
  })

  it('says in the reader’s language that the desktop app was gone', async () => {
    await open([frame('a')], ['a'])
    await click(some())
    run('running', [moved('running')])
    run('failed', [moved('failed', 'running')])
    const chatMessageId = useSliderAsks.getState().asks[0]!.id
    act(() => useStore.setState({ runs: [aRun('failed', { chatMessageId, error: DESKTOP_AWAY_REASON })] }))
    const why = () => find('[data-tune-ask-why]')!.textContent
    expect(why()).toBe(DESKTOP_AWAY_REASON)
    act(() => setLocale('pt-BR'))
    try {
      expect(why()).toBe('O app de desktop parou de responder. Abra-o e tente de novo.')
    } finally {
      act(() => setLocale('en'))
    }
  })

  it('ends with what is new, and the question on a value that somebody had set stands above it', async () => {
    const water = (more: string) => slider('Water').replace(' data-min', ` data-set-by="ann"${more} data-min`)
    const ask = ' data-ask="2" data-ask-why="Low tide" data-ask-by="Diazo" data-ask-at="5"'
    const page = (more: string, ...names: string[]) => lake(...names).replace('</head>', `${water(more)}</head>`)
    await open([frame('a')], ['a'])
    await click(some())
    act(() => useStore.getState().upsertFrame(frame('a', page(''), { updatedAt: 8 })))
    act(() => useStore.getState().upsertFrame(frame('a', page(ask), { updatedAt: 9 })))
    run('running', [moved('running')])
    const order = () =>
      [...box.querySelectorAll('[data-tune-row], [data-tune-question], [data-tune-ask]')].map((el) =>
        el.getAttributeNames().find((name) => /^data-tune-(?:row|question|ask)$/.test(name)),
      )
    expect(order()).toEqual(['data-tune-row', 'data-tune-question', 'data-tune-ask'])
    /* each is heard in its own region */
    expect(find('[data-question-said]')!.textContent).toBe('Diazo asks you about Water. Low tide')
    const made: RunEventBody = { type: 'sliders', payload: { frameId: 'a', added: ['--flock'], skipped: [] } }
    run('done', [made, moved('done', 'running')])
    act(() => useStore.getState().upsertFrame(frame('a', page(ask, 'Flock'), { updatedAt: 10 })))
    await settle()
    expect(order()).toEqual(['data-tune-row', 'data-tune-row', 'data-tune-question'])
    expect(find('[data-tune-ask-said]')!.textContent).toBe('The sliders are there.')
  })

  it('goes on under the first ones until the work ends', async () => {
    await open([frame('a')], ['a'])
    await click(some())
    const made: RunEventBody = { type: 'sliders', payload: { frameId: 'a', added: ['--flock'], skipped: [] } }
    run('running', [moved('running'), made])
    act(() => useStore.getState().upsertFrame(frame('a', lake('Flock'), { updatedAt: 9 })))
    await settle()
    expect(find('[data-tune-row="--flock"]')).not.toBeNull()
    expect(find('[data-tune-requests]')!.textContent).toBe('Diazo makes them')
    run('needs_review', [made, moved('needs_review', 'running')])
    expect(row()).toBeNull()
  })
})
