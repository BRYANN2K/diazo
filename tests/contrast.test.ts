import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * The contrast list of docs/design/interface.md ("Contrast"), in both themes.
 * The values are read from src/styles.css, so a colour changed there is checked
 * here: a pair under 4.5:1 fails.
 */

const TEXT_MINIMUM = 4.5
/** a glyph, a dot, the thumb of a switch */
const MARK_MINIMUM = 3

type Tokens = ReadonlyMap<string, string>
type Rgb = readonly [number, number, number]

const css = readFileSync('src/styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** The custom properties of the top-level rules that name this selector. */
function tokensOf(selector: string): Tokens {
  const rules = [...css.matchAll(/\n((?::root|\.dark)(?:,\s*(?::root|\.dark))*) \{([\s\S]*?)\n\}/g)].filter(
    ([, list]) => list!.split(/,\s*/).includes(selector),
  )
  if (rules.length === 0) throw new Error(`src/styles.css has no ${selector} rule`)
  return new Map(
    rules.flatMap(([, , body = '']) =>
      [...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name = '', value = '']): [string, string] => [
        name,
        value.trim(),
      ]),
    ),
  )
}

/** A token's value once its `var()`s are followed. */
function resolve(tokens: Tokens, name: string): string {
  const value = tokens.get(name)
  if (value === undefined) throw new Error(`src/styles.css does not set ${name}`)
  const alias = /^var\((--[\w-]+)\)$/.exec(value)?.[1]
  return alias ? resolve(tokens, alias) : value
}

/** A colour and how much of it there is. */
function read(tokens: Tokens, name: string): { colour: Rgb; alpha: number } {
  const value = resolve(tokens, name)
  const hex = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(value)?.slice(1)
  if (hex) return { colour: hex.map((channel) => parseInt(channel, 16)) as unknown as Rgb, alpha: 1 }
  const rgba = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(value)?.slice(1).map(Number)
  if (!rgba) throw new Error(`${name} is neither #rrggbb nor rgba(): ${value}`)
  const [r, g, b, alpha] = rgba as [number, number, number, number]
  return { colour: [r, g, b], alpha }
}

/** The colour of a token, laid over the ones written after it: `--fill --paper`. */
function paint(tokens: Tokens, layers: string): Rgb {
  const [top = '', ...below] = layers.split(' ')
  const { colour, alpha } = read(tokens, top)
  if (alpha === 1) return colour
  if (below.length === 0) throw new Error(`${top} lets through what is behind it: say what that is`)
  const under = paint(tokens, below.join(' '))
  return colour.map((channel, i) => channel * alpha + under[i]! * (1 - alpha)) as unknown as Rgb
}

function luminance(colour: Rgb): number {
  const [r, g, b] = colour.map((channel) => {
    const c = channel / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: Rgb, b: Rgb): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number]
  return (high + 0.05) / (low + 0.05)
}

/** The words, then what is behind them. */
const WORDS: [words: string[], behind: string[]][] = [
  [
    ['--ink'],
    ['--paper', '--ground'].flatMap((under) => [under, `--fill ${under}`, `--fill-2 ${under}`, `--fill-3 ${under}`]),
  ],
  /* not on fill 3, nor on fill 2 over the ground: words there are ink */
  [
    ['--ink-2', '--ink-3', '--ink-ghost'],
    ['--paper', '--ground', '--fill --paper', '--fill-2 --paper'],
  ],
  [['--danger'], ['--paper', '--ground', '--danger-wash --paper']],
  [['--on-ink'], ['--ink', '--danger']],
  [['--on-mark'], ['--you', '--life', '--others']],
  [['--on-review'], ['--fix', '--keep', '--idea']],
  /* the names Abyss gave: each still resolves to a role that can be read */
  [
    ['--ink-soft', '--ink-faint', '--action-ink', '--ok', '--life-ink', '--agent-ink', '--caution-ink', '--accent-ink'],
    ['--ground', '--paper', '--surface', '--glass', '--glass-strong'],
  ],
  [['--on-action'], ['--action', '--action-hover']],
  [['--code-ink'], ['--code']],
  [['--on-overlay'], ['--overlay-tag']],
  [['--on-trace'], ['--trace']],
  [['--on-tag'], ['--tag']],
]

/** A mark, then what is behind it. */
const MARKS: [mark: string, behind: string][] = [
  ['--on-ink', '--ink'],
  ['--thumb', '--fill-3 --paper'],
  ['--ink', '--fill-2 --paper'],
  /* the shape of a status: over the canvas and on a row of Layers, at rest or under the
     pointer. The row that is picked is below */
  ...['--ink', '--ink-3', '--fix'].flatMap((mark) =>
    ['--ground', '--paper', '--fill --paper'].map((behind): [string, string] => [mark, behind]),
  ),
  ['--ink-3', '--fill-2 --paper'],
]

const light = tokensOf(':root')
const THEMES: [string, Tokens][] = [
  ['light', light],
  ['dark', new Map([...light, ...tokensOf('.dark')])],
]

it('measures as WCAG does', () => {
  expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5)
  expect(contrast([118, 118, 118], [255, 255, 255])).toBeCloseTo(4.54, 2)
})

describe.each(THEMES)('the %s theme', (_theme, tokens) => {
  const ratioOf = (over: string, behind: string) => contrast(paint(tokens, over), paint(tokens, behind))

  it.each(WORDS.flatMap(([words, behind]) => words.map((word): [string, string[]] => [word, behind])))(
    'words in %s hold 4.5:1',
    (word, behind) => {
      const under = behind.map((on) => ({ on, ratio: ratioOf(word, on) })).filter(({ ratio }) => ratio < TEXT_MINIMUM)
      expect(under).toEqual([])
    },
  )

  it.each(MARKS)('a mark in %s holds 3:1 on %s', (mark, behind) => {
    expect(ratioOf(mark, behind)).toBeGreaterThanOrEqual(MARK_MINIMUM)
  })
})

it.each(THEMES)(
  'keeps the disc of "Changes requested" at 3:1 on the picked row of Layers, in the %s theme',
  (theme, tokens) => {
    const [, rule = ''] =
      /\n\.dark \[role='treeitem'\]\[aria-selected='true'\] \[data-row-status\] \{([^}]*)\}/.exec(css) ?? []
    const [, own] = /--fix: var\((--[\w-]+)\);/.exec(rule) ?? []
    const disc = theme === 'dark' && own ? own : '--fix'
    expect(contrast(paint(tokens, disc), paint(tokens, '--fill-2 --paper'))).toBeGreaterThanOrEqual(MARK_MINIMUM)
  },
)

it('keeps the colours of who is there, and of a review, the same in both themes', () => {
  const dark = tokensOf('.dark')
  const same = ['--you', '--life', '--others', '--on-mark', '--fix', '--keep', '--idea', '--on-review']
  expect(same.filter((name) => dark.has(name))).toEqual([])
})
