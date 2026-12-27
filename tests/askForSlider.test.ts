// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Run, RunEvent, RunEventBody, RunState } from '../shared/runs'
import type { Canvas } from '../shared/types'
import type { AskFacts, AskPlace, SliderAsk } from '../src/lib/askForSlider'
import { aCanvas, aFrame, aRun, asked, eventsOf, moved, told } from './askRows'

/* A request for a slider: which row it has at each moment, what is sent from each place, how many
   times, and what the browser keeps. The rows themselves are in tuneAsks.test.tsx, and a real
   server with a real page in askSliderBrowser.test.ts. */

const mocks = vi.hoisted(() => ({ sendChat: vi.fn(), getRun: vi.fn() }))
vi.mock('../src/lib/api', () => ({
  api: { ...mocks },
  ApiError: class ApiError extends Error {
    readonly body: unknown
    constructor(
      readonly status: number,
      text: string,
    ) {
      super(text)
      this.body = JSON.parse(text)
    }
  },
  errorMessage: (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback),
}))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
vi.mock('../src/lib/auth', () => ({ authClient: { useSession: () => ({ data: { user: { id: 'ann' } } }) } }))
vi.mock('../src/lib/runSync', () => ({ syncRun: vi.fn(() => Promise.resolve()) }))

const { ApiError } = await import('../src/lib/api')
const { askState } = await import('../src/lib/askForSlider')
const { whyInWords } = await import('../src/lib/sliderAskWords')
const { t } = await import('../src/lib/i18n')
const { useStore } = await import('../src/lib/store')
const { useAskField } = await import('../src/lib/askField')
const { syncRun } = await import('../src/lib/runSync')
const { flushWords, purgeWords, setWordsOwner } = await import('../src/lib/parkedWords')
const lib = await import('../src/lib/sliderAsks')
const { useSliderAsks, openSliderField, writeSliderAsk, sendSliderAsk, askForSome, sliderAsksMet } = lib

const ONE: AskPlace = { kind: 'frames', frameIds: ['lake'] }
const THREE: AskPlace = { kind: 'frames', frameIds: ['lake', 'hill', 'pier'] }
const PAGE: AskPlace = { kind: 'page', pageId: 'p', frameIds: ['lake', 'hill', 'pier'] }

describe('the row of a request', () => {
  const ask = (more: Partial<SliderAsk> = {}): SliderAsk => ({
    ...{ id: 'q1', place: ONE, words: 'birds', step: 'sent', at: 1 },
    ...more,
  })
  const put = (frameId: string, added: string[], skipped: string[] = [], isFull?: true): RunEventBody => ({
    type: 'sliders',
    payload: { frameId, added, skipped, ...(isFull ? { isFull } : {}) },
  })
  /** What its row is, for a run in this state with these events. */
  function rowOf(
    run: RunState | Run | null,
    bodies: RunEventBody[] = [],
    { request = ask(), rows = { lake: [] }, ...more }: Partial<AskFacts> & RowMore = {},
  ) {
    const mine = typeof run === 'string' ? aRun(run) : run
    const slidersOf = (id: string) => (id in rows ? rows[id] : undefined)
    const runEvents = { run_1: eventsOf(bodies) }
    return askState(request, { runs: mine ? [mine] : [], runEvents, chat: [], slidersOf, ...more })
  }
  type RowMore = { request?: SliderAsk; rows?: Record<string, readonly string[] | null> }
  const over = (row: ReturnType<typeof askState>) => (row.is === 'over' ? whyInWords(t, row.why, row.agent) : row.is)

  it('is the field until it is sent', () => {
    for (const step of ['written', 'sending', 'refused'] as const)
      expect(rowOf(null, [], { request: ask({ step }) })).toEqual({ is: step })
  })

  it('waits for its turn while another run works or was there first, and only then', () => {
    const other = (state: RunState, createdAt: number, extra: Partial<Run> = {}) =>
      aRun(state, { id: 'run_0', chatMessageId: 'q0', createdAt, ...extra })
    const mine = (state: RunState) => aRun(state, { createdAt: 5 })
    const next = (own: RunState, ...others: Run[]) => rowOf(null, [], { runs: [mine(own), ...others] }).is
    expect(next('queued')).toBe('making')
    expect(next('queued', other('running', 1))).toBe('next')
    expect(next('queued', other('queued', 1))).toBe('next')
    expect(next('queued', other('queued', 9))).toBe('making')
    expect(next('queued', other('done', 1), other('needs_input', 1))).toBe('making')
    /* two that were read together: the older one is drawn first */
    expect(next('running', other('running', 1))).toBe('next')
    expect(next('running', other('running', 9))).toBe('making')
    expect(next('running', other('running', 1, { kind: 'external' }))).toBe('making')
    /* the room tells the line before its run */
    expect(rowOf(null).is).toBe('making')
  })

  it('asks what the agent asks, until it is answered from anywhere', () => {
    const question: RunEventBody = { type: 'question', payload: { text: 'Morning or evening?', options: ['Morning'] } }
    const asking = rowOf('needs_input', [moved('running'), question, moved('needs_input')])
    expect(asking).toMatchObject({ is: 'asks', runId: 'run_1', question: { text: 'Morning or evening?' } })
    /* its question is still on its way */
    expect(rowOf('needs_input').is).toBe('reading')
    expect(rowOf('queued', [question, moved('needs_input'), moved('queued')]).is).toBe('making')
  })

  it('stays as it was while the end of a run is here and its events are not', () => {
    const running = [moved('running')]
    for (const state of ['done', 'failed', 'stopped', 'needs_input', 'needs_review'] as const) {
      expect(rowOf(state, running).is).toBe('making')
      expect(rowOf(state).is).toBe('reading')
    }
  })

  it('goes with the slider that its run made, whatever its name, and with no other', () => {
    const made = [moved('running'), put('lake', ['--flock'])]
    expect(rowOf('running', made, { rows: { lake: ['--flock'] } }).is).toBe('here')
    expect(rowOf('done', [...made, moved('done')], { rows: { lake: ['--flock'] } }).is).toBe('here')
    /* the frame of now is not read yet */
    expect(rowOf('running', made, { rows: { lake: null } }).is).toBe('making')
    /* one that was there, one that somebody else puts, one in another frame */
    expect(rowOf('running', [moved('running')], { rows: { lake: ['--birds'] } }).is).toBe('making')
    expect(rowOf('running', [moved('running'), put('hill', ['--birds'])], { rows: { lake: ['--birds'] } }).is).toBe(
      'making',
    )
    /* two for one word: the first is enough */
    expect(rowOf('running', [put('lake', ['--flock', '--size'])], { rows: { lake: ['--flock', '--size'] } }).is).toBe(
      'here',
    )
  })

  it('goes on after "Give me some" until the work ends', () => {
    const request = ask({ words: null })
    const made = [moved('running'), put('lake', ['--flock'])]
    const rows = { lake: ['--flock'] }
    expect(rowOf('running', made, { request, rows }).is).toBe('making')
    expect(rowOf('needs_review', [...made, moved('needs_review')], { request, rows }).is).toBe('here')
  })

  it('asks for the same one in each frame, and says it when only some have it', () => {
    const request = ask({ place: THREE })
    const all = [moved('running'), put('lake', ['--flock']), put('hill', ['--flock']), put('pier', ['--flock'])]
    const has = ['--flock']
    const two = { lake: has, hill: has, pier: [] }
    expect(rowOf('running', all, { request, rows: { lake: has, hill: has, pier: has } }).is).toBe('here')
    expect(rowOf('running', all.slice(0, 3), { request, rows: two }).is).toBe('making')
    expect(over(rowOf('done', [...all.slice(0, 3), moved('done')], { request, rows: two }))).toBe(
      'Only 2 of the 3 frames have it.',
    )
    /* one was deleted meanwhile, then all */
    expect(rowOf('running', all.slice(0, 3), { request, rows: { lake: has, hill: has } }).is).toBe('here')
    expect(rowOf('running', all, { request, rows: {} }).is).toBe('gone')
  })

  it('says why no slider came, and never waits for ever', () => {
    const done = [moved('running'), moved('done')]
    const chat = [told('a2', 'I looked at it.\n\n**The page** has no [birds](https://x.test) to show.', 3)]
    expect(over(rowOf('done', done, { chat }))).toBe('The page has no birds to show.')
    expect(over(rowOf('done', done))).toBe('Diazo ended without a word.')
    /* the words of another conversation are not its own */
    expect(over(rowOf('done', done, { chat: [told('a2', 'Other.', 3, { threadId: 'q9' })] }))).toBe(
      'Diazo ended without a word.',
    )
    const failed = aRun('failed', { error: 'The model did not answer in time.' })
    expect(over(rowOf(failed, [moved('failed', 'running')]))).toBe('The model did not answer in time.')
    expect(over(rowOf('stopped', [moved('stopped', 'running', 'Rui')]))).toBe('Rui stopped it.')
    expect(over(rowOf('stopped', [moved('stopped', 'running')]))).toBe('It was stopped.')
    expect(over(rowOf('done', [put('lake', [], ['Birds']), moved('done')], { chat }))).toContain('nobody can pull')
    expect(over(rowOf('done', [put('lake', [], ['Birds'], true), moved('done')], { chat }))).toContain('already')
    /* a slider that was made, and that somebody took away since */
    expect(rowOf('done', [put('lake', ['--flock']), moved('done')], { chat }).is).toBe('over')
    /* after a reload, before its events are here */
    expect(rowOf('done').is).toBe('reading')
  })
})

describe('what is sent', () => {
  const frames = ['lake', 'hill', 'pier'].map((id) => aFrame(id))
  const sent = () => mocks.sendChat.mock.calls.map(([, body]) => body as Record<string, unknown>)
  const asks = () => useSliderAsks.getState().asks
  const field = () => asks().find(lib.inField)
  let stop = () => {}
  const watch = (id = 'c') => (stop = lib.watchSliderAsks(id))
  const show = (canvas: Canvas) => useStore.setState({ canvas })
  const words = (text: string, place: AskPlace = ONE) => {
    openSliderField(place)
    writeSliderAsk(field()!.id, text)
    return field()!.id
  }
  const inRoom = (state: RunState, chatMessageId: string, bodies: RunEventBody[] = []) => {
    const runEvents: Record<string, RunEvent[]> = { run_1: eventsOf(bodies) }
    useStore.setState({ runs: [aRun(state, { chatMessageId })], runEvents })
  }
  /** The page goes, and comes back. */
  function reload() {
    stop()
    useStore.setState({ runs: [], runEvents: {}, chat: [] })
    watch()
  }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    localStorage.clear()
    setWordsOwner('ann')
    mocks.sendChat.mockImplementation((_: string, { id, text }: { id: string; text: string }) =>
      Promise.resolve(asked(id, text, 1)),
    )
    show(aCanvas('edit', { frames }))
    useStore.setState({ runs: [], runEvents: {}, chat: [], streams: {}, notice: null, limitWall: false, flyTo: null })
    watch()
  })
  afterEach(() => {
    stop()
    flushWords()
    setWordsOwner(null)
    vi.restoreAllMocks()
  })

  it('names what one wants and where, from each place', async () => {
    for (const [place, text] of [
      [ONE, 'birds'],
      [THREE, ' the clouds. '],
      [PAGE, 'corners'],
    ] as const)
      await sendSliderAsk(words(text, place))
    for (const place of [ONE, THREE, PAGE]) askForSome(place)
    await vi.waitFor(() => expect(sent()).toHaveLength(6))
    expect(sent().map(({ text, context }) => [text, context])).toEqual([
      ['A slider for birds.', { frames: ['lake'] }],
      ['A slider for the clouds, the same on each of them.', { frames: ['lake', 'hill', 'pier'] }],
      ['A slider for corners, the same on each of them.', { pages: ['p'] }],
      ['Give me some sliders.', { frames: ['lake'] }],
      ['Give me some sliders, the same on each of them.', { frames: ['lake', 'hill', 'pier'] }],
      ['Give me some sliders, the same on each of them.', { pages: ['p'] }],
    ])
    /* each starts a conversation of its own */
    expect(sent().every((body) => !('threadId' in body))).toBe(true)
    expect(new Set(sent().map(({ id }) => id)).size).toBe(6)
  })

  it('moves neither the conversation that is open nor the camera', async () => {
    const before = useAskField.getState()
    await sendSliderAsk(words('birds'))
    const after = useAskField.getState()
    expect(after).toEqual(before)
    expect(useStore.getState().flyTo).toBeNull()
  })

  it('goes once, for Enter twice, a press twice and an answer that got lost', async () => {
    const id = words('birds')
    await Promise.all([sendSliderAsk(id), sendSliderAsk(id)])
    await sendSliderAsk(id)
    expect(sent()).toHaveLength(1)
    askForSome(THREE)
    askForSome(THREE)
    await vi.waitFor(() => expect(asks().every(({ step }) => step === 'sent')).toBe(true))
    expect(sent()).toHaveLength(2)

    mocks.sendChat.mockRejectedValueOnce(new Error('Could not reach the server'))
    const lost = words('clouds')
    await sendSliderAsk(lost)
    expect(field()).toMatchObject({ id: lost, words: 'clouds', step: 'refused', error: 'Could not reach the server' })
    await sendSliderAsk(lost)
    expect(sent().map(({ id }) => id)).toEqual([id, expect.any(String), lost, lost])
    expect(field()).toBeUndefined()
  })

  it('is another request once its words are others', async () => {
    mocks.sendChat.mockRejectedValueOnce(new Error('No'))
    const id = words('birds')
    await sendSliderAsk(id)
    writeSliderAsk(id, 'bigger birds')
    expect(field()).toMatchObject({ words: 'bigger birds', step: 'written' })
    expect(field()!.id).not.toBe(id)
    expect(field()!.error).toBeUndefined()
  })

  it('is nothing for no words, and sixty letters at most', async () => {
    const id = words('   ')
    await sendSliderAsk(id)
    expect(sent()).toHaveLength(0)
    writeSliderAsk(id, 'x'.repeat(80))
    expect(field()!.words).toHaveLength(60)
  })

  it('keeps the words when no task is left, and shows the wall', async () => {
    mocks.sendChat.mockRejectedValueOnce(new ApiError(403, '{"error":"resident_limit"}'))
    await sendSliderAsk(words('birds'))
    expect(useStore.getState().limitWall).toBe(true)
    expect(field()).toMatchObject({ words: 'birds', step: 'written' })
  })

  it('says that a frame is gone, and does not send', async () => {
    const id = words('birds')
    show(aCanvas('edit', { frames: [] }))
    await sendSliderAsk(id)
    expect(sent()).toHaveLength(0)
    expect(field()!.error).toBeTruthy()
  })

  it('is found again after a reload, in the field or in its row', async () => {
    const id = words('birds')
    await sendSliderAsk(id)
    words('clouds', THREE)
    reload()
    expect(asks().map(({ words, step }) => [words, step])).toEqual([
      ['birds', 'sent'],
      ['clouds', 'written'],
    ])
    sliderAsksMet('c', [aRun('running', { chatMessageId: id })])
    expect(asks()).toHaveLength(2)
    /* the server gives its run no more: it goes in silence */
    sliderAsksMet('c', [])
    expect(asks().map(({ words }) => words)).toEqual(['clouds'])
    expect(useSliderAsks.getState().said).toBe('')
    reload()
    expect(asks()).toHaveLength(1)
  })

  it('knows after a reload whether one that was on its way arrived', () => {
    mocks.sendChat.mockReturnValue(new Promise(() => {}))
    const [here, lost] = [words('birds'), words('clouds', THREE)]
    void sendSliderAsk(here)
    void sendSliderAsk(lost)
    /* another page has no flight of its own */
    const kept = asks().map((ask) => ({ ...ask, id: `${ask.id}x` }))
    stop()
    localStorage.clear()
    for (const ask of kept)
      localStorage.setItem(`doop:slider-ask:ann:c:${ask.id}`, JSON.stringify({ text: 'x', at: Date.now(), ask }))
    watch()
    expect(asks()).toHaveLength(2)
    useStore.setState({ chat: [asked(`${here}x`, 'A slider for birds.', 1)] })
    sliderAsksMet('c', [])
    expect(asks().map(({ step }) => step)).toEqual(['sent', 'written'])
  })

  it('is one account’s, and one canvas’s', async () => {
    await sendSliderAsk(words('birds'))
    flushWords()
    stop()
    watch('elsewhere')
    expect(asks()).toEqual([])
    stop()
    setWordsOwner('rui')
    watch()
    expect(asks()).toEqual([])
    purgeWords()
    expect(localStorage.length).toBe(0)
  })

  it('says once what became of it, and is forgotten when its slider is there', async () => {
    const id = words('birds')
    await sendSliderAsk(id)
    const said = () => useSliderAsks.getState().said
    inRoom('running', id, [moved('running')])
    expect(said()).toBe('birds. Diazo makes it')
    const made: RunEventBody = { type: 'sliders', payload: { frameId: 'lake', added: ['--birds'], skipped: [] } }
    inRoom('running', id, [moved('running'), made])
    expect(asks()).toHaveLength(1)
    const html = '<style data-doop-slider="Birds" data-min="0" data-max="9" data-step="1">:root{--birds:4}</style>'
    show(aCanvas('edit', { frames: [aFrame('lake', { html }), ...frames.slice(1)] }))
    expect(asks()).toEqual([])
    expect(said()).toBe('The slider for birds is there.')
    flushWords()
    expect(localStorage.length).toBe(0)
  })

  it('reads the story of a run that ended while the page was closed, once', async () => {
    const id = words('birds')
    await sendSliderAsk(id)
    reload()
    inRoom('failed', id)
    inRoom('failed', id)
    expect(syncRun).toHaveBeenCalledTimes(1)
  })
})
