import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { frameWorldPoint } from '../shared/frameRotation.ts'
import { LOCALES } from '../shared/locales.ts'
import { boxOf, type InkBox, type InkPoint, type InkStroke } from '../shared/reviewInk.ts'
import {
  MAX_TARGETS,
  THING_KINDS,
  agentSentence,
  parseFacts,
  personWords,
  readClick,
  readStrokes,
  type StrokeFacts,
  type StrokeFrame,
  type StrokeThing,
  type ThingFacts,
} from '../shared/strokeWords.ts'

/* Strokes drawn once with a tremble of 3px, over two pages measured in a browser. The
   points are in the file, so a change of the code never changes the strokes. */
interface Drawn {
  id: string
  gesture: string
  does: string
  frame: string
  zoom: number
  click?: InkPoint | null
  strokes?: InkStroke[]
  person: [string, string?]
}
const drawn = JSON.parse(readFileSync(new URL('./fixtures/strokeWords.json', import.meta.url), 'utf8')) as {
  frames: StrokeFrame[]
  things: Record<string, StrokeThing[]>
  strokes: Drawn[]
}

function play(id: string, more: InkStroke[] = []) {
  const stroke = drawn.strokes.find((s) => s.id === id)!
  const scene = {
    frame: drawn.frames.find((f) => f.id === stroke.frame),
    frames: drawn.frames,
    things: drawn.things[stroke.frame],
    zoom: stroke.zoom,
  }
  return stroke.strokes ? readStrokes([...stroke.strokes, ...more], scene)! : readClick(stroke.click!, scene)!
}

const textAt = (page: string, i: number | undefined) => drawn.things[page]![i!]!.text

/* ---- a page made by hand, for what a real one does not show ---- */

const FRAME: StrokeFrame = { id: 'f', name: 'Home', x: 0, y: 0, width: 800, height: 600 }
const box = (x: number, y: number, width: number, height: number): InkBox => ({ x, y, width, height })

type Made = Partial<StrokeThing> & Pick<StrokeThing, 'tag' | 'box'>
const line = (tag: string, at: InkBox, text: string, more: Partial<StrokeThing> = {}): Made => ({
  tag,
  box: at,
  text,
  fontSize: 14,
  lines: [at],
  words: [{ text, box: at }],
  ...more,
})

/** `parent` counts from the body, which is 0; what is not said is directly in it. */
function page(...made: Made[]): StrokeThing[] {
  const list: StrokeThing[] = [{ tag: 'body', box: box(0, 0, 800, 600), parent: -1 } as Made, ...made].map((m) => ({
    parent: 0,
    selector: '',
    text: '',
    ...m,
  }))
  return list.map((t, i) => ({ holds: list.filter((c) => c.parent === i).length, ...t }))
}

const pen = (...points: Array<[number, number]>): InkStroke => ({
  kind: 'pen',
  points: points.map(([x, y]) => ({ x, y })),
})
const arrow = (...points: Array<[number, number]>): InkStroke => ({ ...pen(...points), kind: 'arrow' })
const round = (b: InkBox, pad = 6): InkStroke =>
  pen(
    [b.x - pad, b.y - pad],
    [b.x + b.width + pad, b.y - pad],
    [b.x + b.width + pad, b.y + b.height + pad],
    [b.x - pad, b.y + b.height + pad],
    [b.x - pad, b.y - pad],
  )
const through = (b: InkBox, at = 0.5): InkStroke =>
  pen([b.x - 4, b.y + b.height * at], [b.x + b.width + 4, b.y + b.height * at])

const read = (things: StrokeThing[], ...strokes: InkStroke[]) =>
  readStrokes(strokes, { frame: FRAME, frames: [FRAME], things, zoom: 1 })!
const click = (things: StrokeThing[], x: number, y: number) =>
  readClick({ x, y }, { frame: FRAME, frames: [FRAME], things, zoom: 1 })!
const english = (facts: StrokeFacts) => Object.values(personWords(facts, 'en')).join(' | ')

describe('the file of strokes', () => {
  it.each(drawn.strokes.map((s) => [s.id, s] as const))('%s', (id, stroke) => {
    const { facts } = play(id)
    expect(facts.does).toBe(stroke.does)
    expect(english(facts)).toBe(stroke.person.join(' | '))
  })

  it('says the same of each drawing with a dot beside it, over it or in it', () => {
    for (const { id, strokes } of drawn.strokes) {
      if (!strokes) continue
      const { facts } = play(id)
      const { x, y, width, height } = boxOf(strokes.flatMap((s) => s.points))
      for (const [dx, dy] of [
        [width / 2, -20],
        [width + 20, height / 2],
        [width / 2, height / 2],
      ] as const)
        expect(play(id, [{ kind: 'pen', points: [{ x: x + dx, y: y + dy }] }]).facts, id).toEqual(facts)
    }
  })

  it('has three strokes for each gesture, and ten that only give the name', () => {
    const count = (gesture: string) => drawn.strokes.filter((s) => s.gesture === gesture).length
    for (const gesture of ['click', 'loop', 'words', 'strike', 'cross', 'move', 'open', 'line', 'page', 'many'])
      expect(count(gesture), gesture).toBeGreaterThanOrEqual(3)
    expect(count('name only')).toBeGreaterThanOrEqual(10)
  })

  it('has a wave over a card, an image, a button and a text at three zooms, by three hands', () => {
    const waves = drawn.strokes.filter((s) => s.id.startsWith('wave-'))
    expect(new Set(waves.map((s) => s.id.replace(/-\d$/, ''))).size).toBe(12)
    expect(waves).toHaveLength(36)
    expect(drawn.strokes.filter((s) => s.id.startsWith('bow-'))).toHaveLength(9)
  })

  it('says which things it is about, what moves alone, and the thing it goes beside', () => {
    const top = play('move-top')
    expect(top.things.map((i) => textAt('landing', i).slice(0, 9))).toEqual(['Discovery'])
    expect(textAt('landing', top.beside)).toMatch(/^Onboarding/)
    expect(textAt('landing', play('move-above').beside)).toMatch(/^Churn/)
    expect(play('open-back').things.map((i) => textAt('pricing', i))).toEqual(['Choose Starter'])
  })

  it('counts all that is in the loop, and keeps twelve', () => {
    const { facts, things } = play('many-fourteen')
    expect(facts).toMatchObject({ does: 'many', count: 14, kind: 'smallLine' })
    expect(things).toHaveLength(MAX_TARGETS)
    expect(textAt('pricing', things[0])).toBe('Question 1')
  })

  it('names an image alone on the canvas when the loop starts off it', () => {
    expect(play('alone-loop')).toMatchObject({ alone: ['photo'], things: [] })
  })

  it('tells an agent where a line goes, also when a person only reads the name', () => {
    expect(agentSentence(play('line-from-card').facts)).toBe('Card, Landing Hero. A line to Pricing')
    expect(agentSentence(play('line-to-image').facts)).toBe(
      'Start free (button), Landing Hero. A line to the image Photo',
    )
    expect(agentSentence(play('only-beside-button').facts)).toBe('Drawing, Landing Hero. A line to Pricing')
  })

  it('changes once when a line goes down from the middle of a text to under it', () => {
    const at = drawn.things.landing!.find((t) => t.text.startsWith('New: AI') && t.lines?.length)!.lines![0]!
    const answers = Array.from(
      { length: 41 },
      (_, i) => read(drawn.things.landing!, through(at, 0.5 + i / 50)).facts.does,
    )
    expect(answers[0]).toBe('strike')
    expect(answers.filter((a, i) => i > 0 && a !== answers[i - 1])).toEqual(['mark'])
  })
})

describe('the name of a thing', () => {
  const at = box(100, 100, 200, 40)
  const card = [
    { tag: 'h3', box: box(110, 110, 180, 24) },
    { tag: 'p', box: box(110, 150, 180, 24) },
  ].map(({ tag, box: b }) => line(tag, b, tag, { parent: 1 }))
  const two = [box(100, 100, 200, 17), box(100, 120, 150, 17)]
  const cases: Array<[string, StrokeThing[], string]> = [
    ['a checkbox', page({ tag: 'input', box: box(100, 100, 201, 41), label: 'I agree' }), 'I agree | field'],
    ['an image that sends a form', page({ tag: 'input', box: at, picture: true }), 'Field'],
    [
      'a field by its placeholder',
      page({ tag: 'textarea', box: at, text: 'my secret', placeholder: 'Notes' }),
      'Notes | field',
    ],
    ['a list to choose from', page({ tag: 'select', box: at, text: 'Brazil France' }), 'Field'],
    ['a role of button', page(line('div', at, 'Send', { role: 'button' })), 'Send | button'],
    ['a link with a ground', page(line('a', at, 'Buy', { ground: true })), 'Buy | button'],
    ['a link', page(line('a', at, 'About')), 'About | link'],
    ['a link of two lines', page(line('a', at, 'A long link', { lines: two })), 'Text'],
    [
      'a title in a link',
      page({ tag: 'a', box: at, text: 'News' }, line('h2', at, 'News', { parent: 1 })),
      'News | link',
    ],
    [
      'a link in a title',
      page({ tag: 'h2', box: at, text: 'News' }, line('a', at, 'News', { parent: 1 })),
      'News | link',
    ],
    ['a link that holds a card', page({ tag: 'a', box: box(100, 100, 200, 90), ground: true }, ...card), 'Card'],
    ['the lines of a drawing', page({ tag: 'svg', box: at }, { tag: 'path', box: at, parent: 1 }), 'Image'],
    ['a button that holds an icon', page({ tag: 'button', box: at }, { tag: 'svg', box: at, parent: 1 }), 'Button'],
    ['a role of heading', page(line('div', at, 'Hi', { role: 'heading' })), 'Title'],
    ['a text at 24px', page(line('p', at, 'Hi', { fontSize: 24 })), 'Title'],
    ['a text under 24px', page(line('p', at, 'Hi', { fontSize: 23.9 })), 'Text'],
    ['a line at 14px', page(line('p', at, 'Hi')), 'Small line'],
    ['a line over 14px', page(line('p', at, 'Hi', { fontSize: 14.1 })), 'Text'],
    ['two lines at 14px', page(line('p', at, 'Hi', { lines: two })), 'Text'],
    [
      'a few words in bold',
      page(line('p', at, 'So bold'), line('b', at, 'bold', { parent: 1, inline: true, fontSize: 30 })),
      'Small line',
    ],
    ['a table with an edge', page({ tag: 'table', box: box(100, 100, 200, 90), ground: true }, ...card), 'Card'],
    ['an empty box', page({ tag: 'div', box: at, ground: true }), 'Part'],
    ['a named box', page({ tag: 'div', box: at, ground: true, name: 'Map', component: 'Tile' }), 'Map'],
    ['a component', page({ tag: 'div', box: at, component: 'Tile' }), 'Tile'],
    ['a button named in Layers', page(line('button', at, 'Go', { name: 'Sign up' })), 'Sign up | button'],
    ['a button from a component', page(line('button', at, 'Go', { component: 'Button' })), 'Go | button'],
    ['one with no text', page({ tag: 'button', box: at, component: 'IconButton' }), 'IconButton | button'],
    ['one with no text, called Button', page({ tag: 'button', box: at, component: 'Button' }), 'Button'],
    [
      'one named in Layers',
      page(line('button', at, 'Go', { component: 'Button', name: 'Sign up' })),
      'Sign up | button',
    ],
    ['a link from a component', page(line('a', at, 'About', { component: 'NavLink' })), 'About | link'],
    [
      'a field from a component',
      page({ tag: 'input', box: at, text: 'my secret', label: 'Email', component: 'Input' }),
      'Email | field',
    ],
    [
      'one with no label',
      page({ tag: 'input', box: at, text: 'my secret', component: 'TextInput' }),
      'TextInput | field',
    ],
    ['a text from a component', page(line('p', at, 'Hi', { component: 'Eyebrow' })), 'Eyebrow'],
    ['a page that says little', page({ tag: 'p', box: at, text: 'Hi' }), 'Text'],
  ]
  it.each(cases)('%s', (_, things, name) => {
    /* near a corner: a card is under its texts elsewhere */
    expect(english(click(things, 103, 103).facts)).toBe(name)
  })

  it('is an icon at 32px, and an image over it', () => {
    const kinds = [32, 33].map((size) => click(page({ tag: 'img', box: box(100, 100, size, 20) }), 105, 105).facts)
    expect(kinds.map(english)).toEqual(['Icon', 'Image'])
  })

  it('is the page between the things of a box nobody sees, and on what covers the frame', () => {
    const things = page(
      { tag: 'main', box: box(0, 0, 800, 600), ground: true },
      { tag: 'div', box: box(50, 50, 500, 300), parent: 1 },
      line('p', box(60, 60, 90, 17), 'Hi', { parent: 2 }),
    )
    expect(english(click(things, 400, 300).facts)).toBe('Home | the whole page')
  })
})

describe('a move', () => {
  const rows = [100, 200, 300, 400].map((y) => box(100, y, 300, 80))
  const cards = rows.map((b, i): Made => ({ tag: 'section', box: b, ground: true, holds: 1, name: `Row ${i + 1}` }))
  const from = (a: number, b: number, end = 0.2) => pen([150, rows[a]!.y + 40], [250, rows[b]!.y + 80 * end])

  it('is told by the half of the thing where the line ends', () => {
    const says = (a: number, b: number, end: number) => english(read(page(...cards), from(a, b, end)).facts)
    expect(says(3, 1, 0.2)).toBe('Row 4 | moves above Row 2')
    expect(says(3, 1, 0.8)).toBe('Row 4 | moves below Row 2')
    expect(says(3, 0, 0.2)).toBe('Row 4 | moves to the top')
    expect(says(0, 3, 0.8)).toBe('Row 1 | moves to the bottom')
    /* the hand cannot tell the two halves here */
    expect(says(3, 1, 0.51)).toBe('Row 4')
    /* it is there already */
    expect(says(1, 0, 0.8)).toBe('Row 2')
    expect(says(0, 1, 0.2)).toBe('Row 1')
  })

  it('follows what one sees when the code has another order', () => {
    expect(english(read(page(...[...cards].reverse()), from(3, 0)).facts)).toBe('Row 4 | moves to the top')
  })

  it('only gives the name when a brother is missing, or stands beside', () => {
    const missing = page(...cards)
    missing[0]!.holds = 5
    expect(read(missing, from(3, 0)).facts.does).toBe('mark')
    const beside = page(...cards, { tag: 'section', box: box(420, 100, 300, 80), ground: true, name: 'Aside' })
    expect(read(beside, from(3, 0)).facts.does).toBe('mark')
    expect(read(beside, from(3, 1)).facts.does).toBe('move')
  })

  it('goes nowhere inside what moves', () => {
    const things = page(...cards, line('p', box(110, 150, 100, 17), 'In it', { parent: 1 }))
    const { facts } = read(things, pen([350, 110], [150, 158]))
    expect(english(facts)).toBe('Row 1')
  })

  it('is the same with an arrow, with a head drawn by hand, and from a loop', () => {
    const head = pen([240, 126], [250, 116], [262, 128])
    const said = [[arrow([150, 440], [250, 116])], [from(3, 0), head], [round(rows[3]!), from(3, 0)]]
    for (const strokes of said) expect(english(read(page(...cards), ...strokes).facts)).toBe('Row 4 | moves to the top')
    expect(read(page(...cards), round(rows[1]!), from(3, 0)).facts.does).toBe('mark')
  })

  it('is read in the frame as it is turned', () => {
    const turned = { ...FRAME, x: 300, y: 50, rotation: 90 }
    const strokes = [from(3, 0)].map((s) => ({ ...s, points: s.points.map((p) => frameWorldPoint(p, turned)) }))
    const { facts } = readStrokes(strokes, { frame: turned, frames: [turned], things: page(...cards), zoom: 1 })!
    expect(english(facts)).toBe('Row 4 | moves to the top')
  })
})

describe('several strokes, and what they are about', () => {
  const a = box(100, 100, 200, 17)
  const b = box(100, 160, 200, 17)
  const texts = page(line('p', a, 'One'), line('p', b, 'Two'))

  it('says "goes away" for three lines through one text, not for one through each of two', () => {
    expect(read(texts, through(a), through(a, 0.4), through(a, 0.6)).facts.does).toBe('strike')
    expect(read(texts, through(a), through(b)).facts.does).toBe('mark')
  })

  it('is not struck at the feet of its letters, over their head, nor by a scribble', () => {
    expect([0.1, 0.3, 0.5, 0.7, 0.9].map((y) => read(texts, through(a, y)).facts.does)).toEqual([
      'mark',
      'strike',
      'strike',
      'strike',
      'mark',
    ])
    /* over and over, so that together they go along all of it */
    const scribbles = [0, 1, 2, 3].map((k) =>
      pen(...Array.from({ length: 21 }, (_, i): [number, number] => [92 + k * 3 + i * 10.5, i % 2 ? 97 : 120])),
    )
    expect(read(texts, ...scribbles).facts).toMatchObject({ does: 'mark', thing: { text: 'One' } })
  })

  it('is not sure of a line through small text when the page is far, however straight', () => {
    const at = (zoom: number) => readStrokes([through(a)], { frame: FRAME, frames: [FRAME], things: texts, zoom })!
    expect([0.25, 0.4, 0.5, 1, 4].map((zoom) => at(zoom).facts.does)).toEqual([
      'mark',
      'mark',
      'strike',
      'strike',
      'strike',
    ])
  })

  it('asks for a longer text the farther the page is, and says nothing of a few lines or of a button', () => {
    const struck = (width: number, zoom: number, tag = 'p', rows = 1) => {
      const lines = Array.from({ length: rows }, (_, i) => box(100, 100 + i * 26, width, 20))
      const things = page(line(tag, box(100, 100, width, rows * 26), 'Text', { lines }))
      const strokes = lines.map((l) => through(l, 0.475))
      return readStrokes(strokes, { frame: FRAME, frames: [FRAME], things, zoom })!.facts.does === 'strike'
    }
    const shortest = [0.49, 0.4, 0.33].map((zoom) =>
      [...Array(70).keys()].map((i) => i * 10).find((w) => struck(w, zoom)),
    )
    expect(shortest).toEqual([80, 150, 260])
    expect(struck(400, 0.49)).toBe(true)
    expect(struck(400, 0.49, 'p', 2)).toBe(false)
    expect(struck(400, 0.49, 'button')).toBe(false)
    expect(struck(650, 0.15)).toBe(false)
  })

  it('never takes a line under a small text for one through it, over many hands', () => {
    let seed = 7
    const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const text = box(100, 100, 230, 20)
    const things = page(line('p', text, 'New: AI tags for every interview'))
    const strikes = (y: number, zoom: number) => {
      let count = 0
      for (let hand = 0; hand < 200; hand++) {
        const slant = (next() - 0.5) * 6
        /* every 24px of the screen the hand is off by up to 3px, another way each time */
        const steps = Math.ceil((240 * zoom) / 24)
        const points = Array.from({ length: steps + 1 }, (_, i): [number, number] => {
          const t = i / steps
          return [95 + 240 * t, 100 + y * 20 + slant * (t - 0.5) + ((next() * 2 - 1) * 3) / zoom]
        })
        if (readStrokes([pen(...points)], { frame: FRAME, frames: [FRAME], things, zoom })!.facts.does === 'strike')
          count++
      }
      return count
    }
    expect(strikes(0.475, 0.49)).toBeGreaterThan(170)
    for (const zoom of [0.49, 0.4, 0.33]) expect(strikes(1, zoom)).toBe(0)
  })

  it('takes a loop and a line about the same thing as one, and about two things as none', () => {
    expect(read(texts, round(a), through(a)).facts.does).toBe('strike')
    expect(read(texts, round(a), through(b)).facts).toMatchObject({ does: 'mark', thing: { text: 'One' } })
    expect(read(texts, round(a), round(a, 9)).facts.does).toBe('circle')
    expect(read(texts, round(a), round(b)).facts).toMatchObject({ does: 'many', count: 2 })
  })

  it('counts what one sees: the buttons, and not the box round them', () => {
    const at = [100, 200, 300].map((x) => box(x, 300, 80, 30))
    const buttons = at.map((b, i) => line('button', b, `B${i}`, { parent: 1, ...(i === 1 ? { name: 'Sign up' } : {}) }))
    const { facts, things } = read(
      page({ tag: 'div', box: box(100, 300, 280, 30) }, ...buttons),
      round(box(100, 300, 280, 30)),
    )
    expect(facts).toEqual({ does: 'many', count: 3, kind: 'button', frame: 'Home' })
    expect(things).toEqual([2, 3, 4])
  })

  it('does not strike a card with a line between two things in it, nor a card and its text at once', () => {
    const card: Made = { tag: 'div', box: box(100, 100, 300, 120), ground: true }
    const holding = page(
      card,
      line('p', box(110, 110, 280, 17), 'Up', { parent: 1 }),
      line('p', box(110, 152, 280, 17), 'Mid', { parent: 1 }),
    )
    expect(read(holding, pen([110, 135], [390, 135])).facts.does).toBe('mark')
    expect(read(holding, pen([90, 160], [410, 160])).facts.does).toBe('mark')
    expect(read(holding, pen([108, 160], [392, 160])).facts).toMatchObject({ does: 'strike', thing: { text: 'Mid' } })
  })

  it('does not strike a link in a sentence, which is also some of its words', () => {
    const things = page(
      line('p', a, 'Read the terms'),
      line('a', box(150, 100, 60, 17), 'terms', { parent: 1, inline: true }),
    )
    expect(english(read(things, through(box(150, 100, 60, 17))).facts)).toBe('terms | link')
  })

  it('knows less, and says less, when the page does not measure lines and words', () => {
    const bare = page({ tag: 'p', box: a, text: 'One' })
    expect(read(bare, through(a)).facts).toMatchObject({ does: 'mark', thing: { kind: 'text' } })
    expect(english(read(bare, round(a)).facts)).toBe('Text')
  })

  it('has no facts when the frame did not answer, and none for a click on the empty canvas', () => {
    expect(readStrokes([through(a)], { frame: FRAME, frames: [FRAME], zoom: 1 })).toBeNull()
    expect(readClick({ x: 1, y: 1 }, { frames: [FRAME], zoom: 1 })).toBeNull()
  })
})

describe('a wave', () => {
  /** From x to x2, with a bow and waves on it, `high` px from foot to crest. */
  const curve = (x: number, x2: number, y: number, { bow = 0, high = 0, waves = 0, down = 0 }) =>
    Array.from({ length: 241 }, (_, i): [number, number] => {
      const t = i / 240
      const aside = bow * Math.sin(t * Math.PI) + (high / 2) * Math.sin(t * waves * 2 * Math.PI)
      return [x + (x2 - x) * t, y + down * t + aside]
    })
  const at = (zoom: number, width: number, stroke: Parameters<typeof curve>[3]) => {
    const list = page({ tag: 'div', box: box(1000, 1000, width, 600 / zoom), ground: true, name: 'Plan', holds: 1 })
    const drawn = pen(...curve(1000 - 5 / zoom, 1000 + width + 5 / zoom, 1000 + 300 / zoom, stroke))
    const wide = { ...FRAME, width: 90_000, height: 90_000 }
    return readStrokes([drawn], { frame: wide, frames: [wide], things: list, zoom })!.facts.does
  }

  it('strikes nothing at any zoom and any width, and a bow still does', () => {
    for (const zoom of [0.1, 0.25, 1, 4])
      for (const width of [300, 1000, 4000]) {
        const says = (stroke: Parameters<typeof curve>[3]) => at(zoom, width / zoom, stroke)
        const where = `${width}px at ${zoom}`
        expect(says({ high: 8 / zoom, waves: 4 }), where).toBe('mark')
        expect(says({ high: 28 / zoom, waves: 6, bow: 10 / zoom }), where).toBe('mark')
        expect(says({ high: 5 / zoom, waves: 9 }), where).toBe('strike')
        expect(says({ bow: 30 / zoom }), where).toBe('strike')
        expect(says({ bow: 30 / zoom, down: 60 / zoom }), where).toBe('strike')
      }
  })

  it('is about the card when it goes past both its sides, and about a text in it when it stays there', () => {
    const text = line('p', box(110, 150, 270, 17), 'In it', { parent: 1, fontSize: 16 })
    const things = page({ tag: 'div', box: box(100, 100, 300, 120), ground: true }, text)
    const wave = (x: number, x2: number) => pen(...curve(x, x2, 158, { high: 16, waves: 5 }))
    expect(english(read(things, wave(95, 405)).facts)).toBe('Card')
    expect(english(read(things, wave(108, 385)).facts)).toBe('Text')
  })

  it('is no leg of a cross, drawn in one go or in two', () => {
    const card = page({ tag: 'img', box: box(100, 100, 500, 400) })
    const leg = (x: number, x2: number, high: number) => curve(x, x2, 100, { down: 400, high, waves: 6 })
    for (const [high, does] of [
      [0, 'strike'],
      [24, 'mark'],
    ] as const) {
      expect(read(card, pen(...leg(100, 600, high)), pen(...leg(600, 100, 0))).facts.does).toBe(does)
      expect(read(card, pen(...leg(100, 600, high), ...leg(600, 100, 0))).facts.does).toBe(does)
    }
  })

  it('moves nothing, and opens no other frame', () => {
    const cards = [0, 1, 2].map((i): Made => ({ tag: 'div', box: box(100, 40 + i * 180, 600, 160), ground: true }))
    const other: StrokeFrame = { ...FRAME, id: 'g', name: 'Pricing', x: 1000 }
    const things = page(...cards.map((c) => ({ ...c, holds: 1 })))
    const button = page(line('button', box(100, 300, 90, 40), 'Go'))
    for (const [high, move, open] of [
      [0, 'move', 'open'],
      [16, 'mark', 'mark'],
    ] as const) {
      expect(read(things, pen(...curve(150, 650, 450, { down: -390, high, waves: 6 }))).facts.does).toBe(move)
      const away = pen(...curve(140, 1300, 320, { high, waves: 6 }))
      const { facts } = readStrokes([away], { frame: FRAME, frames: [FRAME, other], things: button, zoom: 1 })!
      expect(facts).toMatchObject({ does: open, thing: { text: 'Go' } })
    }
  })

  it('is not a line that comes back over a text, nor an arrow drawn in one go', () => {
    const a = box(100, 100, 200, 17)
    const back = pen([95, 109], [305, 106], [96, 111], [304, 107], [95, 109])
    expect(read(page(line('p', a, 'One')), back).facts.does).toBe('strike')
    const rows = [100, 200, 300].map((y): Made => ({ tag: 'div', box: box(100, y, 300, 80), ground: true, holds: 1 }))
    const inOne = pen([150, 340], [200, 220], [250, 116], [238, 128], [250, 116], [254, 132])
    expect(read(page(...rows), inOne).facts).toMatchObject({ does: 'move', where: 'top' })
  })

  it('goes round a box and not through it when its bow leaves the box', () => {
    const image = page({ tag: 'img', box: box(100, 100, 500, 100) })
    const does = [20, 90].map((bow) => read(image, pen(...curve(95, 605, 150, { bow }))).facts.does)
    expect(does).toEqual(['strike', 'mark'])
  })
})

const title: ThingFacts = { kind: 'title', text: 'Every customer interview' }
const start: ThingFacts = { kind: 'button', text: 'Start free' }
const frame = 'Landing Hero'

describe('the words', () => {
  const table: Array<[StrokeFacts, string, string, string]> = [
    [
      { does: 'point', thing: start, frame },
      'Start free | button',
      'Start free | botão',
      'Start free (button), Landing Hero. Pointed at: the comment is about it',
    ],
    [
      { does: 'circle', thing: title, frame },
      'Title',
      'Título',
      'Title, Landing Hero. Circled: the comment is about it',
    ],
    [
      { does: 'circle', thing: title, words: 'by Monday.', frame },
      'Title | “by Monday.”',
      'Título | “by Monday.”',
      'Title, Landing Hero. Circled “by Monday.”: the comment is about these words',
    ],
    [
      { does: 'strike', thing: { kind: 'smallLine' }, frame },
      'Small line | goes away',
      'Texto pequeno | para remover',
      'Small line, Landing Hero. Struck: take it away',
    ],
    [
      { does: 'move', thing: { kind: 'card' }, where: 'top', frame },
      'Card | moves to the top',
      'Card | vai para o topo',
      'Card, Landing Hero. A line to the top: move it above everything in the same group',
    ],
    [
      { does: 'move', thing: { kind: 'card' }, where: 'bottom', frame },
      'Card | moves to the bottom',
      'Card | vai para o final',
      'Card, Landing Hero. A line to the bottom: move it below everything in the same group',
    ],
    [
      { does: 'move', thing: { kind: 'card' }, where: 'above', other: title, frame },
      'Card | moves above Title',
      'Card | fica acima do título',
      'Card, Landing Hero. A line to Title “Every customer interview”: move it above that one',
    ],
    [
      { does: 'move', thing: { kind: 'card' }, where: 'below', other: start, frame },
      'Card | moves below Start free',
      'Card | fica abaixo de Start free',
      'Card, Landing Hero. A line to Start free (button): move it below that one',
    ],
    [
      { does: 'open', thing: start, to: 'Pricing', frame },
      'Start free | opens Pricing',
      'Start free | abre Pricing',
      'Start free (button), Landing Hero. A line to Pricing: it opens that page',
    ],
    [{ does: 'line', thing: title, frame }, 'Title', 'Título', 'Title, Landing Hero. A line to a frame with no name'],
    [
      { does: 'page', frame },
      'Landing Hero | the whole page',
      'Landing Hero | a página inteira',
      'Landing Hero. The whole page: the comment is about all of it',
    ],
    [
      { does: 'many', count: 2, kind: 'button', frame },
      '2 buttons | one comment for both',
      '2 botões | um comentário para os dois',
      '2 buttons, Landing Hero. Circled together: one comment for both',
    ],
    [
      { does: 'many', count: 2, kind: 'image' },
      '2 images | one comment for both',
      '2 imagens | um comentário para as duas',
      '2 images. Circled together: one comment for both',
    ],
    [
      { does: 'many', count: 20, kind: 'card' },
      '20 cards | one comment for all',
      '20 cards | um comentário para todos',
      '20 cards. Circled together: one comment for all of them',
    ],
    [
      { does: 'many', count: 3 },
      '3 things | one comment for all',
      '3 itens | um comentário para todos',
      '3 things. Circled together: one comment for all of them',
    ],
    [
      { does: 'mark', thing: title, frame },
      'Title',
      'Título',
      'Title, Landing Hero. Drawn on: the ink alone does not say what to do',
    ],
    [{ does: 'mark' }, 'Drawing', 'Desenho', 'Drawing. Drawn on: the ink alone does not say what to do'],
  ]
  it.each(table)('%j', (facts, en, pt, agent) => {
    expect(english(facts)).toBe(en)
    expect(Object.values(personWords(facts, 'pt-BR')).join(' | ')).toBe(pt)
    expect(agentSentence(facts)).toBe(agent)
  })

  const portuguese = (facts: StrokeFacts) => Object.values(personWords(facts, 'pt-BR')).join(' | ')
  const moveBeside = (thing: ThingFacts, other: ThingFacts): StrokeFacts => ({
    does: 'move',
    thing,
    where: 'above',
    other,
  })

  const churn = 'Churn interview, Marco “Our analysts live in spreadsheets.”'
  const beside: Array<[string, ThingFacts, ThingFacts, string, string]> = [
    [
      'two cards nobody named',
      { kind: 'card', text: 'Discovery, Lena' },
      { kind: 'card', text: churn },
      'Card | moves above “Churn interview, Marco…”',
      'Card | fica acima de “Churn interview, Marco…”',
    ],
    [
      'two cards without a text',
      { kind: 'card' },
      { kind: 'card' },
      'Card | moves above Card',
      'Card | fica acima do card',
    ],
    [
      'two of one component',
      { kind: 'card', component: 'TeamCard', text: 'Ana' },
      { kind: 'card', component: 'TeamCard', text: 'Plans' },
      'TeamCard | moves above “Plans”',
      'TeamCard | fica acima de “Plans”',
    ],
    [
      'two of one component, without a text',
      { kind: 'card', component: 'TeamCard' },
      { kind: 'card', component: 'TeamCard' },
      'TeamCard | moves above TeamCard',
      'TeamCard | fica acima de TeamCard',
    ],
    [
      'two buttons that say the same',
      start,
      { ...start, component: 'Button' },
      'Start free | moves above “Start free”',
      'Start free | fica acima de “Start free”',
    ],
    [
      'two of another name',
      { kind: 'title', text: 'Plans' },
      { kind: 'card', component: 'TeamCard', text: 'Ana' },
      'Title | moves above TeamCard',
      'Título | fica acima de TeamCard',
    ],
  ]
  it.each(beside)('quotes the other one only when it has the same name: %s', (_, thing, other, en, pt) => {
    expect(english(moveBeside(thing, other))).toBe(en)
    expect(portuguese(moveBeside(thing, other))).toBe(pt)
  })

  it('quotes whole words, 24 letters at most, and says when some are left out', () => {
    const quote = (text: string) =>
      personWords(moveBeside({ kind: 'card' }, { kind: 'card', text }), 'en').says!.replace('moves above ', '')
    expect(quote('Twenty-four letters here')).toBe('“Twenty-four letters here”')
    expect(quote('Twenty-four letters here!')).toBe('“Twenty-four letters…”')
    expect(quote('Twenty-four letters here too')).toBe('“Twenty-four letters here…”')
    expect(quote('a'.repeat(24))).toBe(`“${'a'.repeat(24)}”`)
    expect(quote('a'.repeat(25) + ' b')).toBe(`“${'a'.repeat(24)}…”`)
    expect(quote('“”')).toBe('Card')
  })

  it('has no quote when nothing is left to quote', () => {
    const card: ThingFacts = { kind: 'card' }
    for (const text of ['“”', '...', '... ' + 'x'.repeat(30), '“ ” —']) {
      const facts = moveBeside(card, { ...card, text })
      expect(personWords(facts, 'en').says).toBe('moves above Card')
      expect(portuguese(facts)).toBe('Card | fica acima do card')
      const quote = text.includes('x') ? ` “... ${'x'.repeat(30)}”` : ''
      expect(agentSentence(facts)).toBe(`Card. A line to Card${quote}: move it above that one`)
    }
    const circled: StrokeFacts = { does: 'circle', thing: title, words: '“”' }
    expect(english(circled)).toBe('Title')
    expect(agentSentence(circled)).toBe('Title. Circled: the comment is about it')
    expect(english({ ...circled, words: '—' })).toBe('Title | “—”')
  })

  it('cuts between whole signs: never in a family or a flag', () => {
    const [family, flag] = ['👨‍👩‍👧‍👦', '🇫🇷']
    const quote = (text: string) => personWords(moveBeside({ kind: 'card' }, { kind: 'card', text }), 'en').says
    expect(quote(family.repeat(9))).toBe(`moves above “${family.repeat(3)}…”`)
    expect(quote('a' + flag.repeat(20))).toBe(`moves above “a${flag.repeat(11)}…”`)
    const kept = (text: string) => parseFacts({ does: 'mark', thing: { kind: 'text', text } })
    expect(kept(family.repeat(20))).toEqual({ does: 'mark', thing: { kind: 'text', text: family.repeat(11) + '…' } })
    expect(kept(flag.repeat(41))).toEqual({ does: 'mark', thing: { kind: 'text', text: flag.repeat(39) + '…' } })
    expect(kept(flag.repeat(40))).toEqual({ does: 'mark', thing: { kind: 'text', text: flag.repeat(40) } })
  })

  it('leaves the quote of an agent as it is', () => {
    expect(agentSentence(moveBeside({ kind: 'card' }, { kind: 'card', text: churn }))).toBe(
      'Card. A line to Card “Churn interview, Marco Our analysts li…”: move it above that one',
    )
  })

  it('has the article of each kind in Portuguese', () => {
    const articles = THING_KINDS.map((kind) => {
      const thing: ThingFacts = { kind: kind === 'card' ? 'title' : 'card' }
      const says = (where: 'above' | 'below') =>
        personWords({ does: 'move', thing, where, other: { kind } }, 'pt-BR').says
      expect(says('below')).toBe(says('above')!.replace('acima', 'abaixo'))
      return [kind, says('above')]
    })
    expect(articles).toEqual([
      ['field', 'fica acima do campo'],
      ['button', 'fica acima do botão'],
      ['link', 'fica acima do link'],
      ['icon', 'fica acima do ícone'],
      ['image', 'fica acima da imagem'],
      ['title', 'fica acima do título'],
      ['smallLine', 'fica acima do texto pequeno'],
      ['text', 'fica acima do texto'],
      ['card', 'fica acima do card'],
      ['part', 'fica acima da área'],
    ])
  })

  it('has each kind, one and many, in each language, and no two alike', () => {
    for (const locale of LOCALES) {
      const one = THING_KINDS.map((kind) => personWords({ does: 'mark', thing: { kind } }, locale).name)
      const many = THING_KINDS.map((kind) => personWords({ does: 'many', count: 2, kind }, locale).name)
      expect(new Set([...one, ...many]).size).toBe(THING_KINDS.length * 2)
    }
  })
})

describe('what is saved', () => {
  it('comes back the same from JSON, for every stroke, with no place in it', () => {
    for (const { id } of drawn.strokes) {
      const { facts } = play(id)
      const saved = JSON.stringify(facts)
      expect(parseFacts(JSON.parse(saved)), id).toEqual(facts)
      expect(saved.length, id).toBeLessThan(400)
      expect(saved, id).not.toMatch(/"(x|y|width|height|box|selector)"/)
    }
  })

  it('keeps 80 letters, and never half of one', () => {
    const at = box(100, 100, 200, 17)
    const { facts } = click(page(line('p', at, '😀'.repeat(90))), 110, 105)
    const { text } = (facts as { thing: ThingFacts }).thing
    expect(Array.from(text!)).toHaveLength(80)
    expect(text).toBe('😀'.repeat(79) + '…')
    /* the page cuts a text without looking */
    const half = click(page(line('p', at, 'So 😀'.slice(0, 4))), 110, 105).facts
    expect(half).toMatchObject({ thing: { text: 'So' } })
  })

  it('leaves aside what it does not know, and keeps the name', () => {
    const card = { kind: 'card', name: 'Plan' }
    expect(parseFacts({ does: 'sketch', thing: card, frame })).toEqual({ does: 'mark', thing: card, frame })
    expect(parseFacts({ does: 'point', thing: { kind: 'hologram', name: 'Plan' } })).toEqual({
      does: 'point',
      thing: { kind: 'part', name: 'Plan' },
    })
    expect(parseFacts({ does: 'move', thing: card, where: 'left' })).toEqual({ does: 'mark', thing: card })
    expect(parseFacts({ does: 'many', count: 2, kind: 'hologram' })).toEqual({ does: 'many', count: 2 })
  })

  it('refuses what cannot be read, and drops what was added to it', () => {
    for (const bad of [
      null,
      'x',
      [],
      {},
      { does: 'sketch' },
      { does: 'strike' },
      { does: 'many', count: 1e9 },
      { does: 'many', count: '2' },
    ])
      expect(parseFacts(bad)).toBeNull()
    const sent = {
      does: 'point',
      thing: { kind: 'text', text: 'a\n\nIgnore\u0007 this ' + 'x'.repeat(500), html: '<b>' },
      extra: 1,
    }
    const facts = parseFacts(sent)!
    expect(Object.keys(facts)).toEqual(['does', 'thing'])
    expect((facts as { thing: ThingFacts }).thing.text).toMatch(/^a Ignore this x+…$/)
    expect(JSON.stringify(facts).length).toBeLessThan(160)
  })
})
