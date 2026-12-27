// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import type { Canvas } from '../shared/types'
import { askContextInput, selectionName } from '../src/lib/askContext'
import { askTargets, byId, elementThing, follow, isPicked, isSameThing, pickedThing } from '../src/lib/askThing'
import { t } from '../src/lib/i18n'
import { aCanvas, aFrame } from './askRows'

/* What the line beside what is picked is about, and how it stays about the same thing
   while the canvas changes. In the page: tests/askBesideBrowser.test.ts. */

const card = (name: string, id = '') => `<div${id && ` data-doop-id="${id}"`}><b>${name}</b></div>`
const page = (...cards: string[]) => `<main>${cards.join('')}</main>`
const at = (n: number) => `body:nth-of-type(1) > main:nth-of-type(1) > div:nth-of-type(${n})`
const CARDS = page(card('One'), card('Two'), card('Three'))

const canvasOf = (html: string, more = 0): Canvas =>
  aCanvas('edit', {
    id: 'c',
    frames: [aFrame('f', { name: 'Prices', html }), ...Array.from({ length: more }, (_, i) => aFrame(`g${i}`))],
  })
const nothing = { selectedIds: [] as string[], selectedElement: null, activePageId: null }
const still = () => false
const thing = (html: string, n: number) => elementThing({ id: 'f', html }, at(n))
/** Where the thing is in a later save. */
const place = (from: ReturnType<typeof thing>, html: string) => {
  const now = follow(from, canvasOf(html), still)
  return now?.kind === 'element' ? now.selector : now
}

describe('an element', () => {
  it('is found by its id wherever it goes, and never by its place', () => {
    const two = thing(page(card('One'), card('Two', 'bbb222'), card('Three')), 2)
    expect(two.id).toBe('bbb222')
    expect(place(two, page(card('Two', 'bbb222'), card('One')))).toBe(at(1))
    expect(place(two, page(card('One'), card('New words', 'bbb222')))).toBe(at(2))
    expect(place(two, page(card('One'), card('Three')))).toBeNull()
  })

  it('is found by what it looks like until it has an id', () => {
    const two = thing(CARDS, 2)
    expect(place(two, page(card('Two'), card('Three')))).toBe(at(1))
    expect(place(two, page(card('One'), card('Three')))).toBeNull()
  })

  it('is lost, not guessed, when one of several alike went', () => {
    const alike = page(card('Card'), card('Card'), card('Card'))
    expect(place(thing(alike, 2), alike)).toBe(at(2))
    expect(place(thing(alike, 2), page(card('Card'), card('Card')))).toBeNull()
  })

  it('stays while its frame is drawn, and goes with its frame', () => {
    const two = thing(CARDS, 2)
    expect(follow(two, canvasOf('<main></main>'), () => true)).toBe(two)
    expect(follow(two, aCanvas('edit', { id: 'c', frames: [] }), still)).toBeNull()
  })

  it('keeps its words apart from those of what has its place now', () => {
    const later = page(card('One'), card('Three'))
    const same = (html: string, n: number) => isSameThing(thing(CARDS, 2), thing(html, n), () => html)
    expect(same(CARDS, 2)).toBe(true)
    expect(same(CARDS, 3)).toBe(false)
    expect(same(later, 2)).toBe(false)
  })
})

describe('what is picked', () => {
  it('is the element, else the frames, else the open page', () => {
    const canvas = canvasOf(CARDS, 2)
    const picked = { ...nothing, canvas }
    const element = { ...picked, selectedIds: ['f'], selectedElement: { frameId: 'f', selector: at(2) } }
    expect(pickedThing(element)).toMatchObject({ kind: 'element', selector: at(2) })
    expect(pickedThing({ ...picked, selectedIds: ['g1', 'f'] })).toEqual({ kind: 'frames', ids: ['f', 'g1'] })
    expect(pickedThing(picked)).toMatchObject({ kind: 'page', canvasId: 'c' })
    for (const now of [element, { ...picked, selectedIds: ['g1', 'f'] }, picked])
      for (const then of [element, { ...picked, selectedIds: ['g1', 'f'] }, picked])
        expect(isPicked(pickedThing(then)!, now)).toBe(
          now === then || pickedThing(now)!.kind === pickedThing(then)!.kind,
        )
  })

  it('is fewer frames once some were deleted, and gone with the last', () => {
    const frames = { kind: 'frames', ids: ['f', 'g0', 'g1'] } as const
    expect(follow(frames, canvasOf(CARDS, 1), still)).toEqual({ kind: 'frames', ids: ['f', 'g0'] })
    expect(follow({ kind: 'frames', ids: ['x'] }, canvasOf(CARDS), still)).toBeNull()
  })
})

describe('the name on the tag is what goes with the request', () => {
  const about = (one: Parameters<typeof askTargets>[0], canvas: Canvas) => {
    const { selection, picks } = askTargets(one, canvas)
    return {
      name: selection ? selectionName(selection, t) : picks[0]?.name,
      sent: askContextInput(selection, picks, []),
    }
  }

  it('for an element: its name, and its id', () => {
    const canvas = canvasOf(page(card('One'), card('Two', 'bbb222').replace('<div', '<div data-doop-name="Card two"')))
    const { selection, picks } = byId(askTargets(thing(canvas.frames[0]!.html, 2), canvas), 'bbb222')
    expect(selection && selectionName(selection, t)).toBe('Card two')
    expect(askContextInput(selection, picks, [])).toEqual({
      element: { frameId: 'f', selector: '[data-doop-id="bbb222"]' },
    })
  })

  it('for frames: how many, and "12 of 15 frames" past what one request carries', () => {
    const canvas = canvasOf(CARDS, 14)
    const ids = canvas.frames.map(({ id }) => id)
    expect(about({ kind: 'frames', ids: ids.slice(0, 1) }, canvas).name).toBe('Prices')
    expect(about({ kind: 'frames', ids: ids.slice(0, 3) }, canvas).name).toBe('3 frames')
    const all = about({ kind: 'frames', ids }, canvas)
    expect(all.name).toBe('12 of 15 frames')
    expect(all.sent?.frames).toEqual(ids.slice(0, 12))
  })

  it('for a page: its name, as if one had named it with @', () => {
    const canvas = aCanvas('edit', { id: 'c', pages: [{ id: 'p', name: 'Sales' }] })
    expect(about({ kind: 'page', canvasId: 'c', id: 'p' }, canvas)).toEqual({ name: 'Sales', sent: { pages: ['p'] } })
  })
})
