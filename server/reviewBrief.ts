import * as actions from './actions.ts'
import { changedSince } from './changedWords.ts'
import type { Choice } from './commentChoice.ts'
import { findThings, oneOfSeveral, type FoundThing } from './frameCode.ts'
import type { ThingRef } from './elementIds.ts'
import { thingOf, type ReadComment } from './reviewWords.ts'
import { sketchForAgent } from './sketchBrief.ts'
import { store } from './store.ts'
import { renderFrame, renderFrameWithBoxes, type FrameBox } from './screenshot.ts'
import { renderedHeight } from './renderLimits.ts'
import {
  cropMark,
  drawOverlay,
  fitImage,
  placePicture,
  type OverlayMark,
  type OverlayPin,
  type OverlayRef,
} from './reviewImages.ts'
import { isAskId, isResident, keptFor } from '../shared/asks.ts'
import { commentBox, commentPageId, inkOnFrame } from '../shared/commentPlace.ts'
import { aloneToAgent, bareTarget, isWholeFrame, shownToAgent } from '../shared/commentFacts.ts'
import { isTogether } from '../shared/commentThings.ts'
import { elementCommentPosition, isWaiting } from '../shared/comments.ts'
import { elementIdSelector } from '../shared/elementId.ts'
import { quoted } from '../shared/markWords.ts'
import { NOT_ON_THE_PAGE } from '../shared/pageThings.ts'
import { canvasPages, framePageId, pageFrames } from '../shared/pages.ts'
import {
  briefEntry,
  commentFrameId,
  isOnItsInk,
  markNumbers,
  padBox,
  reviewHead,
  roundBox,
  unionBox,
  type BriefEntry,
  type BriefFrame,
  type BriefTarget,
  type InkBox,
  type InkPoint,
  type MarkColor,
  type MarkTarget,
  type Review,
} from '../shared/reviewInk.ts'
import type { Canvas, ElementComment, Frame } from '../shared/types.ts'

/**
 * What `get_review` answers for the comments that were chosen (commentChoice.ts): the
 * JSON, one entry for each, then the same in words with the code (reviewWords.ts), then
 * the pictures: per frame one with all of its comments, and a close-up of each. The
 * numbers are the same in the three.
 */

export interface RenderedFrame {
  png: Buffer
  /** the boxes of the elements asked for, by selector */
  boxes: ReadonlyMap<string, FrameBox>
}
export type RenderFn = (frame: Frame, scale: number, selectors: readonly string[]) => Promise<RenderedFrame>

const renderWithBoxes: RenderFn = async (frame, scale, selectors) =>
  selectors.length
    ? renderFrameWithBoxes(frame, scale, selectors)
    : { png: await renderFrame(frame, scale), boxes: new Map() }

export interface ReviewImage {
  caption: string
  png: Buffer
}

/** Overviews are kept to the long edge vision models read at full detail. */
const OVERVIEW_EDGE = 1568
const MAX_FRAMES = 6
const MAX_CROPS = 20

/** A review or an ask that an agent may read: sent or done, never a draft. */
export function readableReview(canvasId: string, reviewId: string): Review | undefined {
  const review = actions.findReview(reviewId)
  return review && review.canvasId === canvasId && review.status !== 'draft' ? review : undefined
}

const MAX_REVIEWS = 10

/** Whether `reviews` has it: an old review that was sent, or an ask of an outside agent. An
 *  ask of Diazo is not there, nor one that an agent wrote for the comments it took by itself,
 *  which nobody sent, nor one with no comment left on the canvas: `diazo wait` wakes
 *  on the newest, in every version installed, and nobody outside has anything to do. */
function isForOutside(review: Review): boolean {
  if (!isAskId(review.id)) return review.status !== 'draft'
  return !!review.sentAt && !isResident(actions.askedAgent(review)) && actions.reviewMarks(review).length > 0
}

/** The reviews an agent could ask for, newest first: the last ones, and every one that waits. */
export function sentReviews(canvasId: string) {
  return actions
    .getReviews(canvasId)
    .filter(isForOutside)
    .map((review) => ({ review, waiting: actions.reviewMarks(review).filter(isWaiting).length }))
    .sort((a, b) => (b.review.sentAt ?? 0) - (a.review.sentAt ?? 0))
    .filter(({ waiting }, i) => i < MAX_REVIEWS || waiting > 0)
    .map(({ review: r, waiting }) => {
      const marks = actions.reviewMarks(r)
      const agent = actions.askedAgent(r)
      return {
        id: r.id,
        status: r.status,
        author: r.authorName,
        sentAt: r.sentAt ? new Date(r.sentAt).toISOString() : undefined,
        marks: marks.length,
        open: marks.filter((m) => !m.resolvedAt).length,
        /* an ask: who was asked, and how many of its comments nobody has begun */
        ...(agent ? { agent, waiting } : {}),
      }
    })
}

/** Each frame the comments are on, with its status now (the review loop moves it: Ready
 *  for review once its last open comment is solved). */
function frameStatuses(canvasId: string, reads: readonly ReadComment[]) {
  const ids = new Set(reads.flatMap((r) => (r.entry.frame ? [r.entry.frame] : [])))
  const roots = actions.getComments(canvasId).filter((c) => !c.parentId && !c.resolvedAt)
  return [...ids].flatMap((id) => {
    const frame = store.getFrame(id)
    if (!frame) return []
    const view = actions.frameStatusView(frame)
    return [
      {
        id: frame.id,
        name: frame.name,
        status: view.status,
        statusCategory: view.statusCategory,
        /* the marks of the reviews that were sent, as before; every comment beside it */
        openMarks: actions.openMarksOn(frame.canvasId, frame.id).length,
        openComments: roots.filter((c) => commentFrameId(c) === id).length,
      },
    ]
  })
}

const briefFrame = ({ name, updatedAt }: Frame): BriefFrame => ({ name, updatedAt })

/** The things of a comment, as it kept them. A click has the id of its thing, or, when the
 *  thing had left before it came, what it was: no way to it, so it is never found. */
function thingsOf(comment: ElementComment, frame?: Frame): ThingRef[] {
  const isUnchanged = isOnItsInk(comment) && !!frame && comment.ink.frameVersion === frame.updatedAt
  /* one for each target, so that the two lists go together: the whole frame is no element */
  if (isTogether(comment))
    return (comment.targets ?? []).map((t) =>
      isElement(t) ? { ...t, ...(isOnItsInk(comment) ? { isUnchanged } : {}), group: comment.id } : {},
    )
  if (!isOnItsInk(comment)) return comment.elementId ? [{ elementId: comment.elementId }] : targetsIn(comment)
  return targetsIn(comment).map((target) => ({ ...target, isUnchanged }))
}

const targetsIn = (comment: ElementComment) => (comment.targets ?? []).filter(isElement)

/** An element of a frame, and not the whole of it. */
const isElement = (target: MarkTarget) => target.kind === 'element' && !isWholeFrame(target)

function clickedTarget(comment: ElementComment, found: FoundThing | undefined): BriefTarget[] {
  if (!comment.frameId) return []
  if (!comment.elementId)
    return (comment.targets ?? []).filter(isElement).map((t) => ({ ...bareTarget(t), relation: 'clicked' }))
  const { frameId, elementId } = comment
  const seen = found && { tag: found.tag, ...(found.text ? { text: found.text } : {}) }
  return [{ frameId, elementId, kind: 'element', relation: 'clicked', ...seen }]
}

/** The things that its author put together, each with what is said of it. */
function togetherTargets(comment: ElementComment): BriefTarget[] {
  return (comment.targets ?? []).map((target) => {
    const shows = aloneToAgent(target)
    const { relation, ...thing } = bareTarget(target)
    return { ...thing, relation: target.click ? 'clicked' : relation, ...(shows ? { shows } : {}) } as BriefTarget
  })
}

function targetsOf(comment: ElementComment, first: FoundThing | undefined): BriefTarget[] {
  if (isTogether(comment)) return togetherTargets(comment)
  return isOnItsInk(comment) ? (comment.targets ?? []).map(bareTarget) : clickedTarget(comment, first)
}

/** Read the chosen comments. Every frame they are on is read once. */
export function readComments(canvas: Canvas, comments: readonly ElementComment[], review?: Review): ReadComment[] {
  const found = new Map<string, FoundThing | undefined>()
  const key = (comment: ElementComment, i: number) => `${comment.id} ${i}`
  for (const frameId of new Set(comments.flatMap((c) => commentFrameId(c) ?? []))) {
    const frame = store.getFrame(frameId)
    if (!frame) continue
    const asked = comments
      .filter((c) => commentFrameId(c) === frameId)
      .flatMap((c) => thingsOf(c, frame).map((thing, i) => ({ key: key(c, i), thing })))
    const things = findThings(
      frame,
      asked.map((a) => a.thing),
    )
    asked.forEach((a, i) => found.set(a.key, things[i]))
  }
  /* the marks of a review keep the numbers it had */
  const numbers = review && !isAskId(review.id) ? markNumbers(actions.getComments(canvas.id)) : undefined
  const pages = canvasPages(canvas)
  return comments.map((comment, i) => {
    const frameId = commentFrameId(comment)
    const frame = frameId ? store.getFrame(frameId) : undefined
    const things = thingsOf(comment).map((_, k) => found.get(key(comment, k)))
    const pageName = frame ? undefined : pages.find((p) => p.id === commentPageId(canvas, comment))?.name
    /* a click whose thing left the frame has no pin, so it has no place either. One that
       came after its thing had left is on its frame, at its point */
    const pinned = isTogether(comment) ? things.at(-1) : things[0]
    const hasNoPin = !isOnItsInk(comment) && comment.elementId !== undefined && !pinned
    return {
      comment,
      entry: briefEntry(comment, numbers?.get(comment.id) ?? i + 1, {
        box: hasNoPin ? null : commentBox(comment, frame),
        ...(frame ? { frame: briefFrame(frame) } : {}),
        targets: targetsOf(comment, things[0]),
        answers: actions.commentThread(comment).filter((c) => c.id !== comment.id),
      }),
      things,
      ...(pageName ? { pageName } : {}),
      isHidden: !!frame?.hidden,
      isUnfinished: actions.isUnfinished(comment.id),
      isGone: actions.hasThingLeft(comment),
      left: actions.whichLeft(comment),
      isDrawnNow: !!frame && actions.isDrawnInPieces(frame.id),
    }
  })
}

/** The same, without the code of a thing that may be another one. When a frame changed after
 *  a drawing, the one element that has its id may be what is left of several: the history of
 *  the frame says so. Apart from the reading, which waits for nothing. */
export async function withoutDoubt(reads: readonly ReadComment[]): Promise<ReadComment[]> {
  const seen = reads.map((read) => {
    const frame = read.entry.frame && read.entry.frameChanged ? store.getFrame(read.entry.frame) : undefined
    return { read, on: frame && { frameId: frame.id, html: frame.html, version: read.entry.frameVersion } }
  })
  return Promise.all(
    seen.map(async ({ read, on }) => {
      if (!on) return read
      const targets = isTogether(read.comment) ? (read.comment.targets ?? []) : targetsIn(read.comment)
      const things = await Promise.all(
        read.things.map(async (thing, i) => {
          const target = targets[i]
          if (!thing || thing.isOneOfSeveral || !target) return thing
          return (await actions.isStillItsThing(target, on)) ? thing : oneOfSeveral(target)
        }),
      )
      return { ...read, things }
    }),
  )
}

const placeOf = (comment: ElementComment) => ({
  commentId: comment.id,
  frame: commentFrameId(comment) ?? null,
})

const HOW_A_REVIEW_WORKS =
  'Each mark is a comment thread: commentId is its id. red/fix = change it as the note says (no note on a strike or cross = remove it); green/keep = do not regress it; blue/idea = a question, reply_to_comment before changing anything. After a fix, run check_frame on the frame and clear what it reports. Resolve each mark with resolve_comment once done: when a frame in Changes requested has no open comment left, drawn or left by a click, it moves to Ready for review (frames lists each frame’s status). Never set Approved yourself.'

const HOW_AN_ASK_WORKS =
  'A person asked one agent for these comments, and nobody else takes them. Each mark is a comment thread: commentId is its id. Take them with claim and your agent_name, change what each one says, and when two readings are possible ask with reply_to_comment (choices). After a change, run check_frame on the frame and clear what it reports. Close each comment with resolve_comment once done: when a frame in Changes requested has no open comment left, it moves to Ready for review (frames lists each frame’s status). Never set Approved yourself.'

/** What it shows and what that means, for one that has its facts. */
const shown = (comment: ElementComment): { shows?: string } => {
  const shows = shownToAgent(comment)
  return shows ? { shows } : {}
}

/** One entry of the JSON. */
type BriefMark = BriefEntry & { shows?: string; thing?: typeof NOT_ON_THE_PAGE; unfinished?: true } & ReturnType<
    typeof changedSince
  >

/** The first text. `diazo wait` reads this one, in every version installed: `review`,
 *  `marks`, `frames` and `reviews` keep their names, their types and their meaning. */
export function answerJson(canvas: Canvas, reads: readonly ReadComment[], choice: Choice, review?: Review) {
  return {
    review: review ? reviewHead(review, actions.askedAgent(review)) : null,
    marks: reads.map(({ comment, entry, isUnfinished, isGone }): BriefMark => ({
      ...entry,
      ...shown(comment),
      ...(isGone ? { thing: NOT_ON_THE_PAGE } : {}),
      ...changedSince(comment),
      ...sketchForAgent(comment, entry.frame ? store.getFrame(entry.frame) : undefined),
      ...(isUnfinished ? { unfinished: true } : {}),
    })),
    frames: frameStatuses(canvas.id, reads),
    reviews: sentReviews(canvas.id),
    withAnotherAgent: choice.withAnother.map((c) => {
      const asked = keptFor(c)
      return {
        ...placeOf(c),
        claimedBy: c.claimedBy,
        ...(asked ? { asked } : {}),
        ...(choice.withNamesake.has(c.id) ? { forAnotherAccount: true } : {}),
      }
    }),
    notInThisAnswer: choice.others.map(placeOf),
    ...(review ? { how: isAskId(review.id) ? HOW_AN_ASK_WORKS : HOW_A_REVIEW_WORKS } : {}),
  }
}

/** Draw at 2× when the whole frame fits the render budget, else at 1×. */
function renderScale(frame: Frame): number {
  return renderedHeight(frame, 2) >= Math.round(frame.height) ? 2 : 1
}

/** The frames the pictures cover, in the order of the comments. */
function framesOf(reads: readonly ReadComment[]): string[] {
  return [...new Set(reads.flatMap(({ entry: e }) => [...(e.frame ? [e.frame] : []), ...e.refs.map((r) => r.frameId)]))]
}

/** Ink without a colour is red here: the yellow of the page is not seen on a light one. */
const colorOf = ({ entry }: ReadComment): MarkColor => entry.color ?? 'red'

/** A drawing where it is now: in the px of its frame, or of the canvas off every frame. */
function overlayMark(read: ReadComment, frame?: Frame): OverlayMark[] {
  const { comment, entry } = read
  if (!isOnItsInk(comment)) return []
  const strokes = frame ? inkOnFrame(comment.ink, frame) : comment.ink.strokes
  return [{ n: entry.n, color: colorOf(read), strokes }]
}

/** A click as its picture shows it. The page that was rendered says where its thing is, and
 *  so where its pin is on the canvas: on the point while the thing has not moved, else at
 *  its corner, where the number of the box is. One whose thing shows nowhere has no pin. */
function overlayPin(read: ReadComment, boxes: ReadonlyMap<string, FrameBox>): OverlayPin[] {
  const { comment, entry } = read
  if (isOnItsInk(comment)) return []
  const own = { n: entry.n, color: colorOf(read) }
  const { x, y, elementId } = comment
  if (!elementId) return x === undefined || y === undefined ? [] : [{ ...own, at: { x, y } }]
  const box = boxes.get(elementIdSelector(elementId))
  if (!box) return []
  const at = elementCommentPosition(comment, box)
  const isOnPoint = at && at.x === x && at.y === y
  return [{ ...own, box, ...(isOnPoint ? { at } : {}) }]
}

/** The things that a picture has a box for beside the pin: those its author added. */
function besidePin(comment: ElementComment): string[] {
  if (!isTogether(comment)) return []
  const pinned = isOnItsInk(comment) ? undefined : comment.elementId
  return (comment.targets ?? []).flatMap(({ elementId, click }) =>
    elementId && elementId !== pinned && (click || !isOnItsInk(comment)) ? [elementIdSelector(elementId)] : [],
  )
}

const pointBox = ({ x, y }: InkPoint): InkBox => ({ x, y, width: 0, height: 0 })

/** The point of a pin: where one clicked, else the corner of its thing. */
function placeOfPin(pin: OverlayPin | undefined): InkBox | null {
  const at = pin?.at ?? pin?.box
  return at ? roundBox(pointBox(at)) : null
}

/** How far around the point of a click its picture goes, when it is on no element. */
const AROUND_A_POINT = 120

function closeUpBox({ comment, entry }: ReadComment, pin: OverlayPin | undefined): InkBox | undefined {
  if (!pin) return isOnItsInk(comment) ? (entry.bbox ?? undefined) : undefined
  if (pin.box) return pin.box
  return pin.at && padBox(pointBox(pin.at), AROUND_A_POINT)
}

export interface ReviewPictures {
  images: ReviewImage[]
  notes: string[]
  /** where the page that was rendered has the clicks on a thing, by comment: it knows
   *  better than the point that was saved. Null is a thing that shows nowhere */
  places: ReadonlyMap<string, InkBox | null>
}

export async function reviewImages(
  canvas: Canvas,
  reads: readonly ReadComment[],
  { isReview = false, render = renderWithBoxes }: { isReview?: boolean; render?: RenderFn } = {},
): Promise<ReviewPictures> {
  const images: ReviewImage[] = []
  const places = new Map<string, InkBox | null>()
  const notes: string[] = []
  const noun = isReview ? 'Mark' : 'Comment'
  const frameIds = framesOf(reads)
  if (frameIds.length > MAX_FRAMES) notes.push(`Pictures cover the first ${MAX_FRAMES} of ${frameIds.length} frames.`)
  let crops = 0
  for (const frameId of frameIds.slice(0, MAX_FRAMES)) {
    const live = store.getFrame(frameId)
    if (!live) {
      notes.push(`Frame ${frameId} is gone, so it has no picture.`)
      continue
    }
    const frame = { ...live }
    const here = reads.filter((r) => r.entry.frame === frameId)
    const refs: OverlayRef[] = reads.flatMap((r) =>
      r.entry.refs.filter((ref) => ref.frameId === frameId).map((ref) => ({ n: r.entry.n, color: colorOf(r), ref })),
    )
    const selectors = here.flatMap(({ comment }) => [
      ...(!isOnItsInk(comment) && comment.elementId ? [elementIdSelector(comment.elementId)] : []),
      ...besidePin(comment),
    ])
    const scale = renderScale(frame)
    const pins = new Map<ReadComment, OverlayPin>()
    const others = new Map<ReadComment, OverlayPin[]>()
    let overlaid: Buffer
    try {
      const { png, boxes } = await render(frame, scale, selectors)
      for (const read of here) {
        const [pin] = overlayPin(read, boxes)
        if (pin) pins.set(read, pin)
        others.set(
          read,
          besidePin(read.comment).flatMap((selector) => {
            const box = boxes.get(selector)
            return box ? [{ n: read.entry.n, color: colorOf(read), box }] : []
          }),
        )
        if (!isOnItsInk(read.comment) && read.comment.elementId) places.set(read.comment.id, placeOfPin(pin))
      }
      const marks = here.flatMap((read) => overlayMark(read, frame))
      overlaid = await drawOverlay(png, frame, scale, marks, refs, [...pins.values(), ...[...others.values()].flat()])
    } catch (e) {
      notes.push(`Frame ${quoted(frame.name)} could not be rendered: ${e instanceof Error ? e.message : String(e)}`)
      continue
    }
    const numbers = [...here.map((r) => `${r.entry.n}`), ...refs.map((r) => `${r.n} (ref)`)].join(', ')
    const changed = here.some((r) => r.entry.frameChanged)
    images.push({
      caption: `Frame ${quoted(frame.name)} (${frame.id}), ${frame.width}×${frame.height}: ${noun.toLowerCase()}s ${numbers}${changed ? ' — the frame changed since some of the ink was drawn' : ''}`,
      png: await fitImage(overlaid, OVERVIEW_EDGE),
    })
    for (const read of here) {
      const own = closeUpBox(read, pins.get(read))
      /* all its things are in its picture */
      const box = own && unionBox([own, ...(others.get(read) ?? []).flatMap((other) => other.box ?? [])])
      if (!box || crops >= MAX_CROPS) continue
      const crop = await cropMark(overlaid, box, scale)
      if (!crop) continue
      crops++
      images.push({
        caption: `${noun} ${read.entry.n} close-up (${scale}×) on ${quoted(frame.name)}: ${thingOf(read)}`,
        png: crop,
      })
    }
  }
  for (const read of reads.filter((r) => r.entry.frame === null)) {
    if (crops >= MAX_CROPS) break
    const picture = await offFrames(canvas, read)
    if (!picture) continue
    crops++
    images.push({ caption: `${noun} ${read.entry.n} close-up on the canvas, off every frame`, png: picture })
  }
  return { images, notes, places }
}

/** The picture of a comment on the empty canvas: the frames around it are only edges. */
async function offFrames(canvas: Canvas, read: ReadComment): Promise<Buffer | undefined> {
  const { comment, entry } = read
  const pageId = commentPageId(canvas, comment)
  if (!entry.bbox || !pageId) return undefined
  const [mark] = overlayMark(read)
  const [pin] = overlayPin(read, new Map())
  const area = padBox(unionBox([entry.bbox]), mark ? 80 : AROUND_A_POINT * 2)
  const frames = pageFrames(canvas, pageId).filter((f) => !f.hidden && framePageId(canvas, f) === pageId)
  const { png } = await placePicture(area, frames, { mark, pin })
  return png
}
