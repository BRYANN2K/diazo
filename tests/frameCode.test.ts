import { describe, expect, it } from 'vitest'
import { cutHtml, findThings, MAX_CODE } from '../server/frameCode.ts'
import type { Frame } from '../shared/types.ts'

const frame = (html: string): Frame => ({
  id: 'f1',
  canvasId: 'none',
  name: 'Home',
  html,
  x: 0,
  y: 0,
  width: 400,
  height: 300,
  createdAt: 0,
  updatedAt: 0,
  updatedBy: 'ann',
})

describe('the code a comment is about', () => {
  it('is found by its id, then by an old path that still leads to the same thing', () => {
    const html =
      '<body>\n<main>\n<p>Free</p>\n<p data-doop-id="price1" data-doop-name="Price">12 €</p>\n<div class="card big"><b>x</b></div></main></body>'
    const [byId, atPath, moved, gone] = findThings(frame(html), [
      { elementId: 'price1' },
      { selector: 'main > p', tag: 'P', text: 'FREE' },
      { selector: 'main > p', tag: 'p', text: '99 €' },
      { elementId: 'gone01', selector: 'main > p' },
    ])
    expect(byId).toMatchObject({ given: 'Price', isText: true, text: '12 €' })
    expect(byId!.code).toMatchObject({ line: 4, isInstance: false, times: 1 })
    expect(byId!.code!.html).toBe('<p data-doop-id="price1" data-doop-name="Price">12 €</p>')
    expect(atPath!.code).toMatchObject({ line: 3, html: '<p>Free</p>' })
    /* another thing stands there now: no wrong code */
    expect([moved, gone]).toEqual([undefined, undefined])
    expect(findThings(frame(html), [{ selector: 'main > div' }])[0]).toMatchObject({ path: 'div.card', isText: false })
  })

  it('counts how often the same piece is there', () => {
    const html = '<body><p>Same</p><p>Same</p></body>'
    expect(findThings(frame(html), [{ selector: 'p' }])[0]!.code!.times).toBe(2)
  })

  it.each([
    [
      'a tag',
      `<p>${'x'.repeat(MAX_CODE - 10)}</p><img alt="a > b" src="y.png">`,
      `<p>${'x'.repeat(MAX_CODE - 10)}</p>`,
    ],
    [
      'an attribute',
      `<p>${'x'.repeat(MAX_CODE - 20)}</p><a title='${'>'.repeat(50)}'>`,
      `<p>${'x'.repeat(MAX_CODE - 20)}</p>`,
    ],
    ['a comment', `${'x'.repeat(MAX_CODE - 8)}<!-- <b> -->`, 'x'.repeat(MAX_CODE - 8)],
    ['an entity', `${'x'.repeat(MAX_CODE - 2)}&nbsp;`, 'x'.repeat(MAX_CODE - 2)],
    ['a letter of two halves', `${'x'.repeat(MAX_CODE - 1)}😀`, 'x'.repeat(MAX_CODE - 1)],
    ['a first tag that is longer than all of it', `<p title="${'x'.repeat(MAX_CODE)}">Hi</p>`, ''],
  ])('is not cut in the middle of %s', (_, html, kept) => {
    expect(cutHtml(html)).toBe(kept)
  })

  it('stays whole up to the limit', () => {
    const html = `<p>${'x'.repeat(MAX_CODE - 7)}</p>`
    expect(cutHtml(html)).toBe(html)
  })
})
