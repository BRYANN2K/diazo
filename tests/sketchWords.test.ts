import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { InkPoint, InkStroke } from '../shared/reviewInk.ts'
import {
  agentSketch,
  parseSketch,
  personSketch,
  readSketch,
  sketchParts,
  type SketchFacts,
  type SketchKind,
} from '../shared/sketchWords.ts'

/* Sketches drawn once with a tremble of 3px, each by three hands. The points are in the
   file, so a change of the code never changes the strokes. */
interface Sketch {
  id: string
  zoom: number
  parts: SketchKind[]
  strokes: InkStroke[]
}
const { sketches } = JSON.parse(readFileSync(new URL('./fixtures/sketchWords.json', import.meta.url), 'utf8')) as {
  sketches: Sketch[]
}

const LIMIT = 24
const pen = (...points: Array<[number, number]>): InkStroke => ({
  kind: 'pen',
  points: points.map(([x, y]) => ({ x, y })),
})
const rect = (x: number, y: number, w: number, h: number) =>
  pen([x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y + 2])
const line = (x: number, y: number, w = 100) => pen([x, y], [x + w / 2, y + 2], [x + w, y])
/** `turns` is how many times it goes round. */
const round = (x: number, y: number, r = 25, turns = 1): InkStroke => ({
  kind: 'pen',
  points: Array.from({ length: 40 * turns + 1 }, (_, i): InkPoint => {
    const a = (i / 40) * Math.PI * 2
    return { x: x + r * Math.cos(a), y: y + r * Math.sin(a) }
  }),
})
const BOX = rect(0, 0, 500, 200)
const inBox = (...strokes: InkStroke[]) => sketchParts([BOX, ...strokes], LIMIT)

describe('the file of sketches', () => {
  it.each(sketches.map((s) => [s.id, s] as const))('%s', (_, { strokes, zoom, parts }) => {
    expect(sketchParts(strokes, LIMIT / zoom)).toEqual(parts)
  })

  it('has three hands for each sketch, and six sketches that give no parts', () => {
    const ids = new Set(sketches.map((s) => s.id.replace(/-\d$/, '')))
    expect(sketches).toHaveLength(ids.size * 3)
    expect([...ids].filter((id) => id.startsWith('none-'))).toHaveLength(6)
    expect(sketches.every((s) => s.parts.length > 0 !== s.id.startsWith('none-'))).toBe(true)
  })
})

describe('the box', () => {
  it('is the largest closed stroke, wherever it comes', () => {
    const strokes = [round(60, 100), line(150, 100)]
    for (const at of [0, 1, 2]) {
      const drawn = [...strokes.slice(0, at), BOX, ...strokes.slice(at)]
      expect(sketchParts(drawn, LIMIT)).toEqual(['photo', 'line'])
    }
  })

  it('takes what is beside it, no farther than the limit', () => {
    const beside = (gap: number, limit: number) => sketchParts([BOX, round(60, 100), line(500 + gap, 100)], limit)
    expect(beside(23, 24)).toEqual(['photo', 'line'])
    expect(beside(25, 24)).toEqual([])
    expect(beside(25, 48)).toEqual(['photo', 'line'])
  })

  it('is none of two side by side, and holds something itself', () => {
    expect(sketchParts([rect(0, 0, 100, 90), rect(110, 0, 95, 90)], LIMIT)).toEqual([])
    /* also when one of them holds a line */
    expect(sketchParts([rect(0, 0, 200, 90), line(50, 50), rect(210, 0, 190, 90)], LIMIT)).toEqual([])
    expect(sketchParts([round(50, 50, 50), line(110, 50)], LIMIT)).toEqual([])
    expect(sketchParts([line(0, 0), line(0, 20)], LIMIT)).toEqual([])
    expect(sketchParts([], LIMIT)).toEqual([])
  })

  it('takes a closed stroke in it or beside it, but not one of 70% of its size: another box', () => {
    const closed = (x: number, share: number) => [round(60, 100), rect(x, 5, 480, (200 * 500 * share) / 480)]
    for (const x of [10, 510]) {
      expect([...inBox(...closed(x, 0.66))].sort()).toEqual(['button', 'photo'])
      expect(inBox(...closed(x, 0.74))).toEqual([])
    }
  })

  it('holds nothing when the limit is no number', () => {
    for (const limit of [NaN, Infinity, -Infinity]) expect(sketchParts([BOX, round(60, 100)], limit)).toEqual([])
    expect(sketchParts([BOX, round(60, 100)], LIMIT)).toEqual(['photo'])
  })

  it('is no part of itself when it is drawn twice', () => {
    expect(inBox(rect(5, 5, 490, 190))).toEqual([])
  })

  it('has no line that goes through it from side to side', () => {
    expect(inBox(line(5, 100, 490))).toEqual(['line'])
    expect(inBox(line(-50, 100, 600))).toEqual([])
  })
})

describe('the shapes', () => {
  it('count no dot: a press that stayed still takes nothing from the others', () => {
    for (const { strokes, zoom, parts } of sketches) {
      const { x, y } = strokes[0]!.points[0]!
      expect(sketchParts([...strokes, pen([x + 5, y + 5])], LIMIT / zoom)).toEqual(parts)
    }
  })

  it.each<[string, InkStroke, SketchKind | undefined]>([
    ['a square', rect(100, 50, 60, 60), 'photo'],
    ['a round made twice', round(100, 100, 30, 2), 'photo'],
    ['a round made five times', round(100, 100, 30, 5), undefined],
    ['a closed shape 1.4 times wider', rect(100, 50, 84, 60), 'photo'],
    ['a closed shape 1.6 times wider', rect(100, 50, 96, 60), 'button'],
    ['a closed shape 100 times wider', rect(50, 100, 400, 4), undefined],
    ['a closed shape 10 times wider', rect(50, 80, 400, 40), 'button'],
    ['a closed shape as tall as a tremble', rect(50, 80, 100, 8), undefined],
    ['a tall closed shape', rect(100, 20, 40, 120), undefined],
    ['a line from right to left', pen([300, 100], [200, 102], [100, 98]), 'line'],
    ['a line that goes back a little', pen([100, 100], [300, 100], [275, 104]), 'line'],
    ['a line there and back', pen([100, 100], [300, 100], [120, 104]), undefined],
    ['a line that goes down by a fifth', pen([100, 100], [300, 140]), 'line'],
    ['a line that goes down by a third', pen([100, 100], [300, 167]), undefined],
    ['a line from top to bottom', pen([100, 20], [100, 150]), undefined],
    ['an arrow', { ...pen([100, 100], [300, 100]), kind: 'arrow' }, undefined],
    ['a dot', pen([100, 100], [103, 100]), undefined],
    ['three sides of a box', pen([100, 50], [200, 50], [200, 110], [100, 110]), undefined],
  ])('%s', (_, stroke, kind) => {
    expect(inBox(stroke)).toEqual(kind ? [kind] : [])
    /* one stroke that it does not know, and it says nothing of the others */
    expect(inBox(stroke, line(350, 180))).toEqual(kind ? [kind, 'line'] : [])
  })

  it('gives no parts for two lines that cross, however flat', () => {
    expect(inBox(pen([50, 60], [450, 140]), pen([450, 60], [50, 140]))).toEqual([])
    /* one that only starts on the other is a line */
    expect(inBox(pen([50, 60], [450, 140]), line(250, 100, 200))).toEqual(['line', 'line'])
  })

  it('gives no parts for two arcs that cross, though their ends are side by side', () => {
    const arc = (y: number, bow: number) =>
      pen(
        ...Array.from({ length: 21 }, (_, i): [number, number] => [
          100 + i * 15,
          y + bow * Math.sin((i / 20) * Math.PI),
        ]),
      )
    expect(inBox(arc(80, 40), arc(120, -40))).toEqual([])
    /* the same two, that do not meet */
    expect(inBox(arc(80, -40), arc(120, 40))).toEqual(['line', 'line'])
  })

  it('keeps a line that goes past both sides of its button', () => {
    expect(inBox(rect(200, 80, 100, 40), line(180, 100, 140))).toEqual(['button', 'line'])
  })
})

describe('the order', () => {
  it('goes column by column, each from top to bottom', () => {
    const photo = round(60, 50)
    const button = rect(20, 130, 80, 30)
    const grid = [line(200, 150), button, line(200, 50), photo]
    expect(inBox(...grid)).toEqual(['photo', 'button', 'line', 'line'])
  })

  it('keeps its columns when a hand goes a little over the next one', () => {
    expect(inBox(rect(20, 130, 80, 30), line(95, 50, 200), round(60, 50, 38))).toEqual(['photo', 'button', 'line'])
  })

  it('reads two columns of lines between two photos', () => {
    const lines = [100, 230].flatMap((x) => [60, 100, 140].map((y) => line(x, y)))
    expect(inBox(round(460, 100), ...lines, round(40, 100))).toEqual(['photo', ...Array(6).fill('line'), 'photo'])
  })

  it('says what holds before what it holds, on whichever side that is', () => {
    const button = rect(200, 80, 100, 40)
    for (const x of [205, 215, 225]) expect(inBox(line(x, 100, 70), button)).toEqual(['button', 'line'])
    for (const x of [205, 260]) expect(inBox(rect(x, 80, 90, 40), rect(200, 20, 160, 160))).toEqual(['photo', 'button'])
    expect(inBox(line(20, 100, 120), round(100, 100, 40))).toEqual(['photo', 'line'])
    /* a button with its word, in a photo, between a line and a photo */
    const nested = [line(215, 100, 50), rect(200, 80, 90, 40), rect(180, 20, 150, 160)]
    expect(inBox(round(450, 100), ...nested, line(20, 100))).toEqual(['line', 'photo', 'button', 'line', 'photo'])
  })

  it('goes down when things are over one another, and across inside a row', () => {
    expect(inBox(rect(200, 150, 90, 30), line(150, 110, 200), round(250, 50))).toEqual(['photo', 'line', 'button'])
    /* a line under both, as wide as the two */
    expect(inBox(line(20, 160, 300), rect(200, 40, 100, 40), round(60, 60))).toEqual(['photo', 'button', 'line'])
  })
})

const facts = (...parts: Array<[SketchKind, number]>): SketchFacts => ({
  parts: parts.map(([kind, count]) => ({ kind, count })),
})

describe('the words', () => {
  it.each<[SketchFacts, string, string, string]>([
    [
      facts(['photo', 1], ['line', 2], ['button', 1]),
      'a photo, two lines and a button',
      'uma foto, duas linhas e um botão',
      'a photo, two lines, a button',
    ],
    [facts(['photo', 1], ['line', 2]), 'a photo and two lines', 'uma foto e duas linhas', 'a photo, two lines'],
    [
      facts(['photo', 2], ['line', 9]),
      'two photos and nine lines',
      'duas fotos e nove linhas',
      'two photos, nine lines',
    ],
    [facts(['line', 1], ['button', 2]), 'a line and two buttons', 'uma linha e dois botões', 'a line, two buttons'],
    [facts(['button', 10]), 'ten buttons', 'dez botões', 'ten buttons'],
    [facts(['line', 11]), '11 lines', '11 linhas', '11 lines'],
  ])('%j', (said, en, pt, agent) => {
    expect(personSketch(said, 'en')).toEqual({ sentence: `Looks like ${en}.`, short: en })
    expect(personSketch(said, 'pt-BR')).toEqual({ sentence: `Parece ${pt}.`, short: pt })
    expect(agentSketch(said)).toBe(agent)
  })

  it('are none without parts', () => {
    expect(personSketch({ parts: [] }, 'en')).toBeNull()
    expect(personSketch({ parts: [] }, 'pt-BR')).toBeNull()
    expect(agentSketch({ parts: [] })).toBeNull()
  })
})

describe('what is saved', () => {
  it('has each kind once, in the order one meets it, and no place', () => {
    const said = readSketch([BOX, round(40, 100), line(100, 80), line(100, 120), round(460, 100)], LIMIT)
    expect(said).toEqual(facts(['photo', 2], ['line', 2]))
    expect(parseSketch(JSON.parse(JSON.stringify(said)))).toEqual(said)
    expect(readSketch([BOX], LIMIT)).toEqual({ parts: [] })
  })

  it('is read back whenever it was saved, up to the most strokes of a comment', () => {
    const lines = (count: number) => Array.from({ length: count }, (_, i) => line(100, 5 + i * 3, 200))
    const said = readSketch([BOX, ...lines(39)], LIMIT)
    expect(said).toEqual(facts(['line', 39]))
    expect(parseSketch(said)).toEqual(said)
    expect(readSketch([BOX, ...lines(40)], LIMIT)).toEqual({ parts: [] })
    expect(parseSketch(facts(['photo', 13], ['line', 13], ['button', 13]))).not.toBeNull()
  })

  it('leaves aside a kind it does not know, and what was added', () => {
    const sent = {
      parts: [
        { kind: 'map', count: 1 },
        { kind: 'line', count: 38, x: 3 },
      ],
      note: 'x',
    }
    expect(parseSketch(sent)).toEqual(facts(['line', 38]))
    expect(parseSketch({ parts: [] })).toEqual({ parts: [] })
  })

  it.each([
    null,
    'x',
    [],
    {},
    { parts: 'line' },
    { parts: ['line'] },
    { parts: [{ kind: 'line' }] },
    ...[0, 40, 1.5, '2', -1].map((count) => ({ parts: [{ kind: 'line', count }] })),
    facts(['line', 1], ['line', 2]),
    facts(['photo', 40], ['line', 40], ['button', 40]),
    facts(['photo', 20], ['line', 20]),
    {
      parts: [
        { kind: 'map', count: 20 },
        { kind: 'line', count: 20 },
      ],
    },
  ])('refuses %j', (bad) => {
    expect(parseSketch(bad)).toBeNull()
  })
})
