import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { FetchLike } from '../src/client.ts'
import { parseInvocation } from '../src/args.ts'
import { main } from '../src/main.ts'
import { Session, type Clock } from '../src/session.ts'
import { wait as firstWait } from './firstWait.ts'
import { fakeIo, fakeServer, KEY, sandbox } from './helpers.ts'

let box: ReturnType<typeof sandbox>
afterEach(() => box?.cleanup())

const T0 = Date.parse('2026-12-20T10:00:00.000Z')

/** A clock that only moves when the command sleeps, and runs `onSleep` each time. */
function fakeClock(onSleep: (sleeps: number) => void = () => {}) {
  let now = T0
  let sleeps = 0
  const clock: Clock = {
    now: () => now,
    sleep: async (ms) => {
      now += ms
      sleeps += 1
      onSleep(sleeps)
    },
  }
  return { clock, sleeps: () => sleeps }
}

const review = (id: string, sentAt: number) => ({
  review: {
    id,
    canvasId: 'can1',
    pageId: 'p1',
    status: 'sent',
    author: 'Bryan',
    sentAt: new Date(sentAt).toISOString(),
  },
  marks: [
    { n: 1, intent: 'fix', frame: 'fr1', frameName: 'Home', note: 'Bigger', commentId: 'm1', status: 'open' },
    { n: 2, intent: 'keep', frame: 'fr1', frameName: 'Home', note: '', commentId: 'm2', status: 'open' },
  ],
  frames: [{ id: 'fr1', name: 'Home', status: 'Changes requested', statusCategory: 'draft' }],
})

/** A canvas whose review and comments the test changes between two looks. */
function canvas() {
  const state: { review: ReturnType<typeof review> | null; comments: unknown[] } = { review: null, comments: [] }
  const server = fakeServer({
    get_review: (args) => {
      if (args.include_images !== false) throw new Error('wait must not ask for pictures')
      return state.review ?? { review: null, note: 'No sent review with open marks', reviews: [] }
    },
    get_comments: () => state.comments,
  })
  return { state, server }
}

function setup(project: Record<string, unknown> = { canvas: 'can1' }) {
  box = sandbox()
  box.writeUserConfig({ url: 'https://diazo.test', agentKey: KEY })
  writeFileSync(path.join(box.cwd, '.diazo.json'), JSON.stringify(project))
}

async function run(argv: string[], fetch: FetchLike, clock: Clock) {
  const io = fakeIo()
  const code = await main(argv, { environment: box.environment(), io: io.io, fetch, clock })
  return { code, ...io }
}

/** The same with the `wait` that was published first. */
async function runFirst(argv: string[], fetch: FetchLike, clock: Clock) {
  const io = fakeIo()
  const session = new Session(parseInvocation(argv), { environment: box.environment(), io: io.io, fetch, clock })
  return { code: await firstWait(session), ...io }
}

const linked = () => JSON.parse(readFileSync(path.join(box.cwd, '.diazo.json'), 'utf8')) as Record<string, unknown>

describe('diazo wait', () => {
  /* what the server answers since get_review reads the open comments: the same for every
     version of this command that is installed, and it asks for nothing by itself */
  it.each([
    ['this version', run],
    ['the first one published', runFirst],
  ])('keeps waiting on open comments nobody asked an agent for: %s', async (_, start) => {
    setup({ canvas: 'can1', seenAt: T0 })
    const { comments, state } = { comments: [] as unknown[], state: { reviews: [] as unknown[] } }
    const open = { id: 'c1', from: 'Ana', text: 'Bigger', at: T0 + 1, frameId: 'fr1' }
    comments.push(open, { ...open, id: 'c2', claimedBy: 'Claude Code', claimedAt: T0 + 2 })
    const entry = { n: 1, frame: 'fr1', frameName: 'Home', note: 'Bigger', author: 'Ana', answers: [], commentId: 'c1' }
    const server = fakeServer({
      get_review: (args) =>
        args.review_id
          ? { ...review(String(args.review_id), T0 + 9_000), reviews: state.reviews }
          : {
              review: null,
              marks: [entry],
              frames: [],
              reviews: state.reviews,
              withAnotherAgent: [],
              notInThisAnswer: [],
            },
      get_comments: () => comments,
    })
    const { clock, sleeps } = fakeClock((n) => {
      if (n === 4)
        state.reviews = [{ id: 'rev9', status: 'sent', author: 'Bryan', sentAt: new Date(T0 + 9_000).toISOString() }]
    })
    const { code, out } = await start(['wait'], server.fetch, clock)
    expect(code).toBe(0)
    expect(sleeps()).toBe(4)
    expect(out).toEqual(['review rev9 from Bryan: 2 marks (1 fix, 1 keep) on “Home”'])
  })

  /** What get_review answers once a person has asked this agent for two comments. */
  const asked = (id: string, agent: string, at: number, waiting = 2) => ({
    ...{ id, status: 'sent', author: 'Bryan', marks: 2, open: 2, agent, waiting },
    sentAt: new Date(at).toISOString(),
  })
  /** A canvas with these asks. A comment asked for has the id of its ask, as get_comments says it. */
  const withAsks = (asks: () => ReturnType<typeof asked>[]) =>
    fakeServer({
      get_review: (args) => {
        const one = asks().find((a) => a.id === args.review_id)
        if (!one) return { review: null, marks: [], frames: [], reviews: asks() }
        const read = review(one.id, Date.parse(one.sentAt))
        return { ...read, review: { ...read.review, agent: one.agent }, reviews: asks() }
      },
      get_comments: () =>
        asks().map((a) => ({ id: `c-${a.id}`, from: 'Ana', text: 'Bigger', at: 1, forAgent: true, review_id: a.id })),
    })

  it.each([
    ['this version', run, ' for Claude Code'],
    ['the first one published', runFirst, ''],
  ])('wakes at once for the ask of any outside agent: %s', async (_, start, whose) => {
    setup({ canvas: 'can1', seenAt: T0 })
    const asks: ReturnType<typeof asked>[] = []
    const { clock, sleeps } = fakeClock((n) => {
      if (n === 2) asks.push(asked('ask_1', 'Claude Code', T0 + 9_000))
    })
    const { code, out } = await start(['wait'], withAsks(() => asks).fetch, clock)
    expect([code, sleeps()]).toEqual([0, 2])
    expect(out).toEqual([`review ask_1 from Bryan${whose}: 2 marks (1 fix, 1 keep) on “Home”`])
    expect(linked().seenAt).toBe(T0 + 9_000)
  })

  it.each([
    ['this version', run],
    ['the first one published', runFirst],
  ])('wakes for the answer to a question, and not while it waits: %s', async (_, start) => {
    setup({ canvas: 'can1', seenAt: T0 + 9_000 })
    /* the question of a comment waits: its ask has nothing for anybody, and the time it had */
    const asks = [asked('ask_1', 'Claude Code', T0 + 9_000, 0)]
    const { clock, sleeps } = fakeClock((n) => {
      if (n === 3) asks[0] = asked('ask_1', 'Claude Code', T0 + 20_000, 1)
    })
    const { code, out } = await start(['wait'], withAsks(() => asks).fetch, clock)
    expect([code, sleeps()]).toEqual([0, 3])
    expect(out).toHaveLength(1)
    expect(out[0]).toContain('review ask_1 from Bryan')
    expect(linked().seenAt).toBe(T0 + 20_000)
  })

  it('--agent wakes for that name alone, in any capitals, and never sends it', async () => {
    setup({ canvas: 'can1', seenAt: T0 })
    const asks = [asked('ask_1', 'Codex', T0 + 5_000), asked('ask_2', 'My Own Agent', T0 + 1, 0)]
    const server = withAsks(() => asks)
    const { clock, sleeps } = fakeClock((n) => {
      if (n === 3) asks.unshift(asked('ask_3', 'My Own Agent', T0 + 9_000))
    })
    const { code, out } = await run(['wait', '--agent', ' my own AGENT '], server.fetch, clock)
    expect([code, sleeps()]).toEqual([0, 3])
    expect(out).toEqual(['review ask_3 from Bryan for My Own Agent: 2 marks (1 fix, 1 keep) on “Home”'])
    expect(JSON.stringify(server.calls).toLowerCase()).not.toContain('my own agent')
    /* its mark is its own: a wait for anybody still has the ask of Codex to report */
    expect(linked()).toMatchObject({ seenAt: T0, seenAtFor: { 'my own agent': T0 + 9_000 } })
  })

  it('--agent reports what waits already, the oldest first, one at a time', async () => {
    setup()
    const server = withAsks(() => [asked('ask_2', 'Codex', T0 + 2), asked('ask_1', 'Codex', T0 + 1)])
    const { clock, sleeps } = fakeClock()
    const wait = async () => (await run(['wait', '--agent', 'codex', '--timeout', '3'], server.fetch, clock)).out
    expect((await wait())[0]).toMatch(/^review ask_1 /)
    expect((await wait())[0]).toMatch(/^review ask_2 /)
    expect(sleeps()).toBe(0)
    expect(await wait()).toEqual([])
  })

  it('--agent needs a name', async () => {
    setup()
    const { code, err } = await run(['wait', '--agent', ' '], canvas().server.fetch, fakeClock().clock)
    expect(code).toBe(2)
    expect(err.join('\n')).toContain('--agent takes the name of an agent')
  })

  it('blocks until a review is sent, prints its id and a summary, and remembers it', async () => {
    setup()
    const { state, server } = canvas()
    const { clock, sleeps } = fakeClock((n) => {
      if (n === 2) state.review = review('rev1', T0 + 5_000)
    })
    const { code, out, err } = await run(['wait'], server.fetch, clock)
    expect(err).toEqual([])
    expect(code).toBe(0)
    expect(sleeps()).toBe(2)
    expect(out).toEqual(['review rev1 from Bryan: 2 marks (1 fix, 1 keep) on “Home”'])
    expect(linked().seenAt).toBe(T0 + 5_000)
    expect(server.calls.every((c) => c.args.canvas_id === 'can1')).toBe(true)
  })

  it('prints the review as JSON with --json', async () => {
    setup()
    const { state, server } = canvas()
    const { clock } = fakeClock(() => (state.review = review('rev2', T0 + 1)))
    const { code, out } = await run(['wait', '--json'], server.fetch, clock)
    expect(code).toBe(0)
    const payload = JSON.parse(out.join('\n')) as { type: string; summary: string; review: ReturnType<typeof review> }
    expect(payload.type).toBe('review')
    expect(payload.review.review.id).toBe('rev2')
    expect(payload.review.frames[0]?.status).toBe('Changes requested')
    expect(payload.summary).toContain('review rev2')
  })

  it('does not wake again for a review it already reported', async () => {
    setup({ canvas: 'can1', seenAt: T0 + 5_000 })
    const { state, server } = canvas()
    state.review = review('rev1', T0 + 5_000)
    const { clock } = fakeClock((n) => {
      if (n === 3) state.review = review('rev3', T0 + 9_000)
    })
    const { code, out } = await run(['wait'], server.fetch, clock)
    expect(code).toBe(0)
    expect(out[0]).toMatch(/^review rev3 /)
    expect(linked().seenAt).toBe(T0 + 9_000)
  })

  it('wakes on a comment for an agent, not on one between people or its own', async () => {
    setup()
    const { state, server } = canvas()
    const { clock } = fakeClock(() => {
      state.comments = [
        { id: 'c1', from: 'Ana', text: 'looks good', at: T0 + 1 },
        { id: 'c2', from: 'Diazo CLI', text: 'done', at: T0 + 2, forAgent: true },
        { id: 'c3', from: 'Bryan', frameId: 'fr1', text: '@diazo make the  header sticky', at: T0 + 3, forAgent: true },
      ]
    })
    const { code, out } = await run(['wait'], server.fetch, clock)
    expect(code).toBe(0)
    expect(out).toEqual(['comment c3 from Bryan on frame fr1: @diazo make the header sticky'])
  })

  it('does not wake for a request that came back as stopped, however old the last wait is', async () => {
    setup({ canvas: 'can1', seenAt: T0 })
    const { state, server } = canvas()
    const asked = { from: 'Bryan', text: '@diazo bigger', forAgent: true }
    state.comments = [{ ...asked, id: 'c1', at: T0 + 1, failedAt: T0 + 9 }]
    const { clock } = fakeClock((n) => {
      /* one that Diazo took and could not finish still counts */
      if (n === 2) state.comments.push({ ...asked, id: 'c2', at: T0 + 2, claimedBy: 'Diazo', failedAt: T0 + 9 })
    })
    const { code, out } = await run(['wait'], server.fetch, clock)
    expect(code).toBe(0)
    expect(out).toEqual(['comment c2 from Bryan: @diazo bigger'])
  })

  it('gives up after --timeout with a clear message and exit code 3', async () => {
    setup()
    const { server } = canvas()
    const { clock } = fakeClock()
    const { code, out, err } = await run(['wait', '--timeout', '10', '--interval', '2'], server.fetch, clock)
    expect(code).toBe(3)
    expect(out).toEqual([])
    expect(err.join('\n')).toContain('no review or comment for an agent on canvas can1 within 10s')
  })

  it('waits out a server restart', async () => {
    setup()
    const { state, server } = canvas()
    let down = 0
    const flaky: FetchLike = async (url, init) => {
      if (down > 0) {
        down -= 1
        throw new Error('ECONNREFUSED')
      }
      return server.fetch(url, init)
    }
    const { clock } = fakeClock((n) => {
      if (n === 1) down = 2
      if (n === 3) state.review = review('rev4', T0 + 1)
    })
    const { code, out } = await run(['wait'], flaky, clock)
    expect(code).toBe(0)
    expect(out[0]).toMatch(/^review rev4 /)
  })

  it('stops on an error that will not fix itself', async () => {
    setup()
    const refused: FetchLike = async () => new Response('{}', { status: 401 })
    const { code, err } = await run(['wait'], refused, fakeClock().clock)
    expect(code).toBe(1)
    expect(err.join('\n')).toContain('refused the agent key')
  })

  it('rejects a timeout that is not a number of seconds', async () => {
    setup()
    const { code, err } = await run(['wait', '--timeout', 'soon'], canvas().server.fetch, fakeClock().clock)
    expect(code).toBe(2)
    expect(err.join('\n')).toContain('--timeout takes a number of seconds')
  })
})
