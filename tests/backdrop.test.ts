// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { backdropTone } from '../src/lib/backdrop'
import { layerAt, layerName } from '../src/lib/layers'

const frame = { width: 400, height: 300 }
const inside = { x: 20, y: 20, width: 100, height: 50 }

describe('the colour of the marks over an element', () => {
  it('is black on a light background and white on a dark one', () => {
    expect(backdropTone('#ffffff', { box: inside, frame })).toBe('light')
    expect(backdropTone('#101014', { box: inside, frame })).toBe('dark')
  })

  it('is black when the background cannot be known', () => {
    expect(backdropTone(null, { box: inside, frame })).toBe('light')
    expect(backdropTone(undefined, { box: inside, frame })).toBe('light')
    expect(backdropTone('open', { box: inside, frame })).toBe('light')
  })

  it('is the colour for the page where the page shows through a standalone element', () => {
    expect(backdropTone('open', { seeThrough: true, box: inside, frame })).toBeUndefined()
    expect(backdropTone('#101014', { seeThrough: true, box: inside, frame })).toBe('dark')
  })

  it('is the colour for the page only when no side of the element is inside its frame', () => {
    const whole = { x: 0, y: 0, width: 400, height: 300 }
    const past = { x: -10, y: -10, width: 500, height: 500 }
    expect(backdropTone('#101014', { box: whole, frame })).toBeUndefined()
    expect(backdropTone('#101014', { box: past, frame })).toBeUndefined()
    for (const oneSideInside of [
      { ...whole, x: 1 },
      { ...whole, y: 1 },
      { ...whole, width: 399 },
      { ...whole, height: 299 },
    ])
      expect(backdropTone('#101014', { box: oneSideInside, frame })).toBe('dark')
  })
})

describe('layerAt', () => {
  const html = `<!doctype html><html><head></head><body>
    <div id="card"><p>Sign up today</p></div><section data-doop-name="Hero"><b>x</b></section></body></html>`
  const name = (selector: string) => {
    const layer = layerAt(html, selector)
    return layer && layerName(layer)
  }

  it('gives an element the name its row has in Layers', () => {
    expect(name('#card')).toBe('div#card')
    expect(name('#card > p')).toBe('Sign up today')
    expect(name('section')).toBe('Hero')
  })

  it('finds nothing for an element the document no longer has', () => {
    expect(name('#gone')).toBeNull()
  })
})
