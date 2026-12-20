import { DEFAULT_EXPORT_SCALE, exportPixelSize, fitExportScale, parseExportScale } from '../shared/exportScale.ts'
import { elementIdSelector, isElementId } from '../shared/elementId.ts'
import type { Frame } from '../shared/types.ts'
import { env } from './env.ts'
import { hasElementId } from './elementIds.ts'
import { renderedHeight } from './renderLimits.ts'

/**
 * One layer of a frame as an image: the frame rendered whole, then cut to
 * the layer's box, so what it inherits and what paints behind it stay in
 * the picture (the editor's element export does the same in the browser).
 * Served as `/i/<frameId>.<png|jpg|svg>?element=<data-doop-id>` or
 * `?selector=<css>`, which re-renders when the frame changes, like a frame's
 * image URL. The SVG is the rendered document inside a `foreignObject`,
 * cropped by its viewBox: it opens wherever a browser renders SVG, and it is
 * not editable vector art (the editor's SVG export is the same kind of file).
 */

/** A selector is free text in a public URL: long enough for any real one. */
export const MAX_LAYER_SELECTOR_CHARS = 500

/** The layer an export names: its stamped id, or any CSS selector. */
export type LayerRef = { elementId: string } | { selector: string }

export type LayerFormat = 'png' | 'jpg' | 'svg'

/** The layer named nothing the renderer could crop to. */
export class LayerNotFoundError extends Error {
  constructor(reason: string) {
    super(reason)
    this.name = 'LayerNotFoundError'
  }
}

/** The CSS selector the renderer looks the layer up by. */
export function layerSelector(ref: LayerRef): string {
  return 'elementId' in ref ? elementIdSelector(ref.elementId) : ref.selector
}

/** The `/i/` query naming a layer, or undefined when the request names
 *  none; null when it names one badly. */
export function layerRefFromQuery(query: Record<string, unknown>): LayerRef | null | undefined {
  const { element, selector } = query
  if (element === undefined && selector === undefined) return undefined
  if (element !== undefined) return isElementId(element) ? { elementId: element } : null
  return typeof selector === 'string' && selector.trim() && selector.length <= MAX_LAYER_SELECTOR_CHARS
    ? { selector: selector.trim() }
    : null
}

function layerParam(ref: LayerRef): string {
  return 'elementId' in ref ? `element=${ref.elementId}` : `selector=${encodeURIComponent(ref.selector)}`
}

export interface LayerExportRequest {
  format?: LayerFormat
  scale?: number
  quality?: number
}

export type LayerExport =
  | { ok: true; image_url: string; download_url: string; format: LayerFormat; scale?: number; note: string }
  | { ok: false; error: string }

/** The URLs `export_layer` hands back, after checking the layer can be
 *  named: a stamped id must be in the frame's saved HTML; a selector is
 *  only checked when the image renders, since it may match an element a
 *  script made. */
export function layerExport(frame: Frame, ref: LayerRef, req: LayerExportRequest = {}): LayerExport {
  if ('elementId' in ref) {
    if (!isElementId(ref.elementId))
      return { ok: false, error: `element_id must be a data-doop-id value ([a-z0-9]{6}), got "${ref.elementId}"` }
    if (!hasElementId(frame.html, ref.elementId))
      return {
        ok: false,
        error: `no element in frame ${frame.id} carries data-doop-id="${ref.elementId}"; read the frame with get_frame, or pass a CSS selector instead`,
      }
  } else if (!ref.selector.trim() || ref.selector.length > MAX_LAYER_SELECTOR_CHARS) {
    return { ok: false, error: `selector must be a CSS selector of 1-${MAX_LAYER_SELECTOR_CHARS} characters` }
  }
  const format = req.format ?? 'png'
  if (format === 'svg') {
    const base = `${env.BETTER_AUTH_URL}/i/${frame.id}.svg?${layerParam(ref)}`
    return {
      ok: true,
      image_url: base,
      download_url: `${base}&download`,
      format,
      note: "Public URL, no auth needed: an SVG of the frame's rendered document, cropped to this layer's box. It opens in any browser and can be embedded with <img> or <object>; it is HTML inside a foreignObject, not editable vector art, and images or fonts it names load from their URLs. It re-renders when the frame changes; it answers 404 if the layer is gone or has no visible size.",
    }
  }
  const quality = format === 'jpg' ? `&quality=${req.quality ?? 90}` : ''
  /* fitted to the whole frame, which is what renders before the cut */
  const scale = fitExportScale(frame, parseExportScale(req.scale ?? DEFAULT_EXPORT_SCALE) ?? DEFAULT_EXPORT_SCALE)
  const base = `${env.BETTER_AUTH_URL}/i/${frame.id}.${format}?scale=${scale}&${layerParam(ref)}${quality}`
  return {
    ok: true,
    image_url: base,
    download_url: `${base}&download`,
    format,
    scale,
    note: `Public URL, no auth needed: the frame rendered whole and cut to this layer's box (up to ${exportPixelSize(frame, scale).width}px wide), so inherited styles and the background behind it are in the picture. It re-renders when the frame changes; it answers 404 if the layer is gone or has no visible size. To publish, fetch it and upload the bytes, or hotlink it.`,
  }
}

/** The box a layer covers in a rendered frame, in frame px, whole pixels
 *  outward and inside the frame: what the canvas shows of it, since a frame
 *  clips what overflows it. Throws LayerNotFoundError for a box outside the
 *  frame or without size. With `scale`, the render's pixel budget bounds the
 *  crop itself, not the frame, so a layer low on a huge frame still renders. */
export function layerBox(
  selector: string,
  box: { left: number; top: number; right: number; bottom: number },
  frame: { width: number; height: number },
  scale?: number,
): { x: number; y: number; width: number; height: number } {
  const width = Math.max(1, Math.round(frame.width))
  const height = Math.max(1, Math.round(frame.height))
  /* judged before rounding outward, which would give an empty box a pixel */
  const visible =
    Math.min(width, box.right) - Math.max(0, box.left) > 0 && Math.min(height, box.bottom) - Math.max(0, box.top) > 0
  if (!visible) throw new LayerNotFoundError(`${selector} has no visible size inside the frame`)
  const x = Math.max(0, Math.floor(box.left))
  const y = Math.max(0, Math.floor(box.top))
  const clipWidth = Math.min(width, Math.ceil(box.right)) - x
  const budget = scale === undefined ? Infinity : renderedHeight({ width: clipWidth, height }, scale)
  return { x, y, width: clipWidth, height: Math.min(Math.ceil(box.bottom), height, y + budget) - y }
}

/** The SVG file of a layer: the rendered document (as XHTML) in a
 *  foreignObject the frame's size, on the frame's white ground, cropped by
 *  the viewBox to the layer's box. */
export function layerSvg(
  xhtml: string,
  frame: { width: number; height: number },
  clip: { x: number; y: number; width: number; height: number },
): string {
  const width = Math.max(1, Math.round(frame.width))
  const height = Math.max(1, Math.round(frame.height))
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${clip.width}" height="${clip.height}" ` +
    `viewBox="${clip.x} ${clip.y} ${clip.width} ${clip.height}">` +
    `<rect x="0" y="0" width="${width}" height="${height}" fill="#fff"/>` +
    `<foreignObject x="0" y="0" width="${width}" height="${height}">${xhtml}</foreignObject></svg>`
  )
}
