import { env } from './env.ts'
import type { Frame } from '../shared/types.ts'
import type { FramePreviewWidth } from '../shared/framePreview.ts'
import { withRenderSlot } from './renderLimits.ts'
import * as thumbs from './thumbs.ts'
import { store } from './store.ts'

/**
 * Everything behind GET /i/<frameId>.<ext> except HTTP: the in-process
 * image cache, the render rate limit, and the dispatch between the three
 * ways an image can be produced (persisted thumbnail, preview render,
 * full-size render). The route stays thin — params, auth callback,
 * headers — and this module stays testable without a server.
 *
 * Freshness model, one layer per lifetime:
 *  - imgCache: per-process, ~minutes. Holds the render *promise*, not the
 *    buffer, so concurrent requests for the same key share one render.
 *    May serve a just-revalidated thumb's previous bytes for up to
 *    IMG_CACHE_MS — accepted, previews only claim minutes-freshness.
 *  - thumbs (previews only): persisted across deploys, stale-while-
 *    revalidate. See thumbs.ts.
 *  - a full-size render is never persisted; it exists for og:image embeds
 *    and downloads, and is only ever cached here.
 */

const imgCache = new Map<string, { buf: Promise<Buffer>; updatedAt: number; at: number }>()
const IMG_CACHE_MS = 5 * 60_000
const IMG_CACHE_MAX = 200

/* Renders boot Chromium pages; cached serves and persisted-thumb serves are
   cheap and never metered. The budget is per IP because its purpose is
   anonymous hotlink abuse — authenticated users bypass it (verified by the
   caller, and only checked when the budget is actually exhausted). */
const renderHits = new Map<string, number[]>()
const RENDERS_PER_MIN = env.PREVIEW_RENDERS_PER_MIN

export interface ImageRequest {
  ext: 'png' | 'jpg'
  /** output density, already parsed and fitted (shared/exportScale.ts) */
  scale: number
  quality: number
  /** dashboard-card variant: small, clipped, jpeg, persisted. Only
   *  meaningful for jpg — a png?preview would serve jpeg bytes under an
   *  image/png content-type, so the flag is ignored there. */
  preview: boolean
  /** a stage image (`?lod=<width>`): the whole frame this many px wide,
   *  persisted per width (thumbs.ts); `scale` and `preview` are ignored */
  lod?: FramePreviewWidth
  /** a layer export: the CSS selector of the element to cut the render to
   *  (server/layerExport.ts); `preview` and `lod` are ignored */
  layer?: string
  ip: string
  /** consulted only when the render budget is exhausted */
  isAuthenticated: () => Promise<boolean>
}

export type ImageResult =
  | {
      status: 'ok'
      buf: Buffer
      /** false when a stored preview of an older design was served while
       *  the current one renders in the background (stage images only) */
      fresh?: boolean
      ext?: 'jpg' | 'png'
    }
  | { status: 'rate-limited' }

/** May reject when the render itself fails — the caller owns the 500. */
export async function getImage(frame: Frame, req: ImageRequest): Promise<ImageResult> {
  if (req.layer) return getLayerImage(frame, req, req.layer)
  if (req.lod) {
    const source = await store.renderSource(frame)
    const ext = /<body\b[^>]*\bdata-doop-canvas-element=/i.test(source.html) ? 'png' : req.ext
    const result = await getStageImage(frame, req.lod, { ...req, ext })
    return result.status === 'ok' ? { ...result, ext } : result
  }
  const preview = req.preview && req.ext === 'jpg'
  const key = imageKey(frame.id, req.ext, req.scale, req.ext === 'jpg' ? req.quality : '', preview)
  const cached = imgCache.get(key)
  let pending =
    cached && cached.updatedAt === frame.updatedAt && Date.now() - cached.at < IMG_CACHE_MS ? cached.buf : null

  /* previews first try the persisted thumbnail: survives redeploys, serves
     instantly even when stale (thumbs revalidates in the background), and
     costs no Chromium boot — so it isn't metered either */
  if (!pending && preview) {
    const stored = await thumbs.getStored(frame)
    if (stored) {
      pending = Promise.resolve(stored.buf)
      remember(key, pending, frame.updatedAt)
    }
  }

  if (!pending) {
    if (!(await consumeRenderBudget(req.ip, req.isAuthenticated))) return { status: 'rate-limited' }
    if (preview) {
      /* renders AND persists — the next cold start serves from storage.
         Only a render of the current design enters the cache: a write that
         landed while it drew leaves the bytes a version behind */
      const { buf, renderedAt } = await thumbs.create(frame)
      if (thumbs.freshAt(frame, renderedAt)) remember(key, Promise.resolve(buf), frame.updatedAt)
      return { status: 'ok', buf }
    }
    pending = withRenderSlot(async () => {
      const { renderFrame } = await loadScreenshot()
      /* the html is read when the render starts, not when it was queued */
      return renderFrame(await store.renderSource(frame), req.scale, {
        type: req.ext === 'jpg' ? 'jpeg' : 'png',
        quality: req.quality,
      })
    })
    remember(key, pending, frame.updatedAt)
  }

  return { status: 'ok', buf: await pending }
}

/** One layer of a frame, cut from a render of the whole frame: cached like a
 *  frame image, by layer, and metered like one. */
async function getLayerImage(frame: Frame, req: ImageRequest, layer: string): Promise<ImageResult> {
  const key = `${imageKey(frame.id, req.ext, req.scale, req.ext === 'jpg' ? req.quality : '', false)}:${layer}`
  const cached = imgCache.get(key)
  if (cached && cached.updatedAt === frame.updatedAt && Date.now() - cached.at < IMG_CACHE_MS)
    return { status: 'ok', buf: await cached.buf }
  if (!(await consumeRenderBudget(req.ip, req.isAuthenticated))) return { status: 'rate-limited' }
  const pending = withRenderSlot(async () => {
    const { renderFrame } = await loadScreenshot()
    return renderFrame(await store.renderSource(frame), req.scale, {
      type: req.ext === 'jpg' ? 'jpeg' : 'png',
      quality: req.quality,
      layer,
    })
  })
  remember(key, pending, frame.updatedAt)
  return { status: 'ok', buf: await pending }
}

/** A layer as an SVG file (server/layerExport.ts), cached and metered like an image. */
export async function getLayerSvg(
  frame: Frame,
  layer: string,
  req: Pick<ImageRequest, 'ip' | 'isAuthenticated'>,
): Promise<ImageResult> {
  const key = `${frame.id}:svg:${layer}`
  const cached = imgCache.get(key)
  if (cached && cached.updatedAt === frame.updatedAt && Date.now() - cached.at < IMG_CACHE_MS)
    return { status: 'ok', buf: await cached.buf }
  if (!(await consumeRenderBudget(req.ip, req.isAuthenticated))) return { status: 'rate-limited' }
  const pending = withRenderSlot(async () => {
    const { renderLayerSvg } = await loadScreenshot()
    return renderLayerSvg(await store.renderSource(frame), layer)
  })
  remember(key, pending, frame.updatedAt)
  return { status: 'ok', buf: await pending }
}

/** A stage image: the stored render of this width when there is one (served
 *  at once, stale or not, so a zoom-out never waits on Chromium), else a
 *  background-priority render that is persisted for the next viewer. Only a
 *  current render enters the in-process cache: a stale one must not be
 *  served again once the refresh has landed. */
async function getStageImage(frame: Frame, width: FramePreviewWidth, req: ImageRequest): Promise<ImageResult> {
  const variant: thumbs.ThumbVariant = { kind: 'stage', width, ext: req.ext }
  const key = imageKey(frame.id, req.ext, 0, `w${width}`, false)
  const cached = imgCache.get(key)
  if (cached && cached.updatedAt === frame.updatedAt && Date.now() - cached.at < IMG_CACHE_MS)
    return { status: 'ok', buf: await cached.buf, fresh: true }
  const stored = await thumbs.getStored(frame, variant)
  if (stored) {
    if (stored.fresh) remember(key, Promise.resolve(stored.buf), frame.updatedAt)
    return { status: 'ok', buf: stored.buf, fresh: stored.fresh }
  }
  if (!(await consumeRenderBudget(req.ip, req.isAuthenticated))) return { status: 'rate-limited' }
  /* the render may have been started by an earlier request and seen a write
     land while it drew: those bytes are an older design — served stale, never
     cached, and never marked immutable under the new version's URL */
  const { buf, renderedAt } = await thumbs.create(frame, variant)
  const fresh = thumbs.freshAt(frame, renderedAt)
  if (fresh) remember(key, Promise.resolve(buf), frame.updatedAt)
  return { status: 'ok', buf, fresh }
}

function imageKey(id: string, ext: 'png' | 'jpg', scale: number, quality: number | string, preview: boolean): string {
  return `${id}:${ext}:${scale}:${quality}:${preview ? 'p' : ''}`
}

/** Seeds the cache with a render another path already paid for. The MCP
 *  screenshot tool renders through `renderFrame` directly, and the ChatGPT
 *  preview card loads `/i/<id>.png` right after it from a cookie-less sandbox
 *  iframe — anonymous, so metered. Priming turns that load into a free
 *  cached serve instead of a second render against the per-IP budget. */
export function primeImage(frame: Frame, scale: number, png: Buffer): void {
  remember(imageKey(frame.id, 'png', scale, '', false), Promise.resolve(png), frame.updatedAt)
}

function remember(key: string, pending: Promise<Buffer>, updatedAt: number) {
  imgCache.set(key, { buf: pending, updatedAt, at: Date.now() })
  /* a failed render must not be served for IMG_CACHE_MS — drop it so the
     next request retries */
  pending.catch(() => {
    if (imgCache.get(key)?.buf === pending) imgCache.delete(key)
  })
  if (imgCache.size > IMG_CACHE_MAX) {
    const oldest = [...imgCache.entries()].sort((a, b) => a[1].at - b[1].at)[0]
    if (oldest) imgCache.delete(oldest[0])
  }
}

async function consumeRenderBudget(ip: string, isAuthenticated: () => Promise<boolean>): Promise<boolean> {
  const now = Date.now()
  const hits = (renderHits.get(ip) ?? []).filter((t) => now - t < 60_000)
  if (hits.length >= RENDERS_PER_MIN) return isAuthenticated()
  hits.push(now)
  renderHits.set(ip, hits)
  return true
}

/* lazy so dev never pays for puppeteer-core until the first render;
   single-flight because concurrent import() of one module can serialize */
let screenshot: Promise<typeof import('./screenshot.ts')> | undefined
const loadScreenshot = () => (screenshot ??= import('./screenshot.ts'))
