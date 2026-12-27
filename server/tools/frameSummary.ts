import * as actions from '../actions.ts'
import { env } from '../env.ts'
import { readSliders } from '../../shared/sliders.ts'
import type { FrameImage } from '../../shared/imageDescriptions.ts'
import type { FrameApproval } from '../../shared/types.ts'

/** Reading sliders parses the HTML, and a canvas is listed often: one answer per frame, until its HTML changes. */
const sliderCounts = new WeakMap<object, { html: string; count: number }>()

function sliderCount(frame: { html: string }): number {
  const known = sliderCounts.get(frame)
  if (known?.html === frame.html) return known.count
  const count = readSliders(frame.html).sliders.length
  sliderCounts.set(frame, { html: frame.html, count })
  return count
}

/** A frame as MCP tools report it: its place, status and size, and a public render of its design. */
export function frameSummary(
  f: {
    canvasId?: string
    pageId?: string
    id: string
    name: string
    x: number
    y: number
    width: number
    height: number
    updatedAt: number
    updatedBy: string
    html: string
    demo?: boolean
    hidden?: boolean
    locked?: boolean
    rotation?: number
    approval?: FrameApproval | null
  },
  images?: FrameImage[],
) {
  return {
    id: f.id,
    pageId: f.pageId,
    name: f.name,
    ...actions.frameStatusView(f),
    approval: f.approval ?? null,
    ...(f.demo ? { demo: true } : {}),
    ...(f.hidden ? { hidden: true } : {}),
    ...(f.locked ? { locked: true } : {}),
    x: f.x,
    y: f.y,
    width: f.width,
    height: f.height,
    ...(f.rotation ? { rotation: f.rotation } : {}),
    updatedAt: new Date(f.updatedAt).toISOString(),
    updatedBy: f.updatedBy,
    ...(images?.length ? { images } : {}),
    htmlBytes: f.html.length,
    sliderCount: sliderCount(f),
    /* public render of the CURRENT design — downloadable/hotlinkable
       (append &download, or .jpg?quality=90 for JPEG) */
    image_url: `${env.BETTER_AUTH_URL}/i/${f.id}.png?scale=2`,
  }
}
