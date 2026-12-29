import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import sharp from 'sharp'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { commentPlace } from '../shared/commentPlace.ts'
import { elementCommentPosition } from '../shared/comments.ts'
import { frameDesignPoint } from '../shared/frameRotation.ts'
import type { InkPoint } from '../shared/reviewInk.ts'
import type { Actor, ElementComment, Frame } from '../shared/types.ts'

/* What an agent reads of a comment is where a person sees it: the page, the numbers and
   the picture of `get_review` are held against the pin and the ink that the canvas draws
   (shared/commentPlace.ts), after its frame was moved, turned, resized, hidden or sent to
   another page. The render is a white picture, so that what is red on it is the comment. */
vi.mock('../server/db/persist.ts', () => {
  const nothing = () => {}
  const later = async () => {}
  return {
    saveFrame: nothing,
    saveFrameNow: later,
    saveCanvas: nothing,
    saveComment: nothing,
    saveCommentNow: async () => whileWriting(),
    forgetComment: nothing,
    deleteComment: nothing,
    saveActivity: nothing,
    saveTask: nothing,
    saveFrameVersion: later,
    readComment: later,
  }
})
vi.mock('../server/resident.ts', () => ({ onFeedback: () => {}, onCardStopped: () => {} }))
vi.mock('../server/distill.ts', () => ({ onDecision: () => {} }))

/* what happens while the database writes a comment */
let whileWriting = () => {}

type Box = { x: number; y: number; width: number; height: number }
/* where the thing is in the page that was rendered; null once it is not there */
let thing: Box | null
vi.mock('../server/screenshot.ts', async (importOriginal) => {
  const white = ({ width, height }: Frame, scale: number) =>
    sharp({ create: { width: width * scale, height: height * scale, channels: 4, background: '#fff' } })
      .png()
      .toBuffer()
  return {
    ...(await importOriginal<typeof import('../server/screenshot.ts')>()),
    renderFrame: white,
    renderFrameWithBoxes: async (frame: Frame, scale: number, selectors: string[]) => ({
      png: await white(frame, scale),
      boxes: new Map(thing ? selectors.map((s) => [s, thing]) : []),
    }),
  }
})

const actions = await import('../server/actions.ts')
const { store } = await import('../server/store.ts')
const { buildMcpServer } = await import('../server/mcp.ts')
const { parseMarkInput } = await import('../server/reviewInput.ts')

const ann: Actor = { name: 'Ann', kind: 'user', color: '#000' }
const THING: Box = { x: 60, y: 80, width: 120, height: 30 }
const POINT: InkPoint = { x: 90, y: 95 }
/* the edge of the ring that is drawn round the point of a click */
const RING: InkPoint = { x: POINT.x + 7, y: POINT.y }
let canvasId = ''
let first = ''
let second = ''
let frameId = ''
const canvas = () => store.getCanvas(canvasId)!
const frame = () => store.getFrame(frameId)!
const change = (patch: Parameters<typeof actions.updateFrame>[1]) => actions.updateFrame(frameId, patch, ann)

beforeEach(() => {
  actions.wire(
    () => {},
    () => {},
  )
  thing = THING
  whileWriting = () => {}
  const made = store.createCanvas('Notes', 'ann')
  canvasId = made.id
  first = made.pages![0]!.id
  second = 'second-page'
  made.pages!.push({ id: second, name: 'Second' })
  const html = '<p data-doop-id="price1">12 € a month</p>'
  frameId = actions.createFrame(canvasId, { name: 'Hero', html, x: 100, y: 200, width: 400, height: 300 }, ann)!.id
})

/** A pen stroke of three corners in the px of the frame, drawn where the frame is now. */
const CORNERS: InkPoint[] = [
  { x: 220, y: 120 },
  { x: 300, y: 130 },
  { x: 290, y: 210 },
]
async function draw(world: InkPoint[], seen = frame()): Promise<ElementComment> {
  const { x, y, width, height, rotation, updatedAt } = seen
  const input = parseMarkInput(
    {
      pageId: first,
      frameId,
      strokes: [{ kind: 'pen', points: world }],
      frame: { x, y, width, height, rotation, updatedAt },
    },
    (id) => store.getFrame(id),
  )
  if ('error' in input) throw new Error(input.error)
  return (await actions.addDrawnComment(canvasId, input, 'Ann', 'ann'))!
}
const drawOnFrame = (seen = frame()) =>
  draw(
    CORNERS.map((p) => ({ x: p.x + seen.x, y: p.y + seen.y })),
    seen,
  )
const click = async (over: object = {}) => {
  const at = { ...POINT, elementId: 'price1', elementOrigin: { x: THING.x, y: THING.y }, text: 'Softer', ...over }
  return (await actions.addElementComment(frameId, at, 'Ann', 'ann'))!
}

interface Answer {
  mark: { bbox: Box | null; frame: string | null; frameChanged?: boolean }
  words: string
  captions: string[]
  /** the whole frame, and what is red at a point of it */
  isRed: (at: InkPoint) => boolean
  ids: (args: object) => Promise<string[]>
}

async function callTool(name: string, args: object) {
  const server = buildMcpServer('Ann', 'ann')
  const client = new Client({ name: 'places-test', version: '1.0.0' })
  const [there, here] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(here), client.connect(there)])
  const { content } = (await client.callTool({ name, arguments: { canvas_id: canvasId, ...args } })) as {
    content: Array<{ type: string; text?: string; data?: string }>
  }
  await client.close()
  return content
}

async function review(): Promise<Answer> {
  const content = await callTool('get_review', {})
  const [json, words, ...captions] = content.flatMap((b) => (b.type === 'text' ? [b.text!] : []))
  const picture = Buffer.from(content.find((b) => b.type === 'image')!.data!, 'base64')
  const { data, info } = await sharp(picture).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const scale = info.width / frame().width
  return {
    mark: JSON.parse(json!).marks[0],
    words: words!,
    captions,
    isRed: (at) => {
      const i = (Math.round(at.y * scale) * info.width + Math.round(at.x * scale)) * 3
      return data[i]! > 180 && data[i + 1]! < 170 && data[i + 2]! < 170
    },
    ids: async (args) =>
      JSON.parse((await callTool('get_review', { include_images: false, ...args }))[0]!.text!).marks.map(
        (m: { commentId: string }) => m.commentId,
      ),
  }
}

/** The ends of the ink on the canvas now, brought into the axes of the frame. */
function inkSeen(comment: ElementComment): InkPoint[] {
  const { strokes } = commentPlace(canvas(), actions.findComment(comment.id)!)!
  return strokes!.flatMap((s) => s.points).map((p) => frameDesignPoint(p, frame()))
}
/** The point of the pin of a click on the canvas now: the frame says where the thing is. */
function pinSeen(comment: ElementComment): InkPoint | null {
  const at = thing && elementCommentPosition(comment, thing)
  const place = at && commentPlace(canvas(), comment, at)
  return place && frameDesignPoint(place.point, frame())
}
const near = (got: InkPoint, wanted: InkPoint) => {
  expect(Math.abs(got.x - wanted.x)).toBeLessThanOrEqual(1)
  expect(Math.abs(got.y - wanted.y)).toBeLessThanOrEqual(1)
}

/** The numbers and the picture hold the ink as the canvas shows it, and nothing says otherwise. */
async function expectInk(comment: ElementComment): Promise<Answer> {
  const answer = await review()
  const seen = inkSeen(comment)
  const xs = seen.map((p) => p.x)
  const ys = seen.map((p) => p.y)
  const { bbox } = answer.mark
  near(bbox!, { x: Math.min(...xs), y: Math.min(...ys) })
  near({ x: bbox!.x + bbox!.width, y: bbox!.y + bbox!.height }, { x: Math.max(...xs), y: Math.max(...ys) })
  /* the two ends: a pen is round between them */
  for (const end of [seen[0]!, seen.at(-1)!]) expect(answer.isRed(end)).toBe(true)
  return answer
}

const CHANGES: Array<[string, Parameters<typeof actions.updateFrame>[1]]> = [
  ['moved', { x: 900, y: -40 }],
  ['turned', { rotation: 30 }],
  ['resized', { width: 640, height: 420 }],
  ['hidden', { hidden: true }],
  ['moved, turned and resized', { x: 0, rotation: -90, width: 500 }],
]

describe('a drawing, for an agent', () => {
  it.each(CHANGES)('is where one sees it once its frame was %s', async (_, patch) => {
    const drawn = await drawOnFrame()
    change(patch)
    const { mark } = await expectInk(drawn)
    near(mark.bbox!, CORNERS[0]!)
  })

  it('on a frame that was turned already is under the pen, then goes with the frame', async () => {
    change({ rotation: 90 })
    const world = [
      { x: 280, y: 250 },
      { x: 330, y: 300 },
      { x: 300, y: 380 },
    ]
    const drawn = await draw(world)
    near(inkSeen(drawn)[0]!, frameDesignPoint(world[0]!, frame()))
    await expectInk(drawn)
    change({ rotation: 180, x: 500 })
    await expectInk(drawn)
  })

  it.each([90, -35])(
    'from before, which did not write the turn, is under the pen on a frame turned %i',
    async (rotation) => {
      change({ rotation })
      const world = [
        { x: 280, y: 250 },
        { x: 330, y: 300 },
        { x: 300, y: 380 },
      ]
      const drawn = await draw(world)
      const { turn: _turn, ...ink } = drawn.ink!
      const local = [world.map((p) => ({ x: p.x - frame().x, y: p.y - frame().y }))]
      actions.findComment(drawn.id)!.ink = { ...ink, local, localBbox: { x: 180, y: 50, width: 50, height: 130 } }
      near(inkSeen(drawn)[0]!, frameDesignPoint(world[0]!, frame()))
      await expectInk(drawn)
    },
  )

  it('says that the frame changed for a new size, and not for a new place, turn, name or status', async () => {
    await drawOnFrame()
    for (const patch of [{ x: 5 }, { rotation: 10 }, { pageId: second }, { hidden: true }, { name: 'Home' }, { z: 4 }])
      change(patch)
    actions.restackFrames(canvasId, [{ id: frameId, z: 9 }], ann)
    actions.setFrameApproval(frameId, true, { id: 'ann', name: 'Ann' })
    const same = await review()
    expect(same.mark).not.toHaveProperty('frameChanged')
    expect(same.words).not.toContain('The frame changed')
    change({ width: 500 })
    const other = await review()
    expect(other.mark.frameChanged).toBe(true)
    expect(other.words).toContain('The frame changed since it was drawn.')
  })

  const saysChanged = async () => {
    const { mark, words } = await review()
    const [read] = JSON.parse((await callTool('get_comments', {}))[0]!.text!) as Array<{ ink: object }>
    return [mark.frameChanged === true, words.includes('The frame changed'), 'frameChanged' in read!.ink]
  }
  const NO = [false, false, false]
  const YES = [true, true, true]

  it('that comes late does not say that its frame changed when it was only moved since', async () => {
    const seen = { ...frame() }
    for (const patch of [{ x: 5 }, { rotation: 10 }, { pageId: second }, { name: 'Home' }]) change(patch)
    await drawOnFrame(seen)
    expect(await saysChanged()).toEqual(NO)
    /* and goes on with it */
    change({ y: 7 })
    expect(await saysChanged()).toEqual(NO)
    change({ width: 500 })
    expect(await saysChanged()).toEqual(YES)
  })

  it('that comes late says it for a new design, whatever was moved before and after', async () => {
    const seen = { ...frame() }
    change({ x: 5 })
    change({ html: '<p>Another</p>' })
    change({ x: 9 })
    await drawOnFrame(seen)
    expect(await saysChanged()).toEqual(YES)
  })

  it('says nothing of a frame that was moved while it was written, or while it was deleted', async () => {
    whileWriting = () => change({ x: 640 })
    const drawn = await drawOnFrame()
    expect(await saysChanged()).toEqual(NO)
    actions.deleteDrawing(drawn)
    change({ x: 30 })
    actions.restoreComment(drawn.id)
    expect(await saysChanged()).toEqual(NO)
  })
})

describe('a click, for an agent', () => {
  it.each(CHANGES)('is where one sees its pin once its frame was %s', async (_, patch) => {
    const clicked = await click()
    change(patch)
    const { mark, isRed } = await review()
    near(mark.bbox!, pinSeen(clicked)!)
    near(mark.bbox!, POINT)
    expect(isRed(RING)).toBe(true)
    expect(isRed({ x: THING.x - 4, y: THING.y + 15 })).toBe(true)
  })

  it('goes with its thing when the frame laid it out again, as its pin does', async () => {
    const clicked = await click()
    change({ width: 640 })
    /* it moved by less than its size: the old point is on it still, on another word */
    thing = { ...THING, x: 75 }
    const { mark, isRed } = await review()
    near(mark.bbox!, pinSeen(clicked)!)
    near(mark.bbox!, { x: 75, y: 80 })
    expect(isRed(RING)).toBe(false)
    expect(isRed({ x: 71, y: 95 })).toBe(true)
  })

  it('has no place once its thing shows nowhere, as it has no pin', async () => {
    const clicked = await click()
    thing = null
    const { mark, isRed, captions } = await review()
    expect(pinSeen(clicked)).toBeNull()
    expect(mark.bbox).toBeNull()
    expect(isRed(RING)).toBe(false)
    expect(captions).toHaveLength(1)
  })

  it('that came after its thing had left keeps its point, and the words of the thing', async () => {
    const lost = { elementId: 'gone01', snippet: '<p data-doop-id="gone01">9 € a month</p>' }
    const clicked = await click(lost)
    expect(clicked).not.toHaveProperty('elementId')
    change({ x: 700, rotation: 45, name: 'Prices' })
    const { mark, isRed, words, captions } = await review()
    near(mark.bbox!, POINT)
    near(mark.bbox!, frameDesignPoint(commentPlace(canvas(), clicked)!.point, frame()))
    expect(isRed(RING)).toBe(true)
    expect(mark).toMatchObject({ targets: [{ kind: 'element', relation: 'clicked', tag: 'p', text: '9 € a month' }] })
    expect(words).toContain('1 “9 € a month”, Prices')
    expect(words).toContain('It is not in the frame any more, so there is no code.')
    expect(words).not.toContain('The whole frame')
    /* the frame, and a close-up round the point */
    expect(captions).toHaveLength(2)
    expect(captions[1]).toContain('“9 € a month”')
  })

  it('on the whole frame keeps its point in it', async () => {
    const clicked = await click({ elementId: undefined, elementOrigin: undefined })
    change({ x: 700, rotation: 45 })
    const { mark, isRed } = await review()
    near(mark.bbox!, frameDesignPoint(commentPlace(canvas(), clicked)!.point, frame()))
    expect(isRed(RING)).toBe(true)
  })
})

describe('a comment on the empty canvas, for an agent', () => {
  it('has the frames around it as they are turned', async () => {
    const { placePicture } = await import('../server/reviewImages.ts')
    /* 200 by 40 round (150, 150), turned a quarter: it covers x 130 to 170, y 50 to 250 */
    const { png, scale } = await placePicture(
      { x: 0, y: 0, width: 300, height: 300 },
      [{ x: 50, y: 130, width: 200, height: 40, rotation: 90 }],
      {},
    )
    const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    const at = (x: number, y: number) => data[(Math.round(y * scale) * info.width + Math.round(x * scale)) * 3]
    expect([at(150, 70), at(70, 150)]).toEqual([0xff, 0xf5])
  })
})

describe('the page and the frame, for an agent', () => {
  it.each([
    ['drawing', drawOnFrame],
    ['click', () => click()],
  ])('are those of a %s now', async (_, make) => {
    const made = await make()
    const { ids, words } = await review()
    expect(await ids({ page_id: first })).toEqual([made.id])
    expect(words).not.toContain('hidden')
    change({ pageId: second, hidden: true })
    const place = commentPlace(canvas(), actions.findComment(made.id)!)!
    expect(place).toMatchObject({ pageId: second, hidden: true })
    expect(await ids({ page_id: first })).toEqual([])
    expect(await ids({ page_id: second })).toEqual([made.id])
    expect((await review()).words).toContain('The frame is hidden on the canvas now.')
  })

  it('get_comments gives a drawing, and its answers, the page and the point of its pin', async () => {
    const drawn = await drawOnFrame()
    await actions.replyToComment(drawn.id, 'Which one?', 'Ben', 'ben')
    change({ x: 900, rotation: 30, pageId: second })
    const { point } = commentPlace(canvas(), actions.findComment(drawn.id)!)!
    const read = JSON.parse((await callTool('get_comments', {}))[0]!.text!) as ElementComment[]
    expect(read).toHaveLength(2)
    for (const comment of read) {
      expect(comment.pageId).toBe(second)
      near({ x: comment.x!, y: comment.y! }, point)
    }
  })
})
