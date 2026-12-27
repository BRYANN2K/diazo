import { describe, expect, it } from 'vitest'
import { commentPlace, inkNow, settledInk } from '../shared/commentPlace.ts'
import { frameWorldPoint } from '../shared/frameRotation.ts'
import {
  boxOf,
  frameAt,
  strokeRefs,
  strokesOnFrame,
  toLocal,
  type InkPoint,
  type MarkInk,
} from '../shared/reviewInk.ts'
import type { Canvas, ElementComment, Frame } from '../shared/types.ts'
import { parseMarkInput } from '../server/reviewInput.ts'

/* Where a comment is once its frame moved: shared/commentPlace.ts, with what the
   server keeps of a stroke drawn on a frame that was turned already. */

const frame = (more: Partial<Frame> = {}): Frame => ({
  id: 'f',
  canvasId: 'c',
  name: 'Hero',
  x: 100,
  y: 200,
  width: 400,
  height: 200,
  html: '',
  createdAt: 0,
  updatedAt: 1,
  updatedBy: 'Ann',
  ...more,
})
const canvas = (...frames: Frame[]): Pick<Canvas, 'id' | 'pages' | 'frames'> => ({
  id: 'c',
  pages: [
    { id: 'p1', name: 'First' },
    { id: 'p2', name: 'Second' },
  ],
  frames,
})
const comment = (more: Partial<ElementComment>): ElementComment => ({
  id: 'a',
  canvasId: 'c',
  from: 'Ann',
  text: 'Here',
  snippet: '',
  at: 1,
  ...more,
})
const POINTS: InkPoint[] = [
  { x: 150, y: 260 },
  { x: 250, y: 280 },
]
/** What the server keeps of a stroke, as a page sends it. */
function drawnOn(on: Frame, points = POINTS, body: object = {}): MarkInk {
  const parsed = parseMarkInput(
    {
      pageId: 'p1',
      frameId: on.id,
      strokes: [{ kind: 'arrow', points }],
      frame: { x: on.x, y: on.y, width: on.width, height: on.height, rotation: on.rotation, updatedAt: 1 },
      ...body,
    },
    () => on,
  )
  if ('error' in parsed) throw new Error(parsed.error)
  return parsed.ink
}
const near = (got: readonly InkPoint[], wanted: readonly InkPoint[]) => {
  expect(got).toHaveLength(wanted.length)
  got.forEach((p, i) => {
    expect(p.x).toBeCloseTo(wanted[i]!.x, 1)
    expect(p.y).toBeCloseTo(wanted[i]!.y, 1)
  })
}
/** A point turned with a frame, worked out from its middle and not with the code under test. */
const quarterTurn = (p: InkPoint, on: Frame): InkPoint => {
  const middle = { x: on.x + on.width / 2, y: on.y + on.height / 2 }
  return { x: middle.x - (p.y - middle.y), y: middle.y + (p.x - middle.x) }
}

describe('ink on a frame', () => {
  it('turns with it when the frame is turned after the stroke', () => {
    const ink = drawnOn(frame())
    near(
      inkNow(ink, frame({ rotation: 90 }))[0]!.points,
      POINTS.map((p) => quarterTurn(p, frame())),
    )
  })

  it('is where one drew on a frame that was turned before the stroke, then follows it', () => {
    const turned = frame({ rotation: 90 })
    const ink = drawnOn(turned)
    near(inkNow(ink, turned)[0]!.points, POINTS)
    near(
      inkNow(ink, frame({ rotation: 90, x: 150, y: 180 }))[0]!.points,
      POINTS.map((p) => ({ x: p.x + 50, y: p.y - 20 })),
    )
    near(
      inkNow(ink, frame({ rotation: 180 }))[0]!.points,
      POINTS.map((p) => quarterTurn(p, frame())),
    )
    /* what an agent sees is in the axes of the frame, whose picture is not turned */
    near(
      ink.local![0]!.map((p) => frameWorldPoint(p, turned)),
      POINTS,
    )
    expect(ink.turn).toBe(90)
  })

  it('keeps its place in the frame when the frame is resized, and stays put without a frame', () => {
    const ink = drawnOn(frame())
    near(inkNow(ink, frame({ width: 900, height: 700 }))[0]!.points, POINTS)
    expect(inkNow(ink, undefined)[0]!.points).toEqual(POINTS)
  })

  it('from a page opened before the update, which does not say the turn, is where one drew', () => {
    const turned = frame({ rotation: 90 })
    const ink = drawnOn(turned, POINTS, { frame: { x: turned.x, y: turned.y, updatedAt: 1 } })
    near(inkNow(ink, turned)[0]!.points, POINTS)
  })
})

describe('a drawing from before', () => {
  const { turn: _turn, ...known } = drawnOn(frame())
  const old = (on: Frame): MarkInk => ({ ...known, local: [POINTS.map((p) => ({ x: p.x - on.x, y: p.y - on.y }))] })

  it('follows a frame that is moved', () => {
    near(
      inkNow(old(frame()), frame({ x: 300 }))[0]!.points,
      POINTS.map((p) => ({ x: p.x + 200, y: p.y })),
    )
  })

  it('stays where it is seen on a frame turned long ago, and turns with it from then on', () => {
    const turned = frame({ rotation: 90 })
    const settled = settledInk(old(turned), turned)!
    near(inkNow(old(turned), turned)[0]!.points, POINTS)
    near(inkNow(settled, turned)[0]!.points, POINTS)
    near(
      inkNow(settled, frame({ rotation: 180 }))[0]!.points,
      POINTS.map((p) => quarterTurn(p, frame())),
    )
    expect(settledInk(settled, turned)).toBeUndefined()
  })

  it('without a copy in its frame stays where it was drawn', () => {
    const { local: _local, localBbox: _box, ...bare } = known
    expect(inkNow(bare, frame({ x: 900 }))[0]!.points).toEqual(POINTS)
    expect(settledInk(bare, frame())).toBeUndefined()
  })
})

describe('the place of a comment', () => {
  it('is the page of its frame, and the top right of its ink there', () => {
    const drawn = comment({ pageId: 'p1', x: 150, y: 260, ink: drawnOn(frame()) })
    const place = commentPlace(canvas(frame({ x: 200, pageId: 'p2', hidden: true })), drawn)!
    expect(place).toMatchObject({ pageId: 'p2', hidden: true, point: { x: 350, y: 260 } })
    const box = boxOf(place.strokes!.flatMap((s) => s.points))
    expect(place.point).toEqual({ x: box.x + box.width, y: box.y })
  })

  it('of a click turns with its frame, and one that knows better wins over the saved point', () => {
    const clicked = comment({ frameId: 'f', x: 50, y: 60 })
    const turned = canvas(frame({ rotation: 90 }))
    near([commentPlace(turned, clicked)!.point], [quarterTurn({ x: 150, y: 260 }, frame())])
    near([commentPlace(canvas(frame()), clicked, { x: 10, y: 20 })!.point], [{ x: 110, y: 220 }])
  })

  it('off every frame is the point, and nothing once its frame is deleted', () => {
    expect(commentPlace(canvas(), comment({ pageId: 'p2', x: 5, y: 6 }))).toEqual({
      pageId: 'p2',
      hidden: false,
      point: { x: 5, y: 6 },
    })
    expect(commentPlace(canvas(), comment({ frameId: 'f', x: 5, y: 6 }))).toBeNull()
    expect(commentPlace(canvas(), comment({ pageId: 'p1', x: 5, y: 6, ink: drawnOn(frame()) }))).toBeNull()
  })
})

describe('what is under the ink of a turned frame', () => {
  /* 400 by 200 round (300, 300), turned a quarter: it covers x 200 to 400, y 100 to 500 */
  const turned = frame({ rotation: 90 })

  it('is read where the frame is drawn', () => {
    expect(frameAt({ x: 300, y: 120 }, [turned])?.id).toBe('f')
    expect(frameAt({ x: 120, y: 300 }, [turned])).toBeUndefined()
    near(toLocal([{ x: 300, y: 120 }], turned), [{ x: 20, y: 100 }])
  })

  it('says which part of it a stroke from another frame ends on', () => {
    const other = frame({ id: 'g', x: 1000 })
    const stroke = {
      kind: 'arrow' as const,
      points: [
        { x: 1100, y: 300 },
        { x: 300, y: 120 },
      ],
    }
    const [ref] = strokeRefs([stroke], [turned, other])
    expect(ref!.frameId).toBe('f')
    expect(ref!.region.x).toBe(0)
    expect(strokesOnFrame([stroke], turned, [turned, other])).toHaveLength(1)
  })
})
