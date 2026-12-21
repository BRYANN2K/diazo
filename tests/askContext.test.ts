import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Canvas, Frame } from '../shared/types.ts'

/* What an ask points at (server/askContext.ts), against the real store: how
   an element is named, and how the agent reads each target as the canvas is
   when the work starts. The refusals and the round trip over HTTP are in
   tests/askContextHttp.test.ts. */

vi.mock('../server/db/persist.ts', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return Object.fromEntries(
    Object.entries(actual).map(([key, value]) => [key, typeof value === 'function' ? async () => undefined : value]),
  )
})

const actions = await import('../server/actions.ts')
const { store } = await import('../server/store.ts')
const { AskContextError, checkAskContext, contextLines, contextPage } = await import('../server/askContext.ts')

const Ann = { name: 'Ann', kind: 'user', color: '#000' } as const
const HTML = `<!doctype html><html><body><main>
  <section data-doop-name="Pricing table"><p>Three plans</p></section>
  <a id="cta" class="button primary"><b>Start</b></a>
  <div class="card wide"><p>One</p></div>
  <button>Get started</button>
</main></body></html>`

let canvas: Canvas
let hero: Frame

beforeEach(() => {
  actions.wire(
    () => {},
    () => {},
  )
  const { id } = store.createCanvas('asks', 'ann')
  hero = actions.createFrame(id, { name: 'Hero', html: HTML, width: 800, height: 600 }, Ann)!
  canvas = store.getCanvas(id)!
})

const pointAt = (selector: string) => checkAskContext(canvas, { element: { frameId: hero.id, selector } })!

describe('an element', () => {
  it.each([
    ['its layer name', 'main > section', 'Pricing table'],
    ['its text', 'main > button', 'Get started'],
    ['its tag and id', 'main > a', 'a#cta'],
    ['its tag and first class', 'main > div', 'div.card'],
    ['the end of its path when a script made it', '#app > canvas:nth-of-type(2)', 'canvas:nth-of-type(2)'],
  ])('goes by %s', (_, selector, label) => {
    expect(pointAt(selector)).toEqual({ element: { frameId: hero.id, selector, label } })
  })

  it('is read as it is when the work starts, or said to be gone', () => {
    const context = pointAt('main > button')
    expect(contextLines(canvas.id, context).join()).toContain('its HTML: <button>Get started</button>')
    actions.updateFrame(hero.id, { html: HTML.replace('<button>Get started</button>', '') }, Ann)
    expect(contextLines(canvas.id, context).join()).toContain("it is not in the frame's saved HTML")
  })
})

describe('frames and pages', () => {
  it('are told by name, size and page, and one deleted since says so', () => {
    const context = checkAskContext(canvas, { frames: [hero.id, hero.id] })!
    expect(context).toEqual({ frames: [{ id: hero.id, name: 'Hero' }] })
    expect(contextLines(canvas.id, context)).toEqual([
      expect.stringMatching(new RegExp(`^frame ${hero.id} \\("Hero", 800×600, page ".+"\\)$`)),
    ])
    expect(contextPage(canvas.id, context)).toBeTruthy()
    actions.deleteFrame(hero.id, Ann)
    expect(contextLines(canvas.id, context)).toEqual([`frame ${hero.id} ("Hero"), deleted since`])
    expect(contextPage(canvas.id, context)).toBeUndefined()
  })

  it('point at nothing when the lists are empty', () => {
    expect(checkAskContext(canvas, undefined)).toBeUndefined()
    expect(checkAskContext(canvas, { frames: [], pages: [] })).toBeUndefined()
  })

  it('are capped, and a list is a list of ids', () => {
    const many = Array.from({ length: 13 }, (_, i) => `f${i}`)
    expect(() => checkAskContext(canvas, { frames: many })).toThrow('an ask carries at most 12 frames')
    expect(() => checkAskContext(canvas, { frames: 'hero' })).toThrow(AskContextError)
    expect(() => checkAskContext(canvas, { frames: [{ id: hero.id }] })).toThrow(AskContextError)
    expect(() => checkAskContext(canvas, { element: { frameId: hero.id } })).toThrow('a frame and a selector')
  })
})
