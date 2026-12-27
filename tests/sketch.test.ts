import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { boxOf, type InkBox, type InkStroke } from '../shared/reviewInk.ts'
import {
  SKETCH_GAP_PX,
  beginsSketch,
  fromBox,
  isSketch,
  parseSketchInk,
  placeOnPage,
  sketchBox,
} from '../shared/sketch.ts'
import type { StrokeFrame, StrokeThing } from '../shared/strokeWords.ts'

/* Which drawing is a sketch, where the next stroke belongs, and what is around it: at each
   limit, on a page made by hand. The drawn examples are those of tests/sketchWords.test.ts. */
const { sketches } = JSON.parse(readFileSync(new URL('./fixtures/sketchWords.json', import.meta.url), 'utf8')) as {
  sketches: Array<{ id: string; zoom: number; parts: string[]; strokes: InkStroke[] }>
}

const FRAME: StrokeFrame = { id: 'f', name: 'Pricing', x: 0, y: 0, width: 800, height: 1000 }
const box = (x: number, y: number, width: number, height: number): InkBox => ({ x, y, width, height })
type Made = Partial<StrokeThing> & Pick<StrokeThing, 'tag' | 'box'>
const text = (at: InkBox, words: string, more: Partial<StrokeThing> = {}): Made => ({
  ...{ tag: 'p', box: at, text: words, fontSize: 14, lines: [at], words: [{ text: words, box: at }] },
  ...more,
})
/** `parent` counts from the body, which is 0; what is not said is directly in it. */
function page(...made: Made[]): StrokeThing[] {
  const body = { tag: 'body', box: box(0, 0, 800, 1000), parent: -1 } as Made
  const list = [body, ...made].map((m): StrokeThing => ({ parent: 0, selector: '', text: '', ...m }))
  return list.map((t, i) => ({ holds: list.filter((c) => c.parent === i).length, ...t }))
}
const pen = (...points: Array<[number, number]>): InkStroke => ({
  kind: 'pen',
  points: points.map(([x, y]) => ({ x, y })),
})
const rect = ({ x, y, width: w, height: h }: InkBox) => pen([x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y + 2])
const BOX = box(200, 400, 400, 200)

const begins = (things: StrokeThing[] | undefined, strokes: InkStroke[], frame: StrokeFrame | null = FRAME) =>
  beginsSketch(strokes, {
    ...(frame ? { frame } : {}),
    frames: frame ? [frame] : [],
    ...(things ? { things } : {}),
    zoom: 1,
  })

describe('a sketch', () => {
  it('is a closed stroke where the page has nothing', () => {
    expect(begins(page(), [rect(BOX)])).toBe(true)
    expect(begins(page(text(box(200, 340, 200, 20), 'Our plans')), [rect(BOX)])).toBe(true)
    expect(begins(page(), [pen([200, 400], [600, 400])])).toBe(false)
    expect(begins(page(), [pen([200, 400], [600, 400], [600, 600])])).toBe(false)
  })

  it('counts neither the section nor the card that holds all of it', () => {
    const section: Made = { tag: 'section', box: box(0, 300, 800, 400), ground: true }
    const card: Made = { tag: 'div', box: box(180, 380, 440, 240), ground: true, parent: 1 }
    expect(begins(page(section, card), [rect(BOX)])).toBe(true)
  })

  it.each([
    ['a text', text(box(350, 490, 100, 20), 'Hello there')],
    ['a picture', { tag: 'img', box: box(350, 450, 100, 100) }],
    ['a button', { tag: 'button', box: box(350, 490, 100, 32), text: 'Buy' }],
    ['a field', { tag: 'input', box: box(350, 490, 100, 32), placeholder: 'Mail' }],
    ['a card in it', { tag: 'div', box: box(300, 450, 200, 100), ground: true }],
  ] as Array<[string, Made]>)('is none with the middle of %s in it', (_, thing) => {
    expect(begins(page(thing), [rect(BOX)])).toBe(false)
  })

  it('looks at the middle of a thing: a text that only reaches in is not in it', () => {
    const reaching = (x: number) => page(text(box(x, 490, 200, 20), 'A line of words'))
    /* the middle is 100px from its left end, and the box begins at 200 */
    expect(begins(reaching(101), [rect(BOX)])).toBe(false)
    expect(begins(reaching(98), [rect(BOX)])).toBe(true)
  })

  it('is none off the frames, on an image, on one shape or on a page that did not say', () => {
    expect(begins(page(), [rect(BOX)], null)).toBe(false)
    expect(begins(page(), [rect(BOX)], { ...FRAME, image: true })).toBe(false)
    expect(begins(page(), [rect(BOX)], { ...FRAME, alone: true })).toBe(false)
    expect(begins(undefined, [rect(BOX)])).toBe(false)
    expect(begins(page(), [rect(box(780, 400, 400, 200))])).toBe(false)
  })

  it('follows a frame that is turned', () => {
    const turned = { ...FRAME, rotation: 90 }
    const [cx, cy] = [400, 500]
    const strokes = [rect(BOX)].map((s) => ({
      ...s,
      points: s.points.map(({ x, y }) => ({ x: cx - (y - cy), y: cy + (x - cx) })),
    }))
    expect(begins(page(), strokes, turned)).toBe(true)
    expect(begins(page(text(box(350, 490, 100, 20), 'Hello there')), strokes, turned)).toBe(false)
  })

  it('may begin with what is in the box, drawn before it', () => {
    const inside = pen([260, 500], [500, 502])
    expect(begins(page(), [inside, rect(BOX)])).toBe(true)
    expect(begins(page(), [inside])).toBe(false)
  })

  it('has the box of its largest closed stroke, which a line past the edge does not change', () => {
    const past = pen([500, 500], [900, 500])
    expect(sketchBox([rect(BOX), past])).toEqual(BOX)
    const larger = box(180, 380, 500, 300)
    expect(sketchBox([rect(BOX), rect(larger)])).toEqual(larger)
    expect(sketchBox([past])).toBeUndefined()
  })

  it('has a box in each drawn example with parts', () => {
    const boxed = sketches.filter(({ parts }) => parts.length)
    expect(boxed.length).toBeGreaterThan(20)
    for (const { id, strokes } of boxed) {
      const own = sketchBox(strokes)
      expect(own, id).toBeDefined()
      const sizes = strokes.map((s) => boxOf(s.points)).map((b) => b.width * b.height)
      expect(own!.width * own!.height, id).toBeGreaterThanOrEqual(Math.max(...sizes) * 0.6)
    }
  })
})

it('is no sketch once it was put on a thing, nor is an answer to one', () => {
  const ink = { strokes: [rect(BOX)], bbox: BOX, frameId: 'f', sketch: { parts: [] } }
  expect(isSketch({ ink })).toBe(true)
  expect(isSketch({ ink, frameId: 'f' })).toBe(false)
  expect(isSketch({ ink, parentId: 'c1' })).toBe(false)
  expect(isSketch({ ink: { ...ink, sketch: undefined } })).toBe(false)
})

describe('the start of a stroke', () => {
  it('is less than 24px from the box on the screen, at every zoom', () => {
    for (const zoom of [0.25, 0.7, 1, 3]) {
      const at = (px: number) => fromBox(BOX, { x: 600 + px / zoom, y: 500 }, zoom)
      expect(at(23.9)).toBeLessThan(SKETCH_GAP_PX)
      expect(at(24)).toBeCloseTo(SKETCH_GAP_PX)
      expect(at(-1)).toBe(0)
    }
  })
})

describe('what is around it', () => {
  const place = (things: StrokeThing[], more: { isWhole?: boolean } = {}) =>
    placeOnPage(things, BOX, { zoom: 1, page: FRAME, ...more })
  const words = (side: unknown) => (typeof side === 'object' && side ? (side as { text?: string }).text : side)

  it('is the nearest thing over its width, on each side', () => {
    const { above, below } = place(
      page(
        text(box(200, 100, 200, 20), 'Far above'),
        text(box(200, 300, 200, 20), 'Just above'),
        text(box(0, 380, 150, 20), 'Beside its width'),
        text(box(300, 640, 200, 20), 'Just below'),
        text(box(300, 900, 200, 20), 'Far below'),
      ),
    )
    expect([words(above), words(below)]).toEqual(['Just above', 'Just below'])
  })

  it('is the largest of several inside each other, and never what holds the sketch', () => {
    const { above, below } = place(
      page(
        { tag: 'section', box: box(0, 0, 800, 1000), ground: true, name: 'All' },
        { tag: 'div', box: box(100, 200, 600, 160), ground: true, name: 'Plans', parent: 1 },
        text(box(200, 320, 200, 20), 'Yearly', { parent: 2 }),
      ),
    )
    expect(above).toMatchObject({ kind: 'card', name: 'Plans' })
    expect(below).toBe('edge')
  })

  it('is the end of the page when there is nothing, and unknown on a page that could not say all', () => {
    expect(place(page())).toEqual({ above: 'edge', below: 'edge' })
    expect(place(page(), { isWhole: false })).toEqual({})
  })

  it('leaves out what stays on the screen, with all it holds', () => {
    const bar: Made = { tag: 'nav', box: box(0, 300, 800, 60), ground: true, name: 'Bar', fixed: true }
    expect(place(page(bar, text(box(200, 310, 100, 20), 'Home', { parent: 1 }))).above).toBe('edge')
  })
})

describe('what a browser says of a sketch', () => {
  it('is kept as far as it is true, and never costs the drawing', () => {
    const parts = [{ kind: 'photo', count: 1 }]
    const above = { kind: 'title', text: 'Our plans' }
    expect(parseSketchInk({ parts, above, below: 'edge' }, [rect(BOX)])).toEqual({ parts, above, below: 'edge' })
    expect(parseSketchInk({ parts: 'many', above: 4, below: 'the end' }, [rect(BOX)])).toEqual({ parts: [] })
    expect(parseSketchInk({ parts }, [pen([0, 0], [100, 0])])).toBeUndefined()
    expect(parseSketchInk('a sketch', [rect(BOX)])).toBeUndefined()
  })
})
