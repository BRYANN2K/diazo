import { describe, expect, it } from 'vitest'
import {
  alreadyTold,
  changed,
  fromNote,
  interrupted,
  named,
  requestAfter,
  toNote,
  untold,
  type CommentLife,
} from '../server/commentLife.ts'

/** Finish the words of a life: these people are named in them. */
const finish = (life: CommentLife, ...people: string[]) => named(life, { change: life.change, people })!

describe('the life of a comment whose words may change', () => {
  it('sends nothing while its words change, and everything once they are finished', () => {
    const { life, leaves } = finish(changed(changed(untold())), 'noe')
    expect(leaves).toEqual({ created: true, people: ['noe'] })
    expect(life).toMatchObject({ waiting: false, created: true, told: ['noe'] })
  })

  it('sends nothing more when it is said to be finished twice', () => {
    const { life } = finish(untold(), 'noe')
    expect(finish(life, 'noe').leaves).toEqual({ created: false, people: [] })
  })

  it('waits again when its words change later, and tells only who is new', () => {
    const { life } = finish(untold(), 'noe')
    const again = changed(life)
    expect(again.waiting).toBe(true)
    expect(finish(again, 'noe', 'lea').leaves).toEqual({ created: false, people: ['lea'] })
    /* taken out of the words, then written again: still told */
    const without = finish(again).life
    expect(finish(changed(without), 'noe').leaves.people).toEqual([])
  })

  it('does not hear names that were read in older words', () => {
    const read = untold()
    const now = changed(read)
    expect(named(now, { change: read.change, people: ['noe'] })).toBeUndefined()
  })

  it('lets comment.created go at once when somebody answers, solves it or takes it, and the names after', () => {
    const step = interrupted(untold())!
    expect(step.leaves).toEqual({ created: true, people: [] })
    expect(interrupted(step.life)).toBeUndefined()
    expect(finish(step.life, 'noe').leaves).toEqual({ created: false, people: ['noe'] })
  })

  it('has told already whoever a comment from before named', () => {
    const life = changed(alreadyTold('@Noé look'))
    expect(interrupted(life)!.leaves.created).toBe(false)
    const { leaves } = named(life, { change: life.change, people: ['noe', 'lea'], before: ['noe'] })!
    expect(leaves).toEqual({ created: false, people: ['lea'] })
  })

  it('goes on after a restart from what its row keeps', () => {
    const waiting = changed(untold(['lea']))
    expect(finish(fromNote(toNote(waiting))!, 'lea').leaves).toEqual({ created: true, people: ['lea'] })
    const told = fromNote(toNote(finish(waiting, 'noe').life))!
    expect(told.waiting).toBe(false)
    expect(finish(changed(told), 'noe').leaves).toEqual({ created: false, people: [] })
    for (const other of [null, 'fix', 'life:', 'life:{']) expect(fromNote(other)).toBeUndefined()
  })
})

describe('the request to a role', () => {
  const state = { role: true, asked: false, paid: true, closed: false }

  it('is made once, for one task, and follows the name', () => {
    expect(requestAfter(state)).toBe('ask')
    expect(requestAfter({ ...state, asked: true, paid: false })).toBe('rename')
    expect(requestAfter({ ...state, role: false, asked: true })).toBe('withdraw')
  })

  it('is not made without a task, nor once the comment is solved or taken', () => {
    expect(requestAfter({ ...state, paid: false })).toBeUndefined()
    expect(requestAfter({ ...state, closed: true })).toBeUndefined()
    expect(requestAfter({ ...state, role: false, asked: true, closed: true })).toBeUndefined()
  })
})
