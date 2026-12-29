// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import type { Frame } from '../shared/types'
import { clickedOn, frameThings } from '../src/lib/frameThings'

/* The document of a frame is not ours: what it says of its things is read field by
   field, and nothing it says can stop one from commenting. */

const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })
const frame = { id: 'f', name: 'Landing', x: 900, y: 40, width: 400, height: 300, html: '<body></body>' } as Frame
const thing = (tag: string, parent: number, at: ReturnType<typeof box>, extra: object = {}) => ({
  ...{ tag, parent, box: at, selector: tag, text: '' },
  ...extra,
})
const page = thing('body', -1, box(0, 0, 400, 300))
const button = thing('button', 0, box(20, 20, 100, 40), {
  ...{ text: 'Start free', elementId: 'cta000', snippet: '<button>', drawn: true, holds: 1 },
})
const label = thing('span', 1, box(40, 30, 60, 18), {
  ...{ text: 'Start free', inline: true, lines: [box(40, 30, 60, 18)] },
})
const hit = { selector: 'span', snippet: '<span>', rect: box(40, 30, 60, 18) }
const about = { at: { x: 50, y: 38 }, things: [page, button, label] }

describe('what a frame says of its things', () => {
  it('is refused as a whole when one of them cannot be read', () => {
    expect(frameThings([page, button])).toHaveLength(2)
    for (const odd of [null, 'body', { ...page, box: { x: 0 } }, { ...page, selector: 3 }, { ...page, tag: undefined }])
      expect(frameThings([page, odd])).toBeNull()
    expect(frameThings({ length: 1 })).toBeNull()
  })

  it('loses the fields that are not what they should be', () => {
    const [read] = frameThings([{ ...page, text: 4, fontSize: 'big', lines: [box(0, 0, 1, 1), 'x'], words: {} }])!
    expect(read).toMatchObject({ text: '', lines: [box(0, 0, 1, 1)] })
    expect(read!.fontSize ?? read!.words).toBeUndefined()
  })
})

describe('a click', () => {
  it('is on the button, not on its label', () => {
    const { thing: found, targets } = clickedOn(frame, { ...hit, about })
    expect(found).toEqual({ selector: 'button', elementId: 'cta000', snippet: '<button>', origin: { x: 20, y: 20 } })
    expect(targets[0]).toMatchObject({ frameId: 'f', elementId: 'cta000', tag: 'button', relation: 'points' })
    expect(targets[0]!.facts).toMatchObject({ does: 'point', frame: 'Landing' })
  })

  it('says the path beside the id, since several may have it', () => {
    const on = (elementId: string) =>
      clickedOn(frame, { ...hit, about: { ...about, things: [page, { ...button, elementId }, label] } }).targets[0]
    expect(on('hero-title')).toMatchObject({ elementId: 'hero-title', selector: 'button' })
    expect(on('cta000')).toMatchObject({ elementId: 'cta000', selector: 'button' })
  })

  it('says that others have the id, which only the document knows', () => {
    const on = (more: object) =>
      clickedOn(frame, { ...hit, about: { ...about, things: [page, { ...button, ...more }, label] } }).targets[0]
    expect(on({ sharesId: true })).toMatchObject({ idWas: 'shared' })
    expect(on({})).not.toHaveProperty('idWas')
    expect(on({ sharesId: true, alike: 2 })).toMatchObject({ idWas: 'shared', alike: 2 })
  })

  it('is on the whole page beside everything', () => {
    const { thing: found, targets } = clickedOn(frame, null)
    expect(found).toBeUndefined()
    expect(targets).toEqual([
      {
        ...{ frameId: 'f', kind: 'element', relation: 'points', selector: 'body', tag: 'body' },
        ...{ bbox: box(0, 0, 400, 300), facts: { does: 'page', frame: 'Landing' } },
      },
    ])
  })

  it('stays on what was hit, without facts, when the rest of the answer is nonsense', () => {
    for (const nonsense of [undefined, 7, { at: about.at }, { ...about, things: [null] }, { ...about, at: { x: 'a' } }])
      expect(clickedOn(frame, { ...hit, about: nonsense })).toEqual({
        thing: { selector: 'span', snippet: '<span>', origin: { x: 40, y: 30 } },
        targets: [],
      })
  })
})
