import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * Text holds 4.5:1 in both themes (docs/design/interface.md, rule 8). The
 * values are read from src/styles.css, so a colour changed there is checked
 * here. `--ink-ghost`, the grey of a placeholder, is under it today and waits
 * for DIA-86.
 */

const MINIMUM = 4.5
const TEXT = ['--ink', '--ink-2', '--ink-3', '--danger', '--ok', '--life-ink', '--action-ink', '--caution-ink']
/* the ground, a page, a card, then what the chrome is painted with: `glass`
   the bar and the side panels, `glass-strong` the menus and the dialogs */
const BEHIND = ['--ground', '--paper', '--surface', '--glass', '--glass-strong']

type Tokens = ReadonlyMap<string, string>
type Rgb = readonly [number, number, number]

const css = readFileSync('src/styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** The custom properties a top-level rule sets. */
function tokensOf(selector: string): Tokens {
  const start = css.indexOf(`\n${selector} {`)
  if (start < 0) throw new Error(`src/styles.css has no ${selector} rule`)
  const body = css.slice(start, css.indexOf('\n}', start))
  return new Map([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name = '', value = '']) => [name, value.trim()]))
}

/** A token's value once its `var()`s are followed. */
function resolve(tokens: Tokens, name: string): string {
  const value = tokens.get(name)
  if (value === undefined) throw new Error(`src/styles.css does not set ${name}`)
  const alias = /^var\((--[\w-]+)\)$/.exec(value)?.[1]
  return alias ? resolve(tokens, alias) : value
}

/** An opaque colour: a text or a surface that lets something through has no contrast of its own. */
function opaque(tokens: Tokens, name: string): Rgb {
  const value = resolve(tokens, name)
  const [, r, g, b] = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(value) ?? []
  if (!r || !g || !b) throw new Error(`${name} is not an opaque #rrggbb colour: ${value}`)
  return [parseInt(r, 16), parseInt(g, 16), parseInt(b, 16)]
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

const light = tokensOf(':root')
const THEMES: [string, Tokens][] = [
  ['light', light],
  ['dark', new Map([...light, ...tokensOf('.dark')])],
]

it('measures as WCAG does', () => {
  expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5)
  expect(contrast([118, 118, 118], [255, 255, 255])).toBeCloseTo(4.54, 2)
})

describe.each(THEMES)('text in the %s theme', (_theme, tokens) => {
  it.each(TEXT)('%s holds 4.5:1 on every surface', (text) => {
    const under = BEHIND.map((behind) => ({
      behind,
      ratio: contrast(opaque(tokens, text), opaque(tokens, behind)),
    })).filter(({ ratio }) => ratio < MINIMUM)
    expect(under).toEqual([])
  })
})
