import { setImmediate as nextTurn } from 'node:timers/promises'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../server/db/persist.ts', () => ({
  saveCanvas: () => {},
  saveFrame: () => {},
  saveActivity: () => {},
  saveFrameVersion: () => {},
  saveTask: () => {},
  deleteCanvas: () => {},
  deleteFrame: () => {},
  frameWritePending: () => false,
}))

import { searchCandidates } from '../server/componentActions.ts'
import { htmlLoaded } from '../server/frameHtml.ts'
import { store } from '../server/store.ts'
import type { Frame } from '../shared/types.ts'

/**
 * "Find repeated designs" reads a canvas one frame a turn (DIA-124): the answer
 * is the one it gave in one go, about the canvas as it is when the answer leaves.
 * The time it leaves to others is in componentSpreadHttp.test.ts.
 */

const LINK = '<a class="link big"><i>+</i><b>More</b></a>'
const card = (title: string, button = '') =>
  `<div class="card"><h3>${title}</h3><p>Words <b>in</b> it</p>${button}<style>.x{}</style></div>`
const page = (body: string) =>
  `<!doctype html><html><head><title>t</title><style>.card{color:red}</style></head><body>${body}</body></html>`
/** What a search has to get right: a block in a bigger one, classes in another order, ties, icons, what is linked already. */
const PAGES: [string, string][] = [
  ['Plans', page(`<main>${card('Basic', LINK)}${card('Pro', LINK)}<svg><g><path/><path/></g></svg></main>`)],
  ['Home', page(`<h1>Hi</h1>${LINK}<a class="big link"><i>-</i><b>Less</b></a><ul><li>One</li><li>Two</li></ul>`)],
  [
    'Linked',
    page(`<div class="card" data-doop-instance="x"><h3>No</h3>${LINK}</div><section>${card('Team', LINK)}</section>`),
  ],
  [
    'Rows',
    page(
      '<table><tr><td>1</td><td>2</td></tr><tr><td>3</td><td>4</td></tr></table><span class="dot"></span><span class="dot"></span>',
    ),
  ],
  ['Tie', page('<dl><dt>a</dt></dl><dl><dt>b</dt></dl><ol><li data-name="step-row">c</li></ol><ol><li>d</li></ol>')],
  ['Empty', ''],
]

/* as the search in one go answered, before it went a frame at a time */
const EXPECTED = [
  'Card | 3 in 2, 8 each | Pro Words in it + More .x{} | Plans: body:nth-of-type(1) > main:nth-of-type(1) > div:nth-of-type(2) | div.card(h3(),p(b()),a.big.link(i(),b()))',
  'Big | 2 in 1, 3 each | - Less | Home: body:nth-of-type(1) > a:nth-of-type(2) | a.big.link(i(),b())',
  'Tr | 2 in 1, 3 each | 3 4 | Rows: body:nth-of-type(1) > table:nth-of-type(1) > tbody:nth-of-type(1) > tr:nth-of-type(2) | tr(td(),td())',
  'Ol | 2 in 1, 2 each | d | Tie: body:nth-of-type(1) > ol:nth-of-type(2) | ol(li())',
  'Dl | 2 in 1, 2 each | b | Tie: body:nth-of-type(1) > dl:nth-of-type(2) | dl(dt())',
  'Dot | 2 in 1, 1 each |  | Rows: body:nth-of-type(1) > span:nth-of-type(2) | span.dot()',
]

let canvasId: string
let frames: Frame[]

/* straight into the store: the marks of a component that is not on this canvas have to stay */
function add(name: string, html: string): Frame {
  const frame = store.createFrame(canvasId, { name, html: '' }, 'Ana')!
  store.getFrame(frame.id)!.html = html
  return frame
}

beforeEach(() => {
  canvasId = store.createCanvas('Repeats', 'ana').id
  frames = PAGES.map(([name, html]) => add(name, html))
})

/** One line for each design found: its name, how often, in how many frames, its size, its words, its example. */
const told = (found: Awaited<ReturnType<typeof searchCandidates>>) =>
  found.map((one) =>
    [
      one.suggested_name,
      `${one.occurrences} in ${one.frames}, ${one.elements_each} each`,
      one.sample_text,
      `${one.example.frame_name}: ${one.example.element}`,
      one.shape,
    ].join(' | '),
  )
const counts = (found: Awaited<ReturnType<typeof searchCandidates>>) =>
  Object.fromEntries(found.map((one) => [one.suggested_name, one.occurrences]))

describe('the search for repeated designs', () => {
  it('answers what it did in one go, in the same order', async () => {
    const found = await searchCandidates(canvasId, 30)
    expect(told(found)).toEqual(EXPECTED)
    expect(found.map((one) => one.example.frame_id)).toEqual(
      found.map((one) => frames.find((frame) => frame.name === one.example.frame_name)!.id),
    )
    expect(told(await searchCandidates(canvasId, 2))).toEqual(EXPECTED.slice(0, 2))
  })

  it('lets others in after each frame', async () => {
    let over = false
    let turns = 0
    const search = searchCandidates(canvasId).finally(() => (over = true))
    while (!over) {
      await nextTurn()
      turns++
    }
    await search
    expect(turns).toBeGreaterThanOrEqual(frames.length)
  })

  it('reads the canvas once for two people who ask together', async () => {
    const hold = vi.spyOn(store, 'hold')
    const [first, second] = await Promise.all([searchCandidates(canvasId, 30), searchCandidates(canvasId, 1)])
    expect(hold).toHaveBeenCalledTimes(1)
    expect(second).toEqual(first.slice(0, 1))
    await searchCandidates(canvasId)
    expect(hold).toHaveBeenCalledTimes(2)
    hold.mockRestore()
  })

  it('tells the canvas as it is at the end: a frame written, deleted, renamed or added meanwhile', async () => {
    const search = searchCandidates(canvasId, 30)
    for (let i = 0; i < 4; i++) await nextTurn()
    /* read already: the example of the cards goes, the links of another page change */
    store.deleteFrame(frames[0]!.id)
    store.updateFrame(frames[1]!.id, { html: page(`${LINK}<em class="new">New</em>`) }, 'Ben')
    store.updateFrame(frames[2]!.id, { name: 'Renamed' }, 'Ben')
    add('Late', page(`${card('Late', LINK)}<em class="new">New</em>`))
    const found = await search
    expect(counts(found)).toMatchObject({ Card: 2, New: 2 })
    expect(found.find((one) => one.suggested_name === 'Card')!.example).toMatchObject({
      frame_id: frames[2]!.id,
      frame_name: 'Renamed',
    })
    const there = new Set(store.getCanvas(canvasId)!.frames.map((frame) => frame.id))
    expect(found.filter((one) => !there.has(one.example.frame_id))).toEqual([])
  })

  it('says so when the canvas is deleted meanwhile', async () => {
    const search = searchCandidates(canvasId)
    const refused = expect(search).rejects.toThrow('canvas not found')
    await nextTurn()
    store.deleteCanvas(canvasId)
    await refused
  })

  it('goes on when everybody leaves the canvas meanwhile', async () => {
    await store.load(canvasId)
    const search = searchCandidates(canvasId)
    await nextTurn()
    store.evictIdle(0, Date.now() + 1000)
    expect(store.getCanvas(canvasId)!.frames.every(htmlLoaded)).toBe(true)
    expect((await search).length).toBeGreaterThan(0)
  })
})
