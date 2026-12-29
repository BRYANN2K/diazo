import { describe, expect, it } from 'vitest'
import { hasWords } from '../src/lib/commentWords'

const PEOPLE = [
  { id: '1', name: 'Noé' },
  { id: '2', name: 'Ana Souza' },
]

describe('whether a text says something', () => {
  it.each([
    ['', false],
    ['  \n ', false],
    ['@Noé', false],
    ['@Noé ', false],
    ['@noé @Ana Souza', false],
    ['@Diazo ', false],
    ['@ux', false],
    ['@Noé @polish', false],
    /* still being typed */
    ['@', false],
    ['@An', false],
    ['@Noé too big', true],
    ['too @Noé big', true],
    ['too big @Noé', true],
    ['noe@fieldnote.example', true],
    ['@somebody', true],
    ['.', true],
    ['🙂', true],
    ['大きい', true],
    ['@Noémie', true],
  ])('%j: %s', (text, said) => {
    expect(hasWords(text, { people: PEOPLE })).toBe(said)
  })
})
