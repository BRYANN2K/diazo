import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_WORDS } from '../shared/comments'
import type { MarkTarget } from '../shared/reviewInk'
import { RETRY_MS, commentLine } from '../src/lib/commentLine'
import { REST_MS, commentQueue, type Failure, type QueueState, type Saved } from '../src/lib/commentQueue'

/* One comment and its saves, alone in the line, on a server that answers when the test says so. */

type Call = {
  what: string
  answer: (saved?: Partial<Saved>) => Promise<void>
  refuse: (failure: Failure) => Promise<void>
}

/** Things, by one letter each. */
const things = (letters: string): MarkTarget[] =>
  [...letters].map((elementId) => ({ elementId }) as Partial<MarkTarget> as MarkTarget)
const on = (list?: readonly MarkTarget[]) => (list ? ` on ${list.map((t) => t.elementId).join('')}` : '')

const SILENT: Failure = { kind: 'silent' }
const refusal = (why: Extract<Failure, { kind: 'refused' }>['why']): Failure => ({ kind: 'refused', why })

function setUp(
  options: { drawn?: boolean; existing?: string; held?: boolean; state?: QueueState; canMake?: () => boolean } = {},
) {
  const calls: Call[] = []
  const said: string[] = []
  const ask = (what: string, text = '') =>
    new Promise<Saved>((resolve, reject) => {
      const settle = async (act: () => void) => {
        act()
        await vi.advanceTimersByTimeAsync(0)
      }
      calls.push({
        what,
        answer: (saved) => settle(() => resolve({ text, ...saved })),
        refuse: (failure) => settle(() => reject(failure as unknown as Error)),
      })
    })
  let ids = 0
  const kept: string[] = []
  const queue = commentQueue({
    id: 'id-0',
    drawn: false,
    port: {
      create: (id, words, last) =>
        ask(`create ${id} "${words.text}"${on(words.things)}${last ? ' last' : ''}`, words.text),
      change: (_id, words, done, last) => {
        const said = words?.text === undefined ? '-' : `"${words.text}"`
        const ink = words?.strokes === undefined ? '' : ` ${words.strokes} strokes`
        return ask(
          `change ${said}${on(words?.things)}${ink} ${done ? 'done' : 'open'}${last ? ' last' : ''}`,
          words?.text,
        )
      },
      remove: (_id, last) => ask(`remove${last ? ' last' : ''}`),
      restore: () => ask('restore', 'back'),
    },
    failureOf: (err) => err as Failure,
    hasWords: (text) => text.replaceAll('@Noé', '').trim() !== '',
    newId: () => `id-${++ids}`,
    ready: () => line.ready(),
    keep: () => kept.push(JSON.stringify(queue.state())),
    changed: () => {},
    events: {
      created: () => said.push('created'),
      stays: (why) => said.push(`stays ${why}`),
      removeWaits: () => said.push('waits'),
      strokesBack: (count: number, isRefused: boolean) =>
        said.push(`strokes back to ${count}${isRefused ? ', refused' : ''}`),
      lost: () => said.push('lost'),
    },
    ...options,
  })
  const line = commentLine({ members: () => [{ key: 'one', order: 1, queue }], turn: () => undefined })
  /* what the page does for a button that one presses */
  const now = (act: () => void) => {
    act()
    line.kick()
  }
  const sent = () => calls.map((c) => c.what)
  const type = async (text: string) => {
    queue.write(text)
    await vi.advanceTimersByTimeAsync(REST_MS)
  }
  return { queue, calls, said, sent, type, now, kept, last: () => calls.at(-1)! }
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('saving', () => {
  it('waits for a second without a key, and says saved only once the server answered', async () => {
    const { queue, sent, last } = setUp()
    queue.write('To')
    await vi.advanceTimersByTimeAsync(REST_MS - 1)
    queue.write('Too')
    await vi.advanceTimersByTimeAsync(REST_MS - 1)
    expect(sent()).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    expect(sent()).toEqual(['create id-0 "Too"'])
    expect(queue.view().saved).toBe(false)
    await last().answer()
    expect(queue.view().saved).toBe(true)
    queue.write('Too s')
    expect(queue.view().saved).toBe(false)
    queue.write('Too')
    expect(queue.view().saved).toBe(true)
  })

  it('sends one request at a time, and only the last words behind it', async () => {
    const { sent, type, calls } = setUp()
    await type('aaa')
    await type('aab')
    await type('aac')
    expect(sent()).toEqual(['create id-0 "aaa"'])
    await calls[0]!.answer()
    expect(sent()).toEqual(['create id-0 "aaa"', 'change "aac" open'])
    await calls[1]!.answer()
    expect(sent()).toHaveLength(2)
  })

  it('finishes the words when the window closes, with the last of them or alone', async () => {
    const typed = setUp()
    await typed.type('a')
    await typed.last().answer()
    typed.queue.write('ab')
    typed.queue.finish()
    expect(typed.last().what).toBe('change "ab" done')
    const still = setUp()
    await still.type('a')
    await still.last().answer()
    still.queue.finish()
    expect(still.last().what).toBe('change - done')
    await still.last().answer()
    still.queue.reopen('a')
    still.queue.finish()
    expect(still.sent()).toHaveLength(2)
  })

  it('keeps a drawing without a word, held until no stroke joins it', async () => {
    const { queue, sent, type, last } = setUp({ drawn: true, held: true })
    await type('Too small')
    expect(sent()).toEqual([])
    queue.release()
    expect(sent()).toEqual(['create id-0 "Too small"'])
    await last().answer()
    const bare = setUp({ drawn: true, held: true })
    bare.queue.finish()
    expect(bare.sent()).toEqual(['create id-0 ""'])
    await bare.last().answer()
    expect(bare.last().what).toBe('change - done')
  })

  it('takes another id when the first is somebody else’s, and nobody sees it', async () => {
    const { queue, sent, type, last } = setUp()
    await type('a')
    await last().refuse({ kind: 'taken' })
    expect(sent()).toEqual(['create id-0 "a"', 'create id-1 "a"'])
    expect(queue.view()).toMatchObject({ id: 'id-1', failure: null })
  })
})

describe('who was picked in the list', () => {
  it('leaves with the words, also after a stroke, and is still there when the window opens again', async () => {
    const { queue, last, sent } = setUp({ drawn: true })
    queue.write('@Noé', ['noe-2'])
    queue.finish()
    await last().answer()
    await last().answer()
    queue.reopen('@Noé')
    expect(queue.view().picked).toEqual(['noe-2'])
    queue.write('@Noé', ['noe-1'])
    queue.finish()
    expect(sent()).toHaveLength(3)
  })
})

describe('a click without words', () => {
  it('keeps nothing, and neither does a name alone', async () => {
    const { queue, sent, type } = setUp()
    await type('@Noé ')
    queue.finish()
    expect(sent()).toEqual([])
  })

  it('goes when its words are all erased, once the window closes', async () => {
    const { queue, sent, type, last } = setUp()
    await type('Too small')
    await last().answer()
    await type('')
    expect(sent()).toHaveLength(1)
    queue.finish()
    expect(last().what).toBe('remove')
  })

  it('stays with its last words when somebody answered in between', async () => {
    const { queue, said, type, last } = setUp()
    await type('Too small')
    await last().answer()
    await type('')
    queue.finish()
    await last().refuse(refusal('answered'))
    expect(said).toEqual(['created', 'stays answered'])
    expect(queue.view()).toMatchObject({ text: 'Too small', gone: false, saved: true })
  })
})

describe('the bin', () => {
  it('waits for the save that is out, and nothing brings the comment back', async () => {
    const { queue, sent, type, calls } = setUp()
    await type('a')
    queue.write('ab')
    queue.remove()
    expect(sent()).toEqual(['create id-0 "a"'])
    await calls[0]!.answer()
    expect(sent()).toEqual(['create id-0 "a"', 'remove'])
    await calls[1]!.answer()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(sent()).toHaveLength(2)
  })

  it('deletes also what may have landed without an answer', async () => {
    const { queue, sent, type, now, last } = setUp()
    await type('a')
    await last().refuse(SILENT)
    now(queue.giveUp)
    expect(last().what).toBe('remove')
    await last().refuse(refusal('deleted'))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(sent()).toHaveLength(2)
  })

  it('is undone: the same comment is asked back, and its words are finished', async () => {
    const { queue, sent, type, last } = setUp()
    await type('back')
    await last().answer()
    queue.remove()
    await last().answer()
    queue.undo()
    expect(last().what).toBe('restore')
    await last().answer()
    expect(queue.view()).toMatchObject({ id: 'id-0', text: 'back', saved: true, gone: false })
    expect(sent()).toHaveLength(3)
  })

  it('undone before anything left, sends the words it had', () => {
    const { queue, sent } = setUp()
    queue.write('a')
    queue.remove()
    expect(sent()).toEqual([])
    queue.undo()
    expect(sent()).toEqual(['create id-0 "a"'])
  })

  it('undone while its deletion has no answer, asks for the comment back', async () => {
    const { queue, said, type, now, last } = setUp()
    await type('back')
    await last().answer()
    queue.remove()
    await last().refuse(SILENT)
    expect(said).toContain('waits')
    now(queue.undo)
    expect(last().what).toBe('restore')
  })

  it('says when the comment cannot come back', async () => {
    const { queue, said, type, last } = setUp()
    await type('a')
    await last().answer()
    queue.remove()
    await last().answer()
    queue.undo()
    await last().refuse(refusal('deleted'))
    expect(said).toContain('lost')
    expect(queue.view().gone).toBe(true)
  })
})

describe('when it fails', () => {
  it('says so, tries again by itself, and at once by hand', async () => {
    const { queue, sent, type, now, last } = setUp()
    await type('a')
    await last().refuse(SILENT)
    expect(queue.view().failure).toEqual(SILENT)
    await vi.advanceTimersByTimeAsync(RETRY_MS[0]!)
    expect(sent()).toHaveLength(2)
    expect(queue.view().failure).toEqual(SILENT)
    await last().refuse(SILENT)
    now(queue.retry)
    expect(sent()).toHaveLength(3)
    await last().answer()
    expect(queue.view()).toMatchObject({ failure: null, saved: true })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(sent()).toHaveLength(3)
  })

  it('does not repeat what the server refuses, and gives it up for the last saved words', async () => {
    const { queue, sent, type, last } = setUp()
    await type('a')
    await last().answer()
    await type('ab')
    await last().refuse(refusal('answered'))
    await type('abc')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(sent()).toHaveLength(2)
    expect(queue.view()).toMatchObject({ text: 'abc', failure: refusal('answered') })
    queue.giveUp()
    expect(queue.view()).toMatchObject({ text: 'a', failure: null, gone: false })
  })

  it('given up after words without an answer, puts the last saved ones back', async () => {
    const { queue, type, now, last } = setUp()
    await type('a')
    await last().answer()
    await type('ab')
    await last().refuse(SILENT)
    now(queue.giveUp)
    expect(last().what).toBe('change "a" done')
    await last().refuse(SILENT)
    expect(queue.view().failure).toBeNull()
  })

  it('sends no words that are too long, and cuts none', async () => {
    const { queue, sent, type } = setUp()
    await type('é'.repeat(MAX_WORDS + 1))
    expect(sent()).toEqual([])
    expect(queue.view().failure).toEqual(refusal('long'))
    expect(queue.view().text).toHaveLength(MAX_WORDS + 1)
    await type('é'.repeat(MAX_WORDS))
    expect(sent()).toHaveLength(1)
    const drawn = setUp({ drawn: true })
    await drawn.type('é'.repeat(MAX_WORDS + 1))
    expect(drawn.sent()).toEqual(['create id-0 ""'])
  })
})

describe('the page closes', () => {
  it('sends the last words at once, whatever is out', async () => {
    const { queue, sent, type } = setUp()
    await type('a')
    queue.write('ab')
    queue.farewell()
    expect(sent().slice(1)).toEqual(['create id-0 "ab" last', 'change "ab" done last'])
    const saved = setUp()
    await saved.type('a')
    await saved.last().answer()
    saved.queue.write('ab')
    saved.queue.farewell()
    expect(saved.last().what).toBe('change "ab" done last')
  })

  it('takes away a click whose words were erased, and sends nothing for one that never had any', async () => {
    const { queue, type, last } = setUp()
    await type('a')
    await last().answer()
    queue.write('')
    queue.farewell()
    expect(last().what).toBe('remove last')
    const empty = setUp()
    empty.queue.write('@Noé')
    empty.queue.farewell()
    expect(empty.sent()).toEqual([])
  })
})

describe('kept, and gone on with', () => {
  /* what a killed page leaves: the last thing that was kept */
  const after = (kept: string[]) => JSON.parse(kept.at(-1)!) as QueueState

  it('says that nobody knows before a request leaves, and asks again under the same id', async () => {
    const before = setUp()
    await before.type('a')
    expect(after(before.kept).has.there).toBe('maybe')
    const { queue, last } = setUp({ state: { ...after(before.kept) } })
    queue.release()
    expect(last().what).toBe('create id-0 "a"')
    /* the first request had arrived, with other words */
    await last().answer({ text: 'old' })
    expect(last().what).toBe('change "a" open')
    await last().answer()
    expect(queue.isUnsent()).toBe(false)
  })

  it('tells the server of a bin when the answer to the comment never came', async () => {
    const before = setUp()
    await before.type('a')
    before.queue.remove()
    const { queue, sent } = setUp({ state: after(before.kept) })
    queue.release()
    expect(sent()).toEqual(['remove'])
  })

  it('stays refused, and leaves only when somebody says so', async () => {
    const before = setUp({ drawn: true })
    before.queue.release()
    await before.last().refuse(refusal('frame'))
    const { queue, sent, now } = setUp({ drawn: true, state: after(before.kept) })
    queue.release()
    expect(queue.view().failure).toEqual(refusal('frame'))
    expect(sent()).toEqual([])
    now(queue.retry)
    expect(sent()).toEqual(['create id-0 ""'])
  })

  it('makes a comment again that the server never had, when its bin is undone', async () => {
    const { queue, said, type, now, last } = setUp({ canMake: () => true })
    await type('a')
    await last().refuse(SILENT)
    now(queue.remove)
    await last().refuse(SILENT)
    now(queue.undo)
    expect(last().what).toBe('restore')
    await last().refuse(refusal('deleted'))
    expect(last().what).toBe('create id-0 "a"')
    await last().refuse(refusal('deleted'))
    expect(said).toContain('lost')
  })

  it('sends nothing once it is let go of', async () => {
    const { queue, sent } = setUp()
    queue.write('a')
    queue.dispose()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(sent()).toEqual([])
  })
})

describe('its things', () => {
  it('leave at once for a comment that is there, and never with words one is typing', async () => {
    const { queue, sent, last } = setUp({ existing: 'Bigger' })
    queue.reopen('Bigger')
    queue.write('Bigger pl')
    queue.put(things('ab'), things('a'))
    expect(queue.view().saved).toBe(false)
    await vi.advanceTimersByTimeAsync(0)
    expect(sent()).toEqual(['change - on ab open'])
    queue.write('Bigger please')
    await vi.advanceTimersByTimeAsync(REST_MS)
    expect(sent()).toHaveLength(1)
    await last().answer()
    expect(sent()[1]).toBe('change "Bigger please" open')
    await last().answer()
    expect([queue.view().saved, queue.things()]).toEqual([true, undefined])
    /* the words were finished once: other things do not make them wait again */
    queue.finish()
    await vi.advanceTimersByTimeAsync(0)
    await last().answer()
    queue.put(things('b'), things('ab'))
    await vi.advanceTimersByTimeAsync(0)
    expect(sent().at(-1)).toBe('change - on b done')
    await last().answer()
    expect(queue.isUnsent()).toBe(false)
    expect(sent()).toHaveLength(4)
  })

  it('wait for the first word of a click, and nothing is left without one', async () => {
    const { queue, sent, type, last } = setUp()
    queue.put(things('ab'), things('a'))
    queue.put(things('abc'), things('ab'))
    await vi.advanceTimersByTimeAsync(REST_MS)
    expect([sent(), queue.isUnsent()]).toEqual([[], false])
    await type('Same size')
    queue.put(things('ac'), things('abc'))
    expect(sent()).toEqual(['create id-0 "Same size" on abc'])
    await last().answer()
    expect(sent()[1]).toBe('change - on ac open')
    const silent = setUp()
    silent.queue.put(things('ab'), things('a'))
    silent.queue.finish()
    await vi.advanceTimersByTimeAsync(REST_MS)
    expect(silent.sent()).toEqual([])
  })

  it('go back to the last ones saved when they are refused and given up', async () => {
    const { queue, last, now } = setUp({ existing: 'Bigger' })
    queue.put(things('ab'), things('a'))
    await vi.advanceTimersByTimeAsync(0)
    await last().refuse(refusal('answered'))
    expect(queue.view().failure).toEqual(refusal('answered'))
    expect(on(queue.things())).toBe(' on ab')
    now(() => queue.giveUp())
    expect([queue.things(), queue.view().text, queue.view().gone]).toEqual([undefined, 'Bigger', false])
  })

  it('are said again when a request that makes the comment was sent twice', async () => {
    const { queue, sent, type, last } = setUp()
    queue.put(things('ab'), things('a'))
    await type('Same')
    await last().refuse(SILENT)
    queue.put(things('b'), things('ab'))
    await vi.advanceTimersByTimeAsync(RETRY_MS[0]!)
    /* the first may have landed: the answer is then the comment as that one made it */
    expect(sent().slice(1)).toEqual(['create id-0 "Same" on b'])
    await last().answer()
    expect(sent().at(-1)).toBe('change - on b open')
  })

  it('leave with a page that closes, and are there after a reload', async () => {
    const { queue, sent } = setUp({ existing: 'Bigger' })
    queue.put(things('ab'), things('a'))
    const { state } = { state: JSON.parse(JSON.stringify(queue.state())) as QueueState }
    queue.farewell()
    expect(sent().at(-1)).toBe('change - on ab done last')
    const next = setUp({ state })
    expect(next.queue.isUnsent()).toBe(true)
    next.now(() => next.queue.retry())
    await vi.advanceTimersByTimeAsync(0)
    expect(next.sent()[0]).toBe('change - on ab done')
    /* one that says nothing of its things, from before the update */
    const { things: _things, ...want } = state.want
    expect(setUp({ state: { ...state, want } }).queue.isUnsent()).toBe(false)
  })
})

describe('the strokes of a sketch', () => {
  /** A sketch that the server has, with this many strokes. */
  async function drawn(strokes: number) {
    const all = setUp({ drawn: true, held: true })
    all.queue.draw(strokes)
    await all.last().answer({ strokes })
    return all
  }

  it('leave as they come, one request at a time, and the last says them all', async () => {
    const { queue, sent, last } = await drawn(1)
    expect(sent()).toEqual(['create id-0 ""'])
    expect([queue.view().saved, queue.isUnsent()]).toEqual([true, false])
    queue.draw(2)
    queue.draw(3)
    expect([sent().slice(1), queue.view().saved, queue.isUnsent()]).toEqual([['change - 2 strokes open'], false, true])
    await last().answer({ strokes: 2 })
    expect(sent().slice(2)).toEqual(['change - 3 strokes open'])
    await last().answer({ strokes: 3 })
    expect([sent().length, queue.view().saved]).toEqual([3, true])
  })

  it('drawn while the comment is on its way follow it, unless it had them', async () => {
    for (const [strokes, then] of [
      [1, ['change - 2 strokes open']],
      [2, []],
    ] as const) {
      const { queue, sent, last } = setUp({ drawn: true, held: true })
      queue.draw(1)
      queue.draw(2)
      await last().answer({ strokes })
      expect(sent().slice(1)).toEqual(then)
    }
  })

  it('are sent again without an answer, also after a reload', async () => {
    const { queue, sent, last } = await drawn(1)
    queue.draw(2)
    await last().refuse(SILENT)
    await vi.advanceTimersByTimeAsync(RETRY_MS[0]!)
    expect(sent().slice(1)).toEqual(['change - 2 strokes open', 'change - 2 strokes open'])
    const state = JSON.parse(JSON.stringify(queue.state())) as QueueState
    const next = setUp({ drawn: true, state })
    expect(next.queue.isUnsent()).toBe(true)
    next.now(() => next.queue.retry())
    expect(next.sent()).toEqual(['change - 2 strokes open'])
  })

  it('refused, are given back to whoever drew them, and the comment stays as it is saved', async () => {
    for (const why of ['answered', 'agent', 'solved', 'deleted', 'other'] as const) {
      const { queue, sent, said, last } = await drawn(2)
      queue.draw(3)
      await last().refuse(refusal(why))
      expect(said).toEqual(['created', 'strokes back to 2, refused'])
      expect([sent().length, queue.view().failure, queue.isUnsent()]).toEqual([2, null, false])
    }
  })

  it('refused with words, leave the words where they are, with the reason', async () => {
    const { queue, said, type, last } = await drawn(2)
    await type('hello')
    await last().refuse(SILENT)
    queue.draw(3)
    await vi.advanceTimersByTimeAsync(RETRY_MS[0]!)
    await last().refuse(refusal('answered'))
    expect(said).toContain('strokes back to 2, refused')
    expect([queue.view().text, queue.view().failure]).toEqual(['hello', refusal('answered')])
  })

  it('wait for a frame or a page that may come back', async () => {
    const { queue, said, last } = await drawn(1)
    queue.draw(2)
    await last().refuse(refusal('frame'))
    expect([said, queue.view().failure, queue.isUnsent()]).toEqual([['created'], refusal('frame'), true])
  })

  it('are asked for once from a server that does not know them', async () => {
    const { queue, sent, said, last } = await drawn(1)
    queue.draw(2)
    await last().answer({ strokes: 1 })
    await vi.advanceTimersByTimeAsync(60_000)
    expect([sent().length, said.at(-1), queue.isUnsent()]).toEqual([2, 'strokes back to 1, refused', false])
  })

  it('go with the comment, when the bin comes in the middle', async () => {
    const { queue, sent, said, last } = await drawn(1)
    queue.draw(2)
    queue.remove()
    await last().answer({ strokes: 2 })
    expect(sent().slice(1)).toEqual(['change - 2 strokes open', 'remove'])
    await last().answer()
    expect([queue.view().gone, queue.isUnsent(), said]).toEqual([true, false, ['created']])
  })

  it('open its words again, which are finished with its window', async () => {
    const { queue, sent, last } = setUp({ drawn: true, existing: '' })
    queue.reopen('')
    queue.draw(2)
    await last().answer({ strokes: 2 })
    queue.finish()
    expect(sent()).toEqual(['change - 2 strokes open', 'change - done'])
  })

  it('leave with a page that closes', async () => {
    const { queue, sent } = await drawn(1)
    queue.draw(2)
    queue.farewell()
    expect(sent().at(-1)).toBe('change - 2 strokes done last')
  })
})
