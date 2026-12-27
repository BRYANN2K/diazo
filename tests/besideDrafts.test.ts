// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AskThing } from '../src/lib/askThing'
import {
  CANVASES_KEPT,
  THINGS_KEPT,
  clearBesideDraft,
  readBesideDraft,
  writeBesideDraft,
  type BesideDraft,
} from '../src/lib/besideDrafts'
import { readComposerDraft, writeComposerDraft } from '../src/lib/composerDrafts'
import { flushWords, purgeWords, setWordsOwner } from '../src/lib/parkedWords'

/* What the browser keeps of the line beside what is picked: whose it is, under which
   thing, and which words leave first. The same shelf as the draft of Agent, whose own
   rules are in tests/composerDrafts.test.ts. */

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.now()
const draft = (text: string, at = NOW): BesideDraft => ({ text, at, picks: [], tried: null, pictures: 0 })
const frames = (...ids: string[]): AskThing => ({ kind: 'frames', ids })
const element = (id: string | null, frameId = 'f'): AskThing => ({
  ...{ kind: 'element', frameId, selector: 'p', id, mark: null },
})
const page = (id: string): AskThing => ({ kind: 'page', canvasId: 'c', id })
const textOf = (canvas: string, thing: AskThing) => readBesideDraft(canvas, thing)?.text
/** Written, and in the browser now. */
function keep(canvas: string, thing: AskThing, words: BesideDraft) {
  writeBesideDraft(canvas, thing, words)
  flushWords()
}

beforeEach(() => {
  localStorage.clear()
  setWordsOwner('ann')
})
afterEach(() => {
  flushWords()
  localStorage.clear()
  setWordsOwner(null)
  vi.restoreAllMocks()
})

describe('the words of a thing', () => {
  it('are under its id, and never on another', () => {
    keep('c', element('aaa111'), draft('greener'))
    keep('c', frames('two', 'one'), draft('same spacing'))
    keep('c', page('c:page1'), draft('calmer'))
    expect(textOf('c', element('aaa111'))).toBe('greener')
    expect(textOf('c', element('bbb222'))).toBeUndefined()
    expect(textOf('c', element('aaa111', 'other'))).toBeUndefined()
    expect(textOf('other', element('aaa111'))).toBeUndefined()
    /* in whatever order they were picked */
    expect(textOf('c', frames('one', 'two'))).toBe('same spacing')
    expect(textOf('c', frames('one'))).toBeUndefined()
    expect(textOf('c', page('c:page1'))).toBe('calmer')
  })

  it('are not kept for an element with no id, nor when they are only spaces', () => {
    keep('c', element(null), draft('greener'))
    keep('c', frames('one'), draft('  '))
    expect(localStorage.length).toBe(0)
    keep('c', frames('one'), draft('bigger'))
    writeBesideDraft('c', frames('one'), draft(' '))
    expect(textOf('c', frames('one'))).toBeUndefined()
  })

  it('are read before they are written, and gone at once', () => {
    writeBesideDraft('c', frames('one'), draft('bigger'))
    expect(localStorage.length).toBe(0)
    expect(textOf('c', frames('one'))).toBe('bigger')
    clearBesideDraft('c', frames('one'))
    flushWords()
    expect(localStorage.length).toBe(0)
  })

  it('stay in memory when the storage is full, and an entry nobody can read is none', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    expect(() => keep('c', frames('one'), draft('bigger'))).not.toThrow()
    vi.restoreAllMocks()
    localStorage.setItem('doop:beside-draft:ann:c:f:one', '{oops')
    expect(readBesideDraft('c', frames('one'))).toBeNull()
    localStorage.setItem('doop:beside-draft:ann:c:f:one', JSON.stringify({ text: 'older', at: NOW }))
    expect(readBesideDraft('c', frames('one'))).toEqual(draft('older'))
  })
})

describe('whose they are', () => {
  it('is one account: another one reads nothing, and takes them away', () => {
    keep('c', frames('one'), draft('a secret'))
    writeComposerDraft('c', 'another')
    flushWords()
    setWordsOwner('bob')
    expect(textOf('c', frames('one'))).toBeUndefined()
    expect(localStorage.length).toBe(0)
  })

  it('is nobody once it signed out, and signed out nothing is kept', () => {
    keep('c', frames('one'), draft('a secret'))
    purgeWords()
    expect(localStorage.length).toBe(0)
    setWordsOwner(null)
    keep('c', frames('one'), draft('a secret'))
    expect(localStorage.length).toBe(0)
  })
})

describe('which leave first', () => {
  it('are the ones over thirty days, then the oldest of a canvas with too many', () => {
    expect(THINGS_KEPT).toBeGreaterThanOrEqual(20)
    keep('c', frames('old'), draft('old', NOW - 31 * DAY))
    for (let i = 0; i < THINGS_KEPT + 3; i++) keep('c', frames(`f${i}`), draft(`words ${i}`, NOW - DAY + i * 1000))
    expect(textOf('c', frames('old'))).toBeUndefined()
    const left = Array.from({ length: THINGS_KEPT + 3 }, (_, i) => textOf('c', frames(`f${i}`)))
    expect(left.slice(0, 3)).toEqual([undefined, undefined, undefined])
    expect(left.slice(3)).not.toContain(undefined)
  })

  it('are then the canvases written on longest ago, and never the drafts of Agent', () => {
    writeComposerDraft('c0', 'half a thought')
    for (let i = 0; i <= CANVASES_KEPT; i++) {
      keep(`c${i}`, frames('one'), draft('one', NOW - DAY + i * 1000))
      keep(`c${i}`, frames('two'), draft('two', NOW - DAY + i * 1000 + 1))
    }
    expect([textOf('c0', frames('one')), textOf('c0', frames('two'))]).toEqual([undefined, undefined])
    expect([textOf('c1', frames('one')), textOf('c1', frames('two'))]).toEqual(['one', 'two'])
    expect(readComposerDraft('c0')).toBe('half a thought')
  })
})
