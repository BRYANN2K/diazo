import { beforeEach, describe, expect, it, vi } from 'vitest'
import { gathered } from '../shared/commentThings.ts'
import type { MarkTarget } from '../shared/reviewInk.ts'
import type { StrokeFacts } from '../shared/strokeWords.ts'
import type { Actor, ElementComment, FrameVersion } from '../shared/types.ts'

const versions = vi.hoisted(() => new Map<string, FrameVersion>())
vi.mock('../server/db/persist.ts', () => ({
  saveCanvas: () => {},
  saveFrame: () => {},
  saveFrameNow: async () => {},
  saveActivity: () => {},
  saveTask: () => {},
  saveComponent: () => {},
  saveComment: () => {},
  saveCommentNow: async () => {},
  commentStored: async () => {},
  readComment: async () => undefined,
  isDeletedComment: () => false,
  deleteFrame: () => {},
  saveFrameVersion: (version: FrameVersion) => void versions.set(version.id, version),
  getFrameVersion: async (_frameId: string, id: string) => versions.get(id),
}))

const actions = await import('../server/actions.ts')
const { answerJson, readComments } = await import('../server/reviewBrief.ts')
const { answerWords } = await import('../server/reviewWords.ts')
const { describeCommentAnchor } = await import('../server/resident.ts')
const { store } = await import('../server/store.ts')

/**
 * The thing of a comment, through each way the server writes a frame: it keeps its id
 * when the page is written without it, and has left only when nobody writes any more.
 */

const ann: Actor = { name: 'Ann', kind: 'user', color: '#2743ee' }
const codex = () => actions.resolveActor({ name: 'Codex', kind: 'agent' })
const other = () => actions.resolveActor({ name: 'Other', kind: 'agent' })
const goQuiet = () => actions.expireIdleStreams(Date.now() + 60_000)

const BUY = '<button class="cta">Buy</button>'
const HEAD = '<!doctype html><html><head></head><body>'
const page = (...body: string[]) => `${HEAD}${body.join('')}</body></html>`
const PAGE = page('<h1>Tea</h1>', BUY, '<p>Open all day</p>')

let canvasId: string
let frameId: string
const htmlNow = () => store.getFrame(frameId)!.html
const write = (html: string, by = codex()) => actions.updateFrame(frameId, { html }, by)!
const append = (chunk: string, opts: { start?: boolean; done?: boolean } = {}, by = codex()) =>
  actions.appendFrameHtml(frameId, chunk, by, opts)!

async function click(selector = 'body > button', snippet = BUY): Promise<ElementComment> {
  const place = { selector, snippet, x: 12, y: 40, text: 'Too small' }
  return (await actions.addElementComment(frameId, place, 'Ann', 'ann-id'))!
}
const hasLeft = (comment: ElementComment) => actions.hasThingLeft(actions.findComment(comment.id)!)
/** The words of the thing that wears the id of a comment now. */
const wearer = ({ elementId, targets }: ElementComment) =>
  new RegExp(`data-doop-id="${elementId ?? targets![0]!.elementId}"[^>]*>([^<]*)`).exec(htmlNow())?.[1]

beforeEach(() => {
  canvasId = store.createCanvas('Shop').id
  frameId = actions.createFrame(canvasId, { name: 'Home', html: PAGE }, ann)!.id
})

describe('a page written whole without its ids', () => {
  it('gives the thing its id again, wherever it is now', async () => {
    const comment = await click()
    write(page('<main><p>Open all day</p><section>', BUY, '</section><h1>Coffee</h1></main>'))
    expect(wearer(comment)).toBe('Buy')
    expect(hasLeft(comment)).toBe(false)
  })

  it('says that the thing left when it is not in the page, and takes it back when it is', async () => {
    const comment = await click()
    const before = htmlNow()
    write(page('<h1>Tea</h1>'))
    expect(hasLeft(comment)).toBe(true)
    /* another agent writes it again, some writes later */
    write(page('<h1>Tea</h1><i>Soon</i>'))
    write(page('<h2>Tea</h2>', BUY))
    expect([wearer(comment), hasLeft(comment)]).toEqual(['Buy', false])
    /* ⌘Z sends the page from before */
    write(page('<h1>Tea</h1>'), ann)
    write(before, ann)
    expect([wearer(comment), hasLeft(comment)]).toEqual(['Buy', false])
  })

  it('takes it back with an older version, also one from before the comment', async () => {
    const comment = await click()
    const old = { canvasId, frameId, html: PAGE, savedBy: 'Ann', savedAt: 1, width: 640, height: 400 }
    versions.set('old', { ...old, id: 'old' } as unknown as FrameVersion)
    write(page('<h1>Tea</h1>'))
    expect(hasLeft(comment)).toBe(true)
    await actions.restoreFrameVersion(frameId, 'old', ann)
    expect([wearer(comment), hasLeft(comment)]).toEqual(['Buy', false])
  })

  it('never puts a comment on the twin of a thing that somebody deleted', async () => {
    write(page(BUY, BUY), ann)
    const comment = await click('body > button:nth-of-type(2)')
    write(page(BUY), ann)
    expect([wearer(comment), hasLeft(comment)]).toEqual([undefined, true])
  })

  it('leaves the thing of a solved comment without an id', async () => {
    const comment = await click()
    actions.resolveComment(comment.id, 'Ann')
    write(page('<h1>Tea</h1>', BUY))
    expect(htmlNow()).not.toContain('data-doop-id')
    expect(comment.elementId).toMatch(/^[a-z0-9]{6}$/)
  })
})

describe('a page that comes in pieces', () => {
  const FIRST = `${HEAD}<h1>Coffee</h1>`

  it('says nothing until its last piece, which gives the id back', async () => {
    const comment = await click()
    append(FIRST, { start: true })
    expect(htmlNow()).not.toContain('Buy')
    expect(hasLeft(comment)).toBe(false)
    append(BUY)
    expect(hasLeft(comment)).toBe(false)
    append('</body></html>', { done: true })
    expect([wearer(comment), hasLeft(comment)]).toEqual(['Buy', false])
  })

  it('looks again when the agent dies in the middle, and when it goes on', async () => {
    const comment = await click()
    append(FIRST, { start: true })
    goQuiet()
    expect(hasLeft(comment)).toBe(true)
    append(`${BUY}</body></html>`, { done: true })
    expect([wearer(comment), hasLeft(comment)]).toEqual(['Buy', false])
  })

  it('finds a thing that had come when the agent died', async () => {
    const comment = await click()
    append(FIRST + BUY, { start: true })
    goQuiet()
    expect([wearer(comment), hasLeft(comment)]).toEqual(['Buy', false])
  })

  it.each<[string, () => unknown]>([
    ['a person', () => write(page('<h2>New</h2>', BUY), ann)],
    ['another agent, whole', () => write(page('<h2>New</h2>', BUY), other())],
    [
      'another agent, in pieces',
      () => {
        append(`${HEAD}<h2>New</h2>`, { start: true }, other())
        append(`${BUY}</body></html>`, { done: true }, other())
      },
    ],
  ])('knows the thing when %s writes over it', async (_who, over) => {
    const comment = await click()
    append(FIRST, { start: true })
    over()
    expect([wearer(comment), hasLeft(comment)]).toEqual(['Buy', false])
  })
})

const bbox = { x: 0, y: 0, width: 9, height: 9 }
const on = (tag: string, text: string) =>
  ({ frameId, kind: 'element', relation: 'points', selector: `body > ${tag}`, tag, text, bbox }) as MarkTarget

/** One comment on the button, then on the title, as Shift and a click make it. */
async function together(): Promise<ElementComment> {
  const targets = gathered([
    { ...on('button', 'Buy'), click: { x: 12, y: 40, snippet: BUY } },
    { ...on('h1', 'Tea'), click: { x: 5, y: 6, snippet: '<h1>Tea</h1>' } },
  ])
  const place = { selector: 'body > h1', snippet: '<h1>Tea</h1>', x: 5, y: 6, text: 'Closer', targets }
  return (await actions.addElementComment(frameId, place, 'Ann', 'ann-id'))!
}

async function drawOn(...targets: MarkTarget[]): Promise<ElementComment> {
  const line = { kind: 'pen' as const, points: [{ x: 1, y: 1 }, { x: 9, y: 9 }] } // prettier-ignore
  return (await actions.addDrawnComment(canvasId, { ink: { strokes: [line], bbox, frameId }, targets, refs: [] }, 'Ann', 'ann-id'))! // prettier-ignore
}

/** What get_review says of one comment, in words. */
function wordsOf({ id }: ElementComment): string {
  const canvas = store.getCanvas(canvasId)!
  const comments = [actions.findComment(id)!]
  return answerWords(
    readComments(canvas, comments),
    { comments, others: [], withAnother: [], notOpen: [], withNamesake: new Set() },
    undefined,
  )
}
const kickoff = ({ id }: ElementComment) => describeCommentAnchor(actions.findComment(id)!, store.getCanvas(canvasId)!)

describe('a drawing on a thing whose id was written by hand', () => {
  const byHand = (value: string, words = 'Buy') => `<button class="cta" data-doop-id="${value}">${words}</button>`
  const hero = () => ({ ...on('button', 'Buy'), elementId: 'hero-cta' })

  it.each(['hero-cta', ' hero-cta '])(
    'is there from the start, and after a page without its id: "%s"',
    async (value) => {
      write(page('<h1>Tea</h1>', byHand(value)))
      const comment = await drawOn(hero())
      expect(hasLeft(comment)).toBe(false)
      write(page('<h1>Tea</h1>', byHand(value), '<p>Late</p>'))
      expect(hasLeft(comment)).toBe(false)
      write(page('<main><p>Late</p>', BUY, '</main>'))
      expect([wearer(comment), hasLeft(comment)]).toEqual(['Buy', false])
    },
  )

  it('is not put on its twin, which has an id by hand too', async () => {
    const foot = byHand('foot-cta')
    write(page(byHand('hero-cta'), foot))
    const comment = await drawOn(hero())
    write(page('<p>Late</p>', foot))
    expect(hasLeft(comment)).toBe(true)
    write(page('<p>Late</p>', foot, `<i>${BUY}</i>`))
    expect(hasLeft(comment)).toBe(false)
    expect(htmlNow()).toContain(`${foot}<i>${byHand('hero-cta')}</i>`)
  })

  it('tells an agent the HTML it had, once it left', async () => {
    write(page('<h1>Tea</h1>', byHand(' hero-cta ')))
    const comment = await drawOn(hero())
    expect(wordsOf(comment)).toMatch(/Code, line 1 of the HTML/)
    write(page('<h1>Tea</h1>'))
    expect(wordsOf(comment)).toContain('It is not on the page any more, so there is no code.')
    expect(wordsOf(comment)).toContain(`\`\`\`html\n${byHand(' hero-cta ')}\n\`\`\``)
  })
})

describe('what an agent reads of a thing that left', () => {
  it('is the HTML it had, in a fence, for a click and for a drawing', async () => {
    const [clicked, drawn] = [await click(), await drawOn(on('button', 'Buy'))]
    write(page('<h1>Tea</h1>'))
    for (const comment of [clicked, drawn]) {
      expect(wordsOf(comment)).toContain('It is not on the page any more, so there is no code.')
      expect(wordsOf(comment)).toMatch(/400 characters at most:\n```html\n<button class="cta".*>Buy<\/button>\n```/)
      expect(kickoff(comment)).toMatch(/not on the page any more[^]*```html\n<button class="cta".*>Buy<\/button>\n```/)
    }
  })

  it('is said of each thing that left, when some of them are there still', async () => {
    const comment = await together()
    write(page('<h1>Tea</h1>'))
    const [first, second] = wordsOf(comment).split('  b. ')
    expect(first).toContain('It is not on the page any more')
    expect(first).toContain(BUY)
    expect(second).toMatch(/Code, line 1 of the HTML/)
    expect(second).not.toContain('not on the page any more')
    expect(kickoff(comment).match(/not on the page any more/g)).toHaveLength(1)
  })

  it('is not said while an agent draws the frame', async () => {
    const comments = [await click(), await together(), await drawOn(on('button', 'Buy'))]
    append(`${HEAD}<i>Soon</i>`, { start: true })
    for (const comment of comments) {
      expect(wordsOf(comment)).toContain('An agent is drawing this frame now')
      expect(wordsOf(comment) + kickoff(comment)).not.toContain('not on the page any more')
    }
  })

  it('is about the new thing once somebody pointed at it, and no more about the ink', async () => {
    const drawn = await drawOn(on('button', 'Buy'))
    write(page('<h1>Tea</h1>'), ann)
    const place = { selector: 'body > h1', snippet: '<h1>Tea</h1>', x: 5, y: 6, targets: [on('h1', 'Tea')] }
    const moved = (await actions.moveComment(drawn.id, { frameId, ...place }, 'Ben'))!
    expect(moved).toMatchObject({ id: drawn.id, from: 'Ann', ink: drawn.ink, x: 5, y: 6 })
    expect(wordsOf(moved)).toMatch(/Code, line 1 of the HTML/)
    expect(kickoff(moved)).toMatch(new RegExp(`the element with data-doop-id="${moved.elementId}"`))
    expect(wordsOf(moved) + kickoff(moved)).not.toMatch(/ink|drawing|not on the page/)
  })
})

describe('what has left, and what has not', () => {
  it('is not a thing that is hidden, or that a style does not show', async () => {
    const comment = await click()
    const html = htmlNow()
    write(html.replace('class="cta"', 'class="cta" data-doop-hidden="" style="display:none"'), ann)
    expect(hasLeft(comment)).toBe(false)
  })

  it('goes with a thing whose parent is deleted, and with one that moved to another frame', async () => {
    const comment = await click()
    const { html } = store.getFrame(frameId)!
    actions.createFrame(canvasId, { name: 'Second', html }, ann)
    write(page('<h1>Tea</h1>'), ann)
    expect(hasLeft(comment)).toBe(true)
  })

  it('needs every thing of a comment to be gone', async () => {
    const [one, two] = [await click(), await click('body > h1', '<h1>Tea</h1>')]
    const box = { x: 0, y: 0, width: 9, height: 9 }
    const target = (elementId: string) =>
      ({ frameId, kind: 'element', relation: 'encloses', elementId, bbox: box }) as const
    const line = { kind: 'pen' as const, points: [{ x: 1, y: 1 }, { x: 9, y: 9 }] } // prettier-ignore
    const drawn = (await actions.addDrawnComment(
      canvasId,
      {
        ink: { strokes: [line], bbox: box, frameId },
        targets: [target(one.elementId!), target(two.elementId!)],
        refs: [],
      },
      'Ann',
      'ann-id',
    ))!
    expect(drawn.snippet).toBe(`<button class="cta" data-doop-id="${one.elementId}">Buy</button>`)
    write(page('<h1>Tea</h1>'))
    expect([hasLeft(one), hasLeft(two), hasLeft(drawn)]).toEqual([true, false, false])
    write(page('<i>Closed</i>'))
    expect([hasLeft(one), hasLeft(two), hasLeft(drawn)]).toEqual([true, true, true])
  })

  it('needs every thing that its author put together to be gone, whichever has the pin', async () => {
    const comment = await together()
    const [button, title] = comment.targets!.map((t) => t.elementId)
    expect(comment.elementId).toBe(title)
    write(page('<h1>Tea</h1>'))
    expect([hasLeft(comment), actions.whichLeft(comment)]).toEqual([false, [true, false]])
    write(page(BUY))
    expect(htmlNow()).toContain(`data-doop-id="${button}"`)
    expect([hasLeft(comment), actions.whichLeft(comment)]).toEqual([false, [false, true]])
    write(page('<i>Closed</i>'), ann)
    expect([hasLeft(comment), actions.whichLeft(comment)]).toEqual([true, [true, true]])
    /* pointed at again, it is about the new thing alone */
    const said: StrokeFacts = { does: 'point', thing: { kind: 'text', text: 'Closed' } }
    const moved = await actions.moveComment(
      comment.id,
      {
        frameId,
        selector: 'body > i',
        snippet: '<i>Closed</i>',
        x: 3,
        y: 4,
        targets: [{ ...on('i', 'Closed'), facts: said }],
      },
      'Ben',
    )
    expect(moved!.targets).toHaveLength(1)
    expect([hasLeft(comment), moved!.elementId]).toEqual([false, moved!.targets![0]!.elementId])
  })

  it('is said in the JSON of get_review, and only of what left', async () => {
    const [button, title] = [await click(), await click('body > h1', '<h1>Tea</h1>')]
    write(page('<h1>Tea</h1>'))
    const canvas = store.getCanvas(canvasId)!
    const comments = [button, title].map(({ id }) => actions.findComment(id)!)
    const { marks } = answerJson(canvas, readComments(canvas, comments), {
      comments,
      others: [],
      withAnother: [],
      notOpen: [],
      withNamesake: new Set(),
    })
    expect(marks.map((mark) => mark.thing)).toEqual(['not on the page any more', undefined])
  })

  it('keeps 400 characters of the HTML of a thing that was drawn on, and no half of a tag or a letter', async () => {
    write(page(`<section>${'<p title="a">☕️ tea</p>'.repeat(60)}</section>`), ann)
    const bbox = { x: 0, y: 0, width: 9, height: 9 }
    const on = { frameId, kind: 'element', relation: 'encloses', selector: 'body > section', bbox } as const
    const ink = { strokes: [], bbox, frameId }
    const drawn = (await actions.addDrawnComment(canvasId, { ink, targets: [on], refs: [] }, 'Ann', 'ann-id'))!
    expect(drawn.snippet.length).toBeGreaterThan(300)
    expect(drawn.snippet.length).toBeLessThanOrEqual(400)
    expect(drawn.snippet).toMatch(/^<section data-doop-id="[a-z0-9]{6}"><p title="a">/)
    expect(drawn.snippet).not.toMatch(/<[^>]*$|[\ud800-\udbff]$/)
  })

  it('is never said of a whole frame, of the canvas, or of ink over nothing', async () => {
    const whole = (await actions.addElementComment(frameId, { x: 5, y: 5, text: 'All of it' }, 'Ann', 'ann-id'))!
    const pageId = store.getCanvas(canvasId)!.pages![0]!.id
    const ink = { strokes: [], bbox: { x: 0, y: 0, width: 1, height: 1 }, frameId }
    const drawn = (await actions.addDrawnComment(canvasId, { pageId, ink, targets: [], refs: [] }, 'Ann', 'ann-id'))!
    write(page('<i>Closed</i>'))
    expect([hasLeft(whole), hasLeft(drawn)]).toEqual([false, false])
  })
})
