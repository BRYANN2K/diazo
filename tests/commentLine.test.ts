import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RETRY_MS, commentLine, type Member } from '../src/lib/commentLine'
import type { Sent, Step } from '../src/lib/commentQueue'

/* Comments that wait, and a server that says what each send gives. */

const sent: string[] = []
function waiting(key: string, order: number, answers: Sent[], step: Step = 'create'): Member {
  let isSent = false
  return {
    key,
    order,
    queue: {
      waits: () => (isSent ? null : step),
      send: () => {
        sent.push(key)
        const answer = answers.shift() ?? 'done'
        if (answer !== 'silent') isSent = true
        return Promise.resolve(answer)
      },
    },
  }
}
const lineOf = (members: Member[], turn: (order: number) => Promise<void> | undefined = () => undefined) =>
  commentLine({ members: () => members, turn })
const settle = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => {
  sent.length = 0
  vi.useFakeTimers()
})
afterEach(() => void vi.useRealTimers())

describe('the line of comments', () => {
  it('sends in the order they were made, one at a time, and a refused one holds nobody', async () => {
    lineOf([waiting('c', 3, []), waiting('a', 1, ['refused']), waiting('b', 2, [])]).kick()
    expect(sent).toEqual(['a'])
    await settle()
    expect(sent).toEqual(['a', 'b', 'c'])
  })

  it('stops at the first without an answer, and goes on from it, later or on a sign', async () => {
    const line = lineOf([waiting('a', 1, []), waiting('b', 2, ['silent', 'silent']), waiting('c', 3, [])])
    line.kick()
    await settle()
    expect(sent).toEqual(['a', 'b'])
    line.ready()
    expect(sent).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(RETRY_MS[0]!)
    expect(sent).toEqual(['a', 'b', 'b'])
    line.kick()
    await settle()
    expect(sent).toEqual(['a', 'b', 'b', 'b', 'c'])
  })

  it('lets the others pass one that never does, after three tries', async () => {
    const stuck = Array.from({ length: 9 }, (): Sent => 'silent')
    lineOf([waiting('a', 1, stuck), waiting('b', 2, [])]).kick()
    await vi.advanceTimersByTimeAsync(RETRY_MS[0]! + RETRY_MS[1]!)
    expect(sent).toEqual(['a', 'a', 'a', 'b'])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(sent.filter((key) => key === 'b')).toHaveLength(1)
    expect(sent.length).toBeGreaterThan(5)
  })

  it('tries every twenty seconds in the end, with a whole line behind', async () => {
    const never = () => Array.from({ length: 99 }, (): Sent => 'silent')
    lineOf([waiting('a', 1, never()), waiting('b', 2, never()), waiting('c', 3, never())]).kick()
    await vi.advanceTimersByTimeAsync(60_000)
    sent.length = 0
    await vi.advanceTimersByTimeAsync(20_000)
    /* the first, and one more to know whether it is the network */
    expect(sent).toEqual(['a', 'b'])
  })

  it('waits for what another tab made before, and not for new words or a bin', async () => {
    let go = () => {}
    const turn = () => new Promise<void>((resolve) => (go = resolve))
    lineOf([waiting('a', 2, []), waiting('bin', 9, [], 'remove')], turn).kick()
    await settle()
    expect(sent).toEqual(['bin'])
    go()
    await settle()
    expect(sent).toEqual(['bin', 'a'])
  })
})
