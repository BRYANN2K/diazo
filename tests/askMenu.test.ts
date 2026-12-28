import { describe, expect, it } from 'vitest'
import { answering, askTrigger, withSign, withoutTrigger } from '../src/lib/askMenu'

/* What is being typed at the caret of the Ask field, and what answers it. */

/** The text with its caret where the bar is. */
const at = (marked: string): [string, number] => [marked.replace('|', ''), marked.indexOf('|')]

describe('the trigger at the caret', () => {
  it.each([
    ['/|', { kind: 'act', start: 0, query: '' }],
    ['Use /pri|', { kind: 'act', start: 4, query: 'pri' }],
    ['Look at @|', { kind: 'point', start: 8, query: '' }],
    ['Look at @Pri|cing', { kind: 'point', start: 8, query: 'Pri' }],
    ['line\n/new|', { kind: 'act', start: 5, query: 'new' }],
  ])('%s', (marked, trigger) => {
    expect(askTrigger(...at(marked))).toEqual(trigger)
  })

  it.each(['and/or|', 'a 1/2|', 'https://x.dev/a|', '/pricing page|', 'mail ann@x.dev|', 'plain words|', '|/new'])(
    'none in %s',
    (marked) => {
      expect(askTrigger(...at(marked))).toBeNull()
    },
  )
})

it('takes the trigger out, with one space left between the words', () => {
  const taken = (marked: string) => {
    const [text, caret] = at(marked)
    const next = withoutTrigger(text, askTrigger(text, caret)!, caret)
    return `${next.text.slice(0, next.caret)}|${next.text.slice(next.caret)}`
  }
  expect(taken('Tighten @Her| please')).toBe('Tighten |please')
  expect(taken('/new|')).toBe('|')
  expect(taken('Tighten @Her|')).toBe('Tighten |')
  expect(taken('One\n@Her|\nTwo')).toBe('One\n|\nTwo')
})

it.each([
  ['|', '/|'],
  ['Warmer|', 'Warmer /|'],
  ['Warmer |', 'Warmer /|'],
  ['One\n|', 'One\n/|'],
  ['(|', '(/|'],
  ['Warmer |please', 'Warmer /|please'],
  ['War|mer', 'War /|mer'],
  ['Warmer /|', 'Warmer /|'],
  ['and/|', 'and/ /|'],
  ['Warmer @|', 'Warmer @ /|'],
])('writes the sign of a list in %s', (marked, written) => {
  const next = withSign(...at(marked), '/')
  expect(`${next.text.slice(0, next.caret)}|${next.text.slice(next.caret)}`).toBe(written)
  expect(askTrigger(next.text, next.caret)).toMatchObject({ kind: 'act', query: '' })
})

describe('the rows that answer', () => {
  const names = ['Checkout price', 'My pricing', 'Pricing', 'Enterprise', 'Hero']
  const found = (query: string) => answering(names, query, (name) => name)

  it('are the ones that start with it, then by word, then anywhere', () => {
    expect(found('pri')).toEqual(['Pricing', 'Checkout price', 'My pricing', 'Enterprise'])
  })

  it('are all of them, in their own order, before anything is typed', () => {
    expect(found('')).toEqual(names)
  })

  it('are none when nothing has it', () => {
    expect(found('zzz')).toEqual([])
  })
})
