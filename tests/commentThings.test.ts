import { describe, expect, it } from 'vitest'
import { bareTarget, factsIn } from '../shared/commentFacts.ts'
import { gathered, isSameThing, isTogether, pinnedOn, thingsOf, toggled, uncounted } from '../shared/commentThings.ts'
import type { MarkTarget } from '../shared/reviewInk.ts'
import { agentSentence, personWords, type StrokeFacts, type ThingKind } from '../shared/strokeWords.ts'
import type { ElementComment } from '../shared/types.ts'

/* One comment on several things (shared/commentThings.ts): which are the same, what the
   whole says, and where the pin of a click is. The gesture: tests/onePenBrowser.test.ts. */

const INK = { strokes: [], bbox: { x: 0, y: 0, width: 1, height: 1 }, frameId: 'f1' }
const said = (kind: ThingKind, text: string): StrokeFacts => ({ does: 'point', thing: { kind, text }, frame: 'Home' })
const thing = (n: number, kind: ThingKind = 'button', over: Partial<MarkTarget> = {}): MarkTarget => ({
  ...{ frameId: 'f1', kind: 'element', relation: 'points', selector: `body > button:nth-of-type(${n})` },
  ...{ tag: 'button', text: `B${n}`, bbox: { x: 10 * n, y: 0, width: 9, height: 9 } },
  alone: said(kind, `B${n}`),
  click: { x: 10 * n + 4, y: 4, origin: { x: 10 * n, y: 0 }, snippet: `<button>B${n}</button>` },
  ...over,
})
const PAGE = thing(0, 'part', { selector: 'body', tag: 'body', text: undefined, alone: { does: 'page' } })
const wordsOf = (things: MarkTarget[], locale: 'en' | 'pt-BR' = 'en') =>
  Object.values(personWords(factsIn(gathered(things))!, locale)).join(', ')

describe('the things of one comment', () => {
  it('are added one by one, twelve at most, and taken out, but for the last', () => {
    const two = toggled([thing(1)], thing(2)) as MarkTarget[]
    expect(two.map((t) => t.text)).toEqual(['B1', 'B2'])
    expect(toggled(two, thing(1))).toEqual([thing(2)])
    expect(toggled([thing(2)], thing(2))).toBe('last')
    const twelve = Array.from({ length: 12 }, (_, i) => thing(i + 1))
    expect(toggled(twelve, thing(13))).toBe('full')
    expect(toggled(twelve, thing(12))).toHaveLength(11)
  })

  it('are the same by their id, by their path until both have one, and a card is not the title in it', () => {
    const saved = { ...thing(1), elementId: 'a1', selector: undefined }
    expect(isSameThing(saved, thing(1))).toBe(true)
    expect(isSameThing(saved, { ...thing(1), elementId: 'a1', text: 'Edited', bbox: thing(9).bbox })).toBe(true)
    expect(isSameThing(saved, { ...thing(1), elementId: 'b2' })).toBe(false)
    const card = thing(1, 'card', { selector: 'body > div', tag: 'div' })
    expect(isSameThing(card, thing(1, 'title', { selector: 'body > div > h2', tag: 'h2' }))).toBe(false)
    expect(isSameThing(PAGE, { ...PAGE, bbox: thing(3).bbox })).toBe(true)
    expect(isSameThing(PAGE, thing(1))).toBe(false)
    expect(isSameThing(thing(1), { ...thing(1), frameId: 'f2' })).toBe(false)
  })

  it('say how many they are, in both languages, to a person and to an agent', () => {
    const [button, image, line] = [thing(1), thing(3, 'image'), thing(5, 'smallLine')]
    expect(wordsOf([button, thing(2)])).toBe('2 buttons, one comment for both')
    expect(wordsOf([button, image])).toBe('2 things, one comment for both')
    expect(wordsOf([button, thing(2), thing(4)])).toBe('3 buttons, one comment for all')
    expect(wordsOf([button, PAGE, line])).toBe('3 things, one comment for all')
    expect(wordsOf([button, thing(2)], 'pt-BR')).toBe('2 botões, um comentário para os dois')
    expect(wordsOf([image, thing(4, 'image')], 'pt-BR')).toBe('2 imagens, um comentário para as duas')
    expect(wordsOf([button, image, line], 'pt-BR')).toBe('3 itens, um comentário para todos')
    expect(agentSentence(factsIn(gathered([button, thing(2)]))!)).toBe(
      '2 buttons, Home. Shown together: one comment for both',
    )
  })

  it('come back as they were: one thing says what it said, and a loop round more still counts them all', () => {
    const [first] = gathered([thing(2)])
    expect(first).toMatchObject({ facts: said('button', 'B2') })
    expect(isTogether({ targets: [first!] })).toBe(false)
    const strike: StrokeFacts = { does: 'strike', thing: { kind: 'button', text: 'B1' }, frame: 'Home' }
    const drawn = { ...bareTarget(thing(1)), facts: strike }
    const both = gathered([...thingsOf({ ink: INK, targets: [drawn] }), thing(2)])
    expect(both.map((t) => t.alone?.does)).toEqual(['strike', 'point'])
    expect(gathered(thingsOf({ ink: INK, targets: both }).slice(0, 1))[0]!.facts).toEqual(strike)
    const loop = [{ ...bareTarget(thing(1)), facts: { does: 'many', count: 15, kind: 'button' } as const }]
    const targets = [...loop, ...Array.from({ length: 11 }, (_, i) => bareTarget(thing(i + 2)))]
    expect(isTogether({ targets })).toBe(false)
    const less = gathered(thingsOf({ ink: INK, targets }).slice(1), uncounted({ targets }))
    expect(factsIn(less)).toMatchObject({ count: 14, kind: 'button', together: true })
  })

  it('has the pin of a click on the last one, where somebody left it', () => {
    const things = [thing(1), { ...thing(2), elementId: 'b2' }]
    expect(pinnedOn(things)).toEqual({
      ...{ frameId: 'f1', elementId: 'b2', snippet: '<button>B2</button>' },
      ...{ x: 24, y: 4, elementOrigin: { x: 20, y: 0 } },
    })
    const moved = { frameId: 'f1', elementId: 'b2', x: 27, y: 6, snippet: '<b>', targets: gathered(things) }
    expect(thingsOf(moved as Partial<ElementComment>).map((t) => t.click?.x)).toEqual([14, 27])
    /* one from before it had targets is on its element, or on its frame */
    expect(thingsOf({ frameId: 'f1', elementId: 'a1', x: 1, y: 2 })).toMatchObject([{ elementId: 'a1' }])
    expect(thingsOf({ frameId: 'f1', x: 1, y: 2, snippet: '' })).toMatchObject([{ selector: 'body' }])
    expect(thingsOf({ x: 1, y: 2 })).toEqual([])
  })
})
