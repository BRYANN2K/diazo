import * as actions from './actions.ts'
import { store } from './store.ts'
import { renderFrame } from './screenshot.ts'
import { renderedHeight } from './renderLimits.ts'
import { cropMark, drawOverlay, fitImage, type OverlayMark, type OverlayRef } from './reviewImages.ts'
import {
  compileBrief,
  isReviewMark,
  type BriefEntry,
  type BriefFrame,
  type ReviewMark,
  type Review,
  type ReviewBrief,
} from '../shared/reviewInk.ts'
import type { Frame } from '../shared/types.ts'

/**
 * What `get_review` answers: the review as JSON (one entry per mark) and,
 * per frame the review touches, a picture of the frame with the ink and the
 * numbered badges, then one close-up per mark. The numbers in the pictures
 * are the `n` of the JSON.
 */

export type RenderFn = (frame: Frame, scale: number) => Promise<Buffer>

export interface ReviewImage {
  caption: string
  png: Buffer
}

/** Overviews are kept to the long edge vision models read at full detail. */
const OVERVIEW_EDGE = 1568
const MAX_FRAMES = 6
const MAX_CROPS = 20

/** A review an agent may read: sent or done, never a draft. */
export function readableReview(canvasId: string, reviewId: string | undefined): Review | undefined {
  if (!reviewId) return actions.latestOpenReview(canvasId)
  const review = actions.findReview(reviewId)
  return review && review.canvasId === canvasId && review.status !== 'draft' ? review : undefined
}

/** The reviews an agent could ask for, newest first, when none is open. */
export function sentReviews(canvasId: string) {
  return actions
    .getReviews(canvasId)
    .filter((r) => r.status !== 'draft')
    .sort((a, b) => (b.sentAt ?? 0) - (a.sentAt ?? 0))
    .slice(0, 10)
    .map((r) => {
      const marks = actions.reviewMarks(r)
      return {
        id: r.id,
        status: r.status,
        author: r.authorName,
        sentAt: r.sentAt ? new Date(r.sentAt).toISOString() : undefined,
        marks: marks.length,
        open: marks.filter((m) => !m.resolvedAt).length,
      }
    })
}

/** Each frame a review's marks are drawn over, with its status now (the
 *  review loop moves it: Changes requested on send, Ready for review once
 *  its last open comment is solved). */
export function reviewFrameStatuses(brief: ReviewBrief) {
  const ids = [...new Set(brief.marks.flatMap((e) => (e.frame ? [e.frame] : [])))]
  return ids.flatMap((id) => {
    const frame = store.getFrame(id)
    if (!frame) return []
    const view = actions.frameStatusView(frame)
    return [
      {
        id: frame.id,
        name: frame.name,
        status: view.status,
        statusCategory: view.statusCategory,
        openMarks: actions.openMarksOn(frame.canvasId, frame.id).length,
      },
    ]
  })
}

export function reviewBrief(review: Review): ReviewBrief {
  const frames = new Map<string, BriefFrame>()
  for (const mark of actions.reviewMarks(review)) {
    for (const id of [mark.ink?.frameId, ...(mark.refs ?? []).map((r) => r.frameId)]) {
      const frame = id ? store.getFrame(id) : undefined
      if (frame)
        frames.set(frame.id, { name: frame.name, updatedAt: frame.updatedAt, width: frame.width, height: frame.height })
    }
  }
  return compileBrief(review, actions.getComments(review.canvasId), frames)
}

/** Draw at 2× when the whole frame fits the render budget, else at 1×. */
function renderScale(frame: Frame): number {
  return renderedHeight(frame, 2) >= Math.round(frame.height) ? 2 : 1
}

/** The frames a review's pictures cover, in the order their marks are numbered. */
function framesOf(entries: readonly BriefEntry[]): string[] {
  const ids: string[] = []
  for (const e of entries) {
    for (const id of [e.frame, ...e.refs.map((r) => r.frameId)]) if (id && !ids.includes(id)) ids.push(id)
  }
  return ids
}

export async function reviewImages(
  review: Review,
  brief: ReviewBrief,
  render: RenderFn = (frame, scale) => renderFrame(frame, scale),
): Promise<{ images: ReviewImage[]; notes: string[] }> {
  const marks = new Map(
    actions
      .reviewMarks(review)
      .filter((c): c is ReviewMark => isReviewMark(c))
      .map((m) => [m.id, m]),
  )
  const images: ReviewImage[] = []
  const notes: string[] = []
  const frameIds = framesOf(brief.marks)
  if (frameIds.length > MAX_FRAMES) notes.push(`Pictures cover the first ${MAX_FRAMES} of ${frameIds.length} frames.`)
  let crops = 0
  for (const frameId of frameIds.slice(0, MAX_FRAMES)) {
    const live = store.getFrame(frameId)
    if (!live) {
      notes.push(`Frame ${frameId} is gone: its marks have no picture.`)
      continue
    }
    const frame = { ...live }
    const drawn = brief.marks.filter((e) => e.frame === frameId)
    const overlayMarks: OverlayMark[] = drawn.flatMap((e) => {
      const m = marks.get(e.commentId)
      return m ? [{ n: e.n, color: e.color, ink: m.ink }] : []
    })
    const overlayRefs: OverlayRef[] = brief.marks.flatMap((e) =>
      e.refs.filter((r) => r.frameId === frameId).map((ref) => ({ n: e.n, color: e.color, ref })),
    )
    const scale = renderScale(frame)
    let overlaid: Buffer
    try {
      overlaid = await drawOverlay(await render(frame, scale), frame, scale, overlayMarks, overlayRefs)
    } catch (e) {
      notes.push(`Frame “${frame.name}” could not be rendered: ${e instanceof Error ? e.message : String(e)}`)
      continue
    }
    const numbers = [...drawn.map((e) => `${e.n}`), ...overlayRefs.map((r) => `${r.n} (ref)`)].join(', ')
    images.push({
      caption: `Frame “${frame.name}” (${frame.id}), ${frame.width}×${frame.height}: marks ${numbers}${frame.updatedAt !== drawn[0]?.frameVersion && drawn.length ? ' — the frame changed since the review was drawn' : ''}`,
      png: await fitImage(overlaid, OVERVIEW_EDGE),
    })
    for (const e of drawn) {
      if (crops >= MAX_CROPS) break
      const crop = await cropMark(overlaid, e.bbox, scale)
      if (!crop) continue
      crops++
      images.push({ caption: `Mark ${e.n} close-up (${scale}×) on “${frame.name}”`, png: crop })
    }
  }
  if (brief.marks.length > MAX_CROPS) notes.push(`Close-ups cover the first ${MAX_CROPS} marks.`)
  return { images, notes }
}
