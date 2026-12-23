// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { changeWords, frameChange } from '../src/lib/frameChange'
import { type Locale, type Translate, translateIn } from '../src/lib/i18n'

const side = (html: string, width = 1280, height = 800) => ({ html, width, height })
const translator =
  (locale: Locale): Translate =>
  (key, ...vars) =>
    translateIn(locale, key, vars[0])
const t = translator('en')
const said = (before: string, after: string) => changeWords(frameChange(side(before), side(after)), t)

const PRICING = `<style>.a{color:red}</style><main><h1>Simple pricing</h1><p>Start free, pay when it <b>works</b>.</p>
<div class="card"><h2>Team</h2><span>$49</span><button>Choose Team</button></div></main>`

describe('what changed in a frame, told from its html', () => {
  it('names the words that came', () => {
    const after = PRICING.replace('<div class="card">', '<div><button>Monthly</button><button>Yearly</button></div>$&')
    expect(frameChange(side(PRICING), side(after))).toEqual({
      of: 'words',
      added: ['Monthly', 'Yearly'],
      removed: [],
    })
    expect(said(PRICING, after)).toBe('Adds “Monthly” and “Yearly”')
  })

  it('names the words that went, and those said differently', () => {
    expect(said(PRICING, PRICING.replace('<button>Choose Team</button>', ''))).toBe('Removes “Choose Team”')
    expect(said(PRICING, PRICING.replace('$49', '$39'))).toBe('Now says “$39”')
  })

  it('counts what it does not quote', () => {
    const after = PRICING.replace('</main>', '<p>One</p><p>Two</p><p>Three</p></main>')
    expect(said(PRICING, after)).toBe('Adds “One” and 2 more')
  })

  it('takes a line with a bold word in it as one, and says it whole', () => {
    expect(said(PRICING, PRICING.replace('works', 'grows'))).toBe('Now says “Start free, pay when it grows.”')
  })

  it('keeps apart what stands apart in one element', () => {
    const before = '<a><span>Old</span></a>'
    expect(said(before, '<a>Read<div>the guide</div></a>')).toBe('Now says “Read the guide”')
  })

  it('cuts a long text at a word', () => {
    const long = 'Every plan comes with unlimited frames, unlimited viewers and a history that goes back a year'
    expect(said('<p>A</p>', `<p>A</p><p>${long}</p>`)).toBe('Adds “Every plan comes with unlimited frames…”')
  })

  it('says a word that was there once more', () => {
    expect(said('<p>Go</p>', '<p>Go</p><p>Go</p>')).toBe('Adds “Go”')
  })

  it('reads what a field shows', () => {
    const field = (attrs: string) => `<label>Email</label><input ${attrs}>`
    expect(said(field('placeholder="you@studio.com"'), field('placeholder="name@company.com"'))).toBe(
      'Now says “name@company.com”',
    )
    expect(said(field('type="hidden" value="a1"'), field('type="hidden" value="b2"'))).toBe('New look')
  })

  it('leaves out what nobody reads', () => {
    const quiet = (n: number) =>
      `<style>p{margin:${n}px}</style><p>Hello</p><script>go(${n})</script><title>T${n}</title>` +
      `<p hidden>secret ${n}</p><div aria-hidden="true">decor ${n}</div><svg><title>icon ${n}</title></svg>`
    expect(said(quiet(1), quiet(2))).toBe('New look')
  })

  it('does not quote a picture made of characters', () => {
    const art = (rows: string) => `<h1>Sign in</h1><pre>${rows}</pre>`
    expect(said(art('.:-=+*#%@ .:-=+'), art('@%#*+=-:. a@%#*'))).toBe('New look')
  })

  it('says the size when only that changed, and nothing when nothing did', () => {
    expect(changeWords(frameChange(side('<p>A</p>'), side('<p>A</p>', 390, 844.4)), t)).toBe('Now 390 × 844')
    expect(said('<p>A</p>', '<p>A</p>')).toBe('Same as before')
  })

  it('has a word for a frame without any', () => {
    expect(said('<div style="background:#111"></div>', '<div style="background:#eee"></div>')).toBe('New look')
  })

  it('says it in Portuguese too', () => {
    const change = frameChange(side('<p>A</p>'), side('<p>A</p><p>B</p><p>C</p><p>D</p>'))
    expect(changeWords(change, translator('pt-BR'))).toBe('Adiciona “B” e mais 2')
  })
})
