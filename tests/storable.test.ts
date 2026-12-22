import { describe, expect, it } from 'vitest'
import { cutText, storable } from '../server/storable.ts'

/** Text as Postgres takes it (server/storable.ts). */

const HALF = '\ud83d'

describe('a value to store', () => {
  it('has every string well formed, its keys included', () => {
    const value = { [`a${HALF}`]: [`b${HALF}`, { c: `\ude00d` }], e: 'f\u0000g' }
    expect(storable(value)).toEqual({ 'a\ufffd': ['b\ufffd', { c: '\ufffdd' }], e: 'fg' })
  })

  it('is left as it is when there is nothing to change', () => {
    const value = { text: 'Déjà vu 😀', words: String.raw`a \u0000 and a \ud83d spelled out`, n: 1, none: undefined }
    expect(storable(value)).toBe(value)
    expect(storable(undefined)).toBeUndefined()
  })

  it('keeps the backslashes around what it changes', () => {
    expect(storable(`\\${HALF}\\\\\u0000\\`)).toBe('\\\ufffd\\\\\\')
  })
})

describe('a text cut short', () => {
  it('never ends inside a character', () => {
    expect(cutText('abc', 3)).toBe('abc')
    expect(cutText('abcd', 3)).toBe('abc')
    expect(cutText('ab😀', 3)).toBe('ab')
    expect(cutText('ab😀c', 4)).toBe('ab😀')
    /* one face for the person who reads it, several code points */
    expect(cutText('a👩‍🚀b', 5)).toBe('a')
  })
})
