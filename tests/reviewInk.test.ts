import { describe, expect, it } from 'vitest'
import {
  GROUP_GAP_PX,
  GROUP_WINDOW_MS,
  briefEntry,
  elementTargets,
  hitTestStroke,
  imageRegionTarget,
  inkSummary,
  isImageElementHtml,
  isLoop,
  isMark,
  joinsMark,
  markFrame,
  markNumbers,
  simplifyStroke,
  strokeRefs,
  strokesOnFrame,
  type InkElement,
  type InkPoint,
  MAX_STROKES,
  commentFrameId,
  isReviewMark,
  type MarkComment,
  reviewHead,
  type Review,
} from '../shared/reviewInk.ts'
import { commentBox } from '../shared/commentPlace.ts'
import { canvasImageHtml } from '../shared/canvasImage.ts'
import type { ElementComment } from '../shared/types.ts'

/** A loop round a box, as a hand draws it: an ellipse whose ends nearly meet. */
function circle(cx: number, cy: number, rx: number, ry: number, steps = 24): InkPoint[] {
  return Array.from({ length: steps }, (_, i) => {
    const a = (i / steps) * Math.PI * 2 * 0.97
    return { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) }
  })
}

function line(from: InkPoint, to: InkPoint, steps = 10): InkPoint[] {
  return Array.from({ length: steps + 1 }, (_, i) => ({
    x: from.x + ((to.x - from.x) * i) / steps,
    y: from.y + ((to.y - from.y) * i) / steps,
  }))
}

/* The Quests screen in miniature: a header with a badge, a struck line of
   text, a card to cross out and a progress bar to point at. */
const ELEMENTS: InkElement[] = [
  { parent: -1, selector: 'body', tag: 'body', text: '', box: { x: 0, y: 0, width: 400, height: 600 } },
  {
    parent: 0,
    elementId: 'hdr',
    selector: 'header',
    tag: 'header',
    text: 'Quests 164',
    box: { x: 0, y: 0, width: 400, height: 60 },
  },
  {
    parent: 1,
    elementId: 'badge',
    selector: 'header > span',
    tag: 'span',
    text: '164',
    box: { x: 320, y: 18, width: 40, height: 24 },
  },
  {
    parent: 0,
    selector: 'main > p:nth-of-type(1)',
    tag: 'p',
    text: '+1,250 XP with your quests',
    box: { x: 20, y: 100, width: 220, height: 20 },
  },
  {
    parent: 0,
    elementId: 'card',
    selector: 'section',
    tag: 'section',
    text: 'A new quest arrives tomorrow',
    box: { x: 20, y: 200, width: 300, height: 160 },
  },
  {
    parent: 4,
    elementId: 'card-title',
    selector: 'section > h3',
    tag: 'h3',
    text: 'A new quest',
    box: { x: 40, y: 220, width: 200, height: 24 },
  },
  {
    parent: 0,
    elementId: 'bar',
    selector: 'div.bar',
    tag: 'div',
    text: '',
    box: { x: 20, y: 420, width: 360, height: 12 },
  },
]

describe('simplifyStroke', () => {
  it('drops the points of a straight run and keeps the corners', () => {
    const points = [...line({ x: 0, y: 0 }, { x: 100, y: 0 }), ...line({ x: 100, y: 0 }, { x: 100, y: 100 }).slice(1)]
    const simple = simplifyStroke(points, 1)
    expect(simple).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ])
  })
})

describe('grouping strokes into comments', () => {
  const open = { strokes: 1, bbox: { x: 100, y: 100, width: 50, height: 50 }, endedAt: 1_000 }

  it('joins a stroke drawn soon after and close by', () => {
    const next = { bbox: { x: 160, y: 100, width: 40, height: 10 }, startedAt: 1_500 }
    expect(joinsMark(open, next, 1)).toBe(true)
  })

  it('starts a new comment after a pause, far away or with none open', () => {
    const near = { bbox: { x: 160, y: 100, width: 40, height: 10 }, startedAt: 1_500 }
    expect(joinsMark(open, { ...near, startedAt: 1_000 + GROUP_WINDOW_MS + 1 }, 1)).toBe(false)
    expect(joinsMark(open, { ...near, bbox: { ...near.bbox, x: 150 + GROUP_GAP_PX + 5 } }, 1)).toBe(false)
    expect(joinsMark(null, near, 1)).toBe(false)
  })

  it('takes forty strokes in a row, and starts another comment with the next one', () => {
    const near = { bbox: { x: 160, y: 100, width: 40, height: 10 }, startedAt: 1_500 }
    expect(MAX_STROKES).toBe(40)
    expect(joinsMark({ ...open, strokes: MAX_STROKES - 1 }, near, 1)).toBe(true)
    expect(joinsMark({ ...open, strokes: MAX_STROKES }, near, 1)).toBe(false)
  })

  it('measures the gap on screen, so zooming out brings strokes together', () => {
    const next = { bbox: { x: 150 + 150, y: 100, width: 10, height: 10 }, startedAt: 1_200 }
    expect(joinsMark(open, next, 1)).toBe(false)
    expect(joinsMark(open, next, 0.5)).toBe(true)
  })
})

describe('hit-test', () => {
  it('reads a closed loop as enclosing the outermost element inside it', () => {
    const loop = circle(340, 30, 34, 22)
    expect(isLoop(loop)).toBe(true)
    const hit = hitTestStroke({ kind: 'pen', points: loop }, ELEMENTS)
    expect(hit.relation).toBe('encloses')
    expect(hit.elements.map((i) => ELEMENTS[i]!.elementId)).toEqual(['badge'])
  })

  it('reads a flat line over text as crossing that text, overshoot included', () => {
    const strike = line({ x: 10, y: 111 }, { x: 252, y: 109 })
    const hit = hitTestStroke({ kind: 'pen', points: strike }, ELEMENTS)
    expect(hit.relation).toBe('crosses')
    expect(hit.elements.map((i) => ELEMENTS[i]!.text)).toEqual(['+1,250 XP with your quests'])
  })

  it('reads a big X over a card as crossing the card, not a child in the middle', () => {
    const x = [...line({ x: 30, y: 210 }, { x: 310, y: 350 }), ...line({ x: 310, y: 210 }, { x: 30, y: 350 })]
    const hit = hitTestStroke({ kind: 'pen', points: x }, ELEMENTS)
    expect(hit.elements.map((i) => ELEMENTS[i]!.elementId)).toEqual(['card'])
  })

  it('reads an arrow as pointing at the element under its head', () => {
    const hit = hitTestStroke(
      {
        kind: 'arrow',
        points: [
          { x: 200, y: 520 },
          { x: 200, y: 426 },
        ],
      },
      ELEMENTS,
    )
    expect(hit).toEqual({ relation: 'points', elements: [6] })
  })

  it('finds nothing when the ink is over the page alone', () => {
    const hit = hitTestStroke({ kind: 'pen', points: line({ x: 20, y: 520 }, { x: 380, y: 560 }) }, ELEMENTS)
    expect(hit.elements).toEqual([])
  })

  it('names an element by its data-doop-id, else by its selector, never both', () => {
    const targets = elementTargets(
      'f1',
      [
        { kind: 'pen', points: circle(340, 30, 34, 22) },
        { kind: 'pen', points: line({ x: 10, y: 111 }, { x: 252, y: 109 }) },
        { kind: 'pen', points: circle(340, 30, 36, 24) },
      ],
      ELEMENTS,
    )
    expect(targets).toEqual([
      {
        frameId: 'f1',
        kind: 'element',
        relation: 'encloses',
        elementId: 'badge',
        tag: 'span',
        text: '164',
        bbox: { x: 320, y: 18, width: 40, height: 24 },
      },
      {
        frameId: 'f1',
        kind: 'element',
        relation: 'crosses',
        selector: 'main > p:nth-of-type(1)',
        tag: 'p',
        text: '+1,250 XP with your quests',
        bbox: { x: 20, y: 100, width: 220, height: 20 },
      },
    ])
  })

  it('targets a region of a pasted image, clipped to the image', () => {
    const target = imageRegionTarget('img', [{ kind: 'pen', points: circle(40, 40, 50, 30) }], {
      width: 300,
      height: 200,
    })
    expect(target).toMatchObject({ frameId: 'img', kind: 'image-region', relation: 'encloses' })
    expect(target!.bbox.x).toBe(0)
    expect(target!.bbox.y).toBe(0)
  })

  it('tells a pasted screenshot from an HTML design', () => {
    expect(isImageElementHtml(canvasImageHtml('/a/x.png', 'Shot'))).toBe(true)
    expect(isImageElementHtml('<html><body><h1>Hi</h1></body></html>')).toBe(false)
  })
})

describe('strokes across frames', () => {
  const frames = [
    { id: 'design', x: 0, y: 0, width: 400, height: 600 },
    { id: 'ref', x: 600, y: 0, width: 300, height: 200, image: true },
  ]

  it('records the frame a stroke ends on as a ref, with the area round the end', () => {
    const arrow = {
      kind: 'arrow' as const,
      points: [
        { x: 340, y: 30 },
        { x: 700, y: 100 },
      ],
    }
    expect(markFrame([arrow], frames)?.id).toBe('design')
    const refs = strokeRefs([arrow], frames)
    expect(refs).toEqual([{ frameId: 'ref', region: { x: 40, y: 40, width: 120, height: 120 }, image: true }])
  })

  it('keeps only the source end of a cross-frame stroke for the source frame', () => {
    const arrow = {
      kind: 'arrow' as const,
      points: [
        { x: 340, y: 30 },
        { x: 700, y: 100 },
      ],
    }
    const fromCanvas = {
      kind: 'pen' as const,
      points: [
        { x: 200, y: 700 },
        { x: 200, y: 426 },
      ],
    }
    expect(strokesOnFrame([arrow, fromCanvas], frames[0]!, frames)).toEqual([
      {
        kind: 'arrow',
        points: [
          { x: 700, y: 100 },
          { x: 340, y: 30 },
        ],
      },
      {
        kind: 'arrow',
        points: [
          { x: 200, y: 700 },
          { x: 200, y: 426 },
        ],
      },
    ])
  })
})

function mark(id: string, at: number, overrides: Partial<ElementComment> = {}): ElementComment {
  return {
    id,
    canvasId: 'c1',
    snippet: '',
    pageId: 'p1',
    x: 0,
    y: 0,
    from: 'bryan',
    text: '',
    at,
    reviewId: 'r1',
    intent: 'fix',
    ink: {
      color: 'red',
      strokes: [
        {
          kind: 'pen',
          points: [
            { x: 1, y: 1 },
            { x: 9, y: 9 },
          ],
        },
      ],
      bbox: { x: 1, y: 1, width: 8, height: 8 },
      frameId: 'f1',
      frameVersion: 5,
      local: [
        [
          { x: 1, y: 1 },
          { x: 9, y: 9 },
        ],
      ],
      localBbox: { x: 1, y: 1, width: 8, height: 8 },
    },
    targets: [],
    refs: [],
    ...overrides,
  }
}

describe('what is drawn, with a review or without', () => {
  const { reviewId: _reviewId, intent: _intent, ...plain } = mark('drawn', 40)
  const drawn: ElementComment = { ...plain, ink: { ...plain.ink!, color: undefined } }

  it('tells a drawing from the mark of a review, and from an answer', () => {
    expect([isMark(drawn), isReviewMark(drawn)]).toEqual([true, false])
    expect([isMark(mark('m', 1)), isReviewMark(mark('m', 1))]).toEqual([true, true])
    expect(isMark({ ...drawn, parentId: 'm' })).toBe(false)
  })

  it('gives a drawing no number, no colour and no intent', () => {
    expect([...markNumbers([drawn, mark('a', 10)])]).toEqual([['a', 1]])
    const summary = inkSummary(drawn as MarkComment, undefined, null)
    expect(summary).toMatchObject({ frame: 'f1', strokes: ['pen'] })
    for (const key of ['n', 'color', 'intent']) expect(summary).not.toHaveProperty(key)
  })

  it('knows the frame of a thread, clicked or drawn', () => {
    expect(commentFrameId(drawn)).toBe('f1')
    expect(commentFrameId({ ...drawn, ink: undefined, frameId: 'f2' })).toBe('f2')
  })
})

describe('numbering and the brief', () => {
  const review: Review = {
    id: 'r1',
    canvasId: 'c1',
    pageId: 'p1',
    status: 'sent',
    authorName: 'bryan',
    createdAt: 1,
    sentAt: Date.UTC(2026, 11, 20),
  }

  it('numbers marks per review in the order they were drawn', () => {
    const numbers = markNumbers([
      mark('b', 20),
      mark('a', 10),
      mark('other', 5, { reviewId: 'r2' }),
      { ...mark('reply', 30), parentId: 'a' },
    ])
    expect([...numbers]).toEqual([
      ['a', 1],
      ['b', 2],
      ['other', 1],
    ])
  })

  it('gives an agent one entry per mark, with its status and the answers of its thread', () => {
    expect(reviewHead(review)).toMatchObject({
      id: 'r1',
      status: 'sent',
      author: 'bryan',
      sentAt: '2026-12-20T00:00:00.000Z',
    })
    const frame = { name: 'Quests', updatedAt: 7 }
    const answer = { ...mark('r', 30), parentId: 'm1', text: 'which one?', from: 'Ann' }
    const entry = briefEntry(mark('m1', 10, { text: '0/1', intent: 'idea' }), 1, {
      box: null,
      frame,
      answers: [answer],
    })
    expect(entry).toMatchObject({ n: 1, commentId: 'm1', intent: 'idea', note: '0/1', status: 'open', replies: 1 })
    expect(entry).toMatchObject({ frame: 'f1', frameName: 'Quests', frameVersion: 5, frameChanged: true })
    expect(entry.answers).toMatchObject([{ commentId: 'r', author: 'Ann', text: 'which one?' }])
    const taken = briefEntry(mark('m2', 20, { text: 'remove', claimedBy: 'Claude Code' }), 2, { box: null, frame })
    expect(taken).toMatchObject({
      intent: 'fix',
      color: 'red',
      status: 'claimed',
      claimedBy: 'Claude Code',
      replies: 0,
    })
  })

  it('gives a comment left by a click its point, and neither a colour nor an intent', () => {
    const click = { ...mark('m1', 10), ink: undefined, intent: undefined, frameId: 'f1', x: 10.4, y: 20 }
    const entry = briefEntry(click, 1, { box: commentBox(click, undefined) })
    expect(entry).toMatchObject({ frame: 'f1', bbox: { x: 10, y: 20, width: 0, height: 0 }, strokes: [] })
    for (const key of ['color', 'intent', 'frameVersion']) expect(entry).not.toHaveProperty(key)
    expect(commentBox({ ...click, x: undefined, y: undefined }, undefined)).toBeNull()
  })

  it('keeps a mark box inside its frame when the ink runs on to another frame', () => {
    const arrow = mark('m1', 10)
    const ends = [
      { x: 80, y: 200 },
      { x: 840, y: 218 },
    ]
    arrow.ink = { ...arrow.ink!, local: [ends], turn: 0 }
    expect(commentBox(arrow, { x: 0, y: 0, width: 480, height: 440 })).toEqual({
      x: 80,
      y: 200,
      width: 400,
      height: 18,
    })
  })

  it('summarises a mark for get_comments without its points', () => {
    const m = mark('m1', 10, {
      targets: [
        {
          frameId: 'f1',
          kind: 'element',
          relation: 'encloses',
          elementId: 'badge',
          tag: 'span',
          text: '164',
          bbox: { x: 0, y: 0, width: 1, height: 1 },
        },
      ],
    })
    expect(isMark(m)).toBe(true)
    expect(inkSummary(m as MarkComment, 3, commentBox(m, undefined))).toEqual({
      n: 3,
      color: 'red',
      intent: 'fix',
      frame: 'f1',
      frameVersion: 5,
      strokes: ['pen'],
      bbox: { x: 1, y: 1, width: 8, height: 8 },
      targets: [{ kind: 'element', relation: 'encloses', elementId: 'badge', tag: 'span', text: '164' }],
      refs: [],
    })
  })
})
