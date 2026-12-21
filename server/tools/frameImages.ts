import { renderFrame } from '../screenshot.ts'
import type { Frame } from '../../shared/types.ts'
import type { ToolBlock } from './types.ts'

/* What the resident sees of a frame: a screenshot sized for its provider. */

/** Tall frames (imported landing pages) are cropped to their top at full detail rather than downscaled to mush. */
export const MAX_SHOT_HEIGHT = 4000

/** How much of a document the resident reads in one call. */
export const MAX_HTML_READ_CHARS = 30_000

/** A frame's screenshot, cropped to MAX_SHOT_HEIGHT and kept under the provider's 8000px image limit. */
export async function frameImageBlocks(f: Frame): Promise<ToolBlock[]> {
  const cropped = f.height > MAX_SHOT_HEIGHT
  const scale = Math.min(1, 7000 / f.width)
  const big = Math.max(f.width, Math.min(f.height, MAX_SHOT_HEIGHT)) * scale > 2000
  const buf = await renderFrame(f, scale, {
    maxHeight: MAX_SHOT_HEIGHT,
    ...(big ? { type: 'jpeg' as const, quality: 80 } : {}),
  })
  const blocks: ToolBlock[] = [
    { type: 'image', mimeType: big ? 'image/jpeg' : 'image/png', data: buf.toString('base64') },
  ]
  if (cropped) {
    blocks.push({
      type: 'text',
      text: `Note: this frame is ${Math.round(f.height)}px tall — the screenshot shows only the top ${MAX_SHOT_HEIGHT}px.`,
    })
  }
  return blocks
}
