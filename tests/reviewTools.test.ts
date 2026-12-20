import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import sharp from 'sharp'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Canvas, Frame } from '../shared/types.ts'

/* Review Ink end to end below the browser: marks are drawn through the
   action layer (persistence stubbed), sent, then read and worked over MCP.
   Rendering is stubbed with a plain white PNG of the frame's size, so the
   pictures get_review returns are the overlay itself. */
vi.mock('../server/db/persist.ts', () => ({
  saveFrame: () => {},
  saveFrameNow: async () => {},
  saveCanvas: () => {},
  saveTask: () => {},
  saveFeedback: () => {},
  saveComment: () => {},
  deleteComment: () => {},
  saveReview: () => {},
  deleteReview: () => {},
  saveActivity: () => {},
  saveDecision: () => {},
  saveProposal: () => {},
}))
vi.mock('../server/resident.ts', () => ({ onFeedback: () => {} }))
vi.mock('../server/distill.ts', () => ({ onDecision: () => {} }))
const rendered: Array<{ id: string; scale: number }> = []
vi.mock('../server/screenshot.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../server/screenshot.ts')>()),
  renderFrame: async (frame: Frame, scale: number) => {
    rendered.push({ id: frame.id, scale })
    return sharp({
      create: {
        width: Math.round(frame.width * scale),
        height: Math.round(frame.height * scale),
        channels: 4,
        background: '#ffffff',
      },
    })
      .png()
      .toBuffer()
  },
}))

const actions = await import('../server/actions.ts')
const { store } = await import('../server/store.ts')
const { buildMcpServer } = await import('../server/mcp.ts')
const { parseMarkInput } = await import('../server/reviewInput.ts')
const { overlaySvg, numberPath, numberWidth, badgeCenter } = await import('../server/reviewImages.ts')

const OWNER_ID = 'owner-1'
const PAGE = 'p1'

const DESIGN: Frame = {
  id: 'f1',
  canvasId: 'c1',
  pageId: PAGE,
  name: 'Quests',
  html: '<header data-doop-id="hdr"><span data-doop-id="badge">164</span></header>',
  x: 100,
  y: 100,
  width: 400,
  height: 300,
  createdAt: 0,
  updatedAt: 42,
  updatedBy: 'alice',
}

const SHOT: Frame = {
  ...DESIGN,
  id: 'img',
  name: 'Reference',
  html: '<html><body data-doop-canvas-element="true"><img data-doop-drawing="image" src="/x.png"></body></html>',
  x: 700,
  y: 100,
  width: 300,
  height: 200,
}

const CANVAS: Canvas = {
  id: 'c1',
  name: 'Review',
  ownerId: OWNER_ID,
  pages: [{ id: PAGE, name: 'Page 1' }],
  createdAt: 0,
  updatedAt: 0,
  frames: [DESIGN, SHOT],
}

interface CallResult {
  content: Array<{ type: string; text?: string; data?: string; mimeType?: string }>
  isError?: boolean
}

async function connect() {
  const server = buildMcpServer('Test Owner', OWNER_ID)
  const client = new Client({ name: 'review-ink-test', version: '1.0.0' })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  return {
    call: async (name: string, args: Record<string, unknown>) =>
      (await client.callTool({ name, arguments: args })) as unknown as CallResult,
    close: async () => {
      await client.close()
      await server.close()
    },
  }
}

function json(result: CallResult): Record<string, unknown> {
  return JSON.parse(result.content.find((b) => b.type === 'text')?.text ?? 'null') as Record<string, unknown>
}

/** Draw a mark the way the browser posts it: world points, the frame it is over, targets and refs. */
function draw(body: Record<string, unknown>) {
  const input = parseMarkInput({ pageId: PAGE, ...body }, (id) => store.getFrame(id))
  if ('error' in input) throw new Error(input.error)
  const mark = actions.addMark(CANVAS.id, input, 'Bryan', 'user-bryan')
  if (!mark) throw new Error('mark not added')
  return mark
}

function drawThree() {
  const circle = draw({
    color: 'red',
    frameId: DESIGN.id,
    note: 'too much info, play on the progress bar',
    strokes: [
      {
        kind: 'pen',
        points: [
          { x: 410, y: 110 },
          { x: 470, y: 112 },
          { x: 468, y: 150 },
          { x: 412, y: 148 },
          { x: 411, y: 112 },
        ],
      },
    ],
    targets: [
      {
        frameId: DESIGN.id,
        kind: 'element',
        relation: 'encloses',
        elementId: 'badge',
        tag: 'span',
        text: '164',
        bbox: { x: 320, y: 18, width: 40, height: 24 },
      },
    ],
  })
  const strike = draw({
    color: 'red',
    frameId: DESIGN.id,
    strokes: [
      {
        kind: 'pen',
        points: [
          { x: 120, y: 210 },
          { x: 330, y: 208 },
        ],
      },
    ],
    targets: [
      {
        frameId: DESIGN.id,
        kind: 'element',
        relation: 'crosses',
        selector: 'main > p',
        tag: 'p',
        text: '+1,250 XP',
        bbox: { x: 20, y: 100, width: 220, height: 20 },
      },
    ],
  })
  const arrow = draw({
    color: 'blue',
    frameId: DESIGN.id,
    note: 'next level like this',
    strokes: [
      {
        kind: 'arrow',
        points: [
          { x: 300, y: 350 },
          { x: 800, y: 200 },
        ],
      },
    ],
    refs: [{ frameId: SHOT.id, region: { x: 40, y: 40, width: 120, height: 120 }, image: true }],
  })
  return { circle, strike, arrow }
}

beforeEach(() => {
  vi.restoreAllMocks()
  rendered.length = 0
  actions.wire(
    () => {},
    () => {},
  )
  actions.hydrateLogs({
    tasks: new Map(),
    feedback: new Map(),
    comments: new Map([[CANVAS.id, []]]),
    activity: new Map(),
    decisions: new Map(),
    proposals: new Map(),
    reviews: new Map([[CANVAS.id, []]]),
  })
  vi.spyOn(store, 'getCanvas').mockImplementation((id) => (id === CANVAS.id ? CANVAS : undefined))
  vi.spyOn(store, 'getFrame').mockImplementation((id) => CANVAS.frames.find((f) => f.id === id))
  /* a sent review writes frame statuses (the review loop): onto the fixtures, without a new revision */
  for (const frame of CANVAS.frames) delete frame.approval
  vi.spyOn(store, 'updateFrame').mockImplementation((id, patch) => {
    const frame = CANVAS.frames.find((f) => f.id === id)
    return frame && Object.assign(frame, patch)
  })
  vi.spyOn(actions, 'heartbeatAgent').mockImplementation(() => {})
})

describe('drawing marks into a draft review', () => {
  it('keeps the ink in world and frame px, with the frame revision, and never touches the frame', () => {
    const before = DESIGN.html
    const { circle } = drawThree()
    expect(circle.ink).toMatchObject({
      color: 'red',
      frameId: 'f1',
      frameVersion: 42,
      bbox: { x: 410, y: 110, width: 60, height: 40 },
      localBbox: { x: 310, y: 10, width: 60, height: 40 },
    })
    expect(circle.intent).toBe('fix')
    expect(circle).toMatchObject({ pageId: PAGE, x: 410, y: 110 })
    expect(DESIGN.html).toBe(before)
  })

  it('puts every mark of one author and page in one draft review, numbered in order', () => {
    const { circle, strike, arrow } = drawThree()
    const [review] = actions.getReviews(CANVAS.id)
    expect(review).toMatchObject({ status: 'draft', authorName: 'Bryan', pageId: PAGE })
    expect([circle, strike, arrow].map((m) => m.reviewId)).toEqual([review!.id, review!.id, review!.id])
    expect(actions.reviewMarks(review!).map((m) => m.id)).toEqual([circle.id, strike.id, arrow.id])
    expect(arrow.intent).toBe('idea')
  })

  it('lets a draft mark change note and intent, or go, and drops a review left empty', () => {
    const { circle, strike, arrow } = drawThree()
    expect(actions.updateMark(strike.id, { note: 'remove it', intent: 'keep' })).toMatchObject({
      text: 'remove it',
      intent: 'keep',
    })
    expect(actions.deleteMark(circle.id)).toBe(true)
    expect(actions.findComment(circle.id)).toBeUndefined()
    actions.deleteMark(strike.id)
    actions.deleteMark(arrow.id)
    expect(actions.getReviews(CANVAS.id)).toEqual([])
  })

  it('refuses a mark on a frame of another canvas', () => {
    const input = parseMarkInput(
      { pageId: PAGE, color: 'red', frameId: 'elsewhere', strokes: [{ kind: 'pen', points: [{ x: 0, y: 0 }] }] },
      (id) => store.getFrame(id),
    )
    expect(input).toEqual({ error: 'frame not found on this canvas' })
  })
})

describe('@mentions in mark notes', () => {
  it("tells the people a sent mark mentions, and reads a name like an agent's as the person's", async () => {
    const { onCanvasEvent } = await import('../server/events.ts')
    const { resolvePersonMentions } = await import('../shared/personMentions.ts')
    const { circle, strike } = drawThree()
    const people = [{ id: 'u-fan', name: 'Doop Fan' }]
    actions.updateMark(circle.id, { note: '@Doop Fan can you check this' })
    actions.updateMark(strike.id, { note: '@ux tighten the spacing' })
    const review = actions.getReviews(CANVAS.id)[0]!
    const mentions = new Map(
      actions.reviewMarks(review).map((mark) => [mark.id, resolvePersonMentions(mark.text, people)] as const),
    )
    const created: { id: string; mentions?: string[] }[] = []
    const stop = onCanvasEvent((_canvasId, event) => {
      if (event.type === 'comment.created') created.push({ id: event.comment.id, mentions: event.mentions })
    })
    try {
      actions.sendReview(review.id, 'Bryan', { wakeResident: false, mentions })
    } finally {
      stop()
    }
    expect(created.find((c) => c.id === circle.id)?.mentions).toEqual(['u-fan'])
    expect(created.find((c) => c.id === strike.id)?.mentions).toBeUndefined()
    /* `@Doop Fan` is the person, so the mark keeps the default agent */
    expect(actions.findComment(circle.id)?.targetAgent).toBeUndefined()
    expect(actions.findComment(strike.id)?.targetAgent).toBe('UX Lead')
  })
})

describe('get_review and get_comments', () => {
  it('keeps drafts away from agents', async () => {
    drawThree()
    const { call, close } = await connect()
    try {
      const review = json(await call('get_review', { canvas_id: CANVAS.id }))
      expect(review.review).toBeNull()
      const comments = json(await call('get_comments', { canvas_id: CANVAS.id })) as unknown as unknown[]
      expect(comments).toEqual([])
    } finally {
      await close()
    }
  })

  it('serves the sent review: a numbered brief, a picture per frame and a close-up per mark', async () => {
    const { circle, strike, arrow } = drawThree()
    const review = actions.getReviews(CANVAS.id)[0]!
    expect(actions.sendReview(review.id, 'Bryan')?.status).toBe('sent')
    expect(actions.findComment(circle.id)?.forAgent).toBe(true)
    const { call, close } = await connect()
    try {
      const result = await call('get_review', { canvas_id: CANVAS.id })
      const brief = json(result) as { review: { id: string }; marks: Array<Record<string, unknown>> }
      expect(brief.review.id).toBe(review.id)
      expect(brief.marks.map((m) => [m.n, m.commentId, m.intent, m.color, m.frame, m.frameVersion, m.status])).toEqual([
        [1, circle.id, 'fix', 'red', 'f1', 42, 'open'],
        [2, strike.id, 'fix', 'red', 'f1', 42, 'open'],
        [3, arrow.id, 'idea', 'blue', 'f1', 42, 'open'],
      ])
      expect(brief.marks[0]).toMatchObject({
        note: 'too much info, play on the progress bar',
        targets: [{ elementId: 'badge', relation: 'encloses', tag: 'span', text: '164' }],
      })
      expect(brief.marks[2]).toMatchObject({ refs: [{ frameId: 'img', image: true }] })
      const images = result.content.filter((b) => b.type === 'image')
      const captions = result.content.filter((b) => b.type === 'text').map((b) => b.text ?? '')
      /* the design with marks 1–3 and the reference with mark 3's ref, then a close-up per mark on the design */
      expect(images).toHaveLength(2 + 3)
      expect(captions.some((c) => c.startsWith('Frame “Quests” (f1), 400×300: marks 1, 2, 3'))).toBe(true)
      expect(captions.some((c) => c.startsWith('Frame “Reference” (img), 300×200: marks 3 (ref)'))).toBe(true)
      expect(captions.filter((c) => /^Mark \d close-up \(2×\)/.test(c))).toHaveLength(3)
      expect(rendered).toEqual([
        { id: 'f1', scale: 2 },
        { id: 'img', scale: 2 },
      ])
      const overview = await sharp(Buffer.from(images[0]!.data!, 'base64')).metadata()
      expect([overview.width, overview.height]).toEqual([800, 600])

      const comments = json(await call('get_comments', { canvas_id: CANVAS.id })) as unknown as Array<
        Record<string, unknown>
      >
      const listed = comments.find((c) => c.id === circle.id)!
      expect(listed.review_id).toBe(review.id)
      expect(listed.ink).toMatchObject({ n: 1, color: 'red', intent: 'fix', frame: 'f1', strokes: ['pen'] })
      expect(listed).not.toHaveProperty('targets')
      expect(JSON.stringify(listed)).not.toContain('"points"')

      const onFrame = json(await call('get_comments', { canvas_id: CANVAS.id, frame_id: 'f1' })) as unknown as unknown[]
      expect(onFrame).toHaveLength(3)
    } finally {
      await close()
    }
  })

  it('announces a sent review on the canvas event bus, for webhooks', async () => {
    const { onCanvasEvent } = await import('../server/events.ts')
    const heard: { canvasId: string; type: string; marks?: number; by?: string }[] = []
    const off = onCanvasEvent((canvasId, event) => {
      if (event.type === 'review.sent')
        heard.push({ canvasId, type: event.type, marks: event.marks.length, by: event.by })
    })
    try {
      drawThree()
      const review = actions.getReviews(CANVAS.id)[0]!
      actions.sendReview(review.id, 'Bryan')
      expect(heard).toEqual([{ canvasId: CANVAS.id, type: 'review.sent', marks: 3, by: 'Bryan' }])
    } finally {
      off()
    }
  })

  it('works a mark with reply_to_comment and resolve_comment, and finishes the review', async () => {
    const { circle, strike, arrow } = drawThree()
    const review = actions.getReviews(CANVAS.id)[0]!
    actions.sendReview(review.id, 'Bryan')
    const { call, close } = await connect()
    try {
      const reply = json(
        await call('reply_to_comment', {
          canvas_id: CANVAS.id,
          comment_id: arrow.id,
          text: 'Which bar?',
          agent_name: 'Claude Code',
        }),
      )
      expect(reply).toMatchObject({ parentId: arrow.id, reviewId: review.id })
      for (const mark of [circle, strike, arrow]) {
        const resolved = await call('resolve_comment', {
          canvas_id: CANVAS.id,
          comment_id: mark.id,
          agent_name: 'Claude Code',
        })
        expect(resolved.isError).toBeFalsy()
      }
      expect(actions.findReview(review.id)?.status).toBe('done')
      expect(json(await call('get_review', { canvas_id: CANVAS.id })).review).toBeNull()
      const earlier = json(
        await call('get_review', { canvas_id: CANVAS.id, review_id: review.id, include_images: false }),
      )
      expect((earlier.marks as Array<{ status: string }>).map((m) => m.status)).toEqual([
        'resolved',
        'resolved',
        'resolved',
      ])
    } finally {
      await close()
    }
  })

  it('claims the open marks only when asked, for the named agent', async () => {
    const { circle, strike } = drawThree()
    const review = actions.getReviews(CANVAS.id)[0]!
    actions.sendReview(review.id, 'Bryan', { wakeResident: false })
    actions.resolveComment(strike.id, 'Bryan')
    const { call, close } = await connect()
    try {
      const read = json(await call('get_review', { canvas_id: CANVAS.id, include_images: false }))
      expect((read.marks as Array<{ status: string }>).map((m) => m.status)).toEqual(['open', 'resolved', 'open'])
      expect((await call('get_review', { canvas_id: CANVAS.id, claim: true })).isError).toBe(true)
      const taken = json(
        await call('get_review', {
          canvas_id: CANVAS.id,
          include_images: false,
          claim: true,
          agent_name: 'Claude Code',
        }),
      )
      expect((taken.marks as Array<{ status: string }>).map((m) => m.status)).toEqual([
        'claimed',
        'resolved',
        'claimed',
      ])
      expect(actions.findComment(circle.id)?.claimedBy).toBe('Claude Code')
      expect(actions.findComment(strike.id)?.claimedBy).toBeUndefined()
    } finally {
      await close()
    }
  })

  it('refuses a draft review by id', async () => {
    drawThree()
    const review = actions.getReviews(CANVAS.id)[0]!
    const { call, close } = await connect()
    try {
      const result = await call('get_review', { canvas_id: CANVAS.id, review_id: review.id })
      expect(result.isError).toBe(true)
    } finally {
      await close()
    }
  })
})

describe('the overlay', () => {
  it('draws each mark with its number in the badge, the same number as the brief', () => {
    const { circle, strike } = drawThree()
    const svg = overlaySvg(DESIGN, [
      { n: 1, color: 'red', ink: circle.ink! },
      { n: 2, color: 'red', ink: strike.ink! },
    ])
    const at = badgeCenter(circle.ink!.localBbox!, DESIGN)
    expect(svg).toContain(numberPath(1, at.x, at.y, 12).slice(0, 12))
    expect(svg.match(/<circle /g)).toHaveLength(2)
    expect(svg).toContain('stroke="#e5322d"')
  })

  it('draws a number as plain digit paths inside its box, one glyph per digit', () => {
    for (const n of [1, 7, 12, 20, 99]) {
      const d = numberPath(n, 100, 50, 12)
      expect(d.match(/M/g)).toHaveLength(String(n).length)
      const values = (d.match(/-?\d*\.?\d+/g) ?? []).map(Number)
      const half = numberWidth(n, 12) / 2
      /* x values stay inside the number's width, y values inside its height */
      const inside = (v: number) => (v > 100 - half - 1 && v < 100 + half + 1) || (v >= 44 && v <= 56)
      expect(values.filter((v) => !inside(v))).toEqual([])
    }
    expect(numberPath(2, 0, 0, 14)).not.toBe(numberPath(3, 0, 0, 14))
  })

  it('puts a badge outside the corner of its ink, inside the frame', () => {
    expect(badgeCenter({ x: 100, y: 100, width: 50, height: 20 }, DESIGN)).toEqual({ x: 91, y: 91 })
    expect(badgeCenter({ x: 2, y: 2, width: 50, height: 20 }, DESIGN)).toEqual({ x: 14, y: 14 })
  })
})
