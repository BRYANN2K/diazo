import type { Frame } from '../../shared/types'
import { api } from './api'
import { useStore } from './store'
import { posthog } from './posthog'
import { stageMiddle } from './stageRoom'
import { recordCreate } from './history'

/**
 * World-space top-left for a new frame of the given size, centered on
 * `middle`: a point of the stage, the middle of the room the chrome leaves
 * (stageMiddle).
 *
 * Same math `pasteFrameCentered` (frameClipboard.ts) already uses for ⌘V,
 * pulled out so the toolbar's "Add frame" can use it too: a frame you add
 * lands where you're looking, instead of always at the right edge of the
 * canvas (which can be off-screen on a large board - see issue #98).
 */
export function frameCenterPosition(
  viewport: { x: number; y: number; zoom: number },
  middle: { x: number; y: number },
  frameSize: { width: number; height: number },
): { x: number; y: number } {
  return {
    x: (middle.x - viewport.x) / viewport.zoom - frameSize.width / 2,
    y: (middle.y - viewport.y) / viewport.zoom - frameSize.height / 2,
  }
}

/**
 * A new frame's default size. Written down once here and sent explicitly
 * with every create request below, so it can never quietly drift apart from
 * the placement math that centers around it - store.ts's own `?? 640` /
 * `?? 480` fallback exists only for callers that skip this helper (the MCP
 * tool, imports, etc.) and matches this value today, but the two used to be
 * two independent literals that happened to agree.
 */
export const DEFAULT_FRAME_SIZE = { width: 640, height: 480 } as const

/**
 * Create a frame centered in the current view (issue #98), like Figma,
 * instead of always to the right of the right-most frame - which can be
 * off-screen on a large canvas. Pulled out of CanvasPage so the stage
 * and viewport wiring driving the Layers panel's "New frame" has something to test directly, the
 * same way frameClipboard.ts's paste helpers already do.
 */
export async function createCenteredFrame(canvasId: string, name: string, html: string): Promise<Frame> {
  const { x, y } = frameCenterPosition(useStore.getState().viewport, stageMiddle(), DEFAULT_FRAME_SIZE)
  const frame = await api.createFrame(canvasId, {
    name,
    html,
    x,
    y,
    pageId: useStore.getState().activePageId ?? undefined,
    ...DEFAULT_FRAME_SIZE,
  })
  posthog.capture('frame_created')
  recordCreate(frame)
  return frame
}
