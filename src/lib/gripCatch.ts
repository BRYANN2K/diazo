import { frameDesignPoint, type TurnedRect } from '../../shared/frameRotation'
import { clientToWorld } from './commentMove'
import type { Point } from './gripPath'
import { useStore } from './store'

/** half of the 24px that catch a square */
const REACH_PX = 12
/** half of the square itself */
const SQUARE_PX = 5.5

/* Where a square meets a corner of its frame or the closed pin of a comment, the square is
   on top and is caught on its own 11px. All round it, the corner and the pin are. */
const BESIDE = '[data-frame-resize-handle], [data-frame-rotate-handle], [data-comment-pin][aria-expanded="false"]'

/** How far from its middle a square is caught on this element; 0 where something of the editor covers it. */
function reachOn(target: EventTarget | null): number {
  if (!(target instanceof Element)) return 0
  if (target.closest(BESIDE)) return SQUARE_PX
  const isCanvas = target.matches('.stage, .world') || !!target.closest('[data-frame-surface]')
  return isCanvas ? REACH_PX : 0
}

/** The square that the pointer catches: the nearest one, whichever is on top. */
export function gripUnder(
  { clientX, clientY, target }: { clientX: number; clientY: number; target: EventTarget | null },
  frame: TurnedRect,
  grips: readonly { name: string; at: Point }[],
): string | null {
  const reach = reachOn(target)
  if (!reach || !grips.length) return null
  const { zoom } = useStore.getState().viewport
  const hand = frameDesignPoint(clientToWorld(clientX, clientY), frame)
  const near = grips
    .map(({ name, at }) => ({ name, x: Math.abs(at.x - hand.x) * zoom, y: Math.abs(at.y - hand.y) * zoom }))
    .filter(({ x, y }) => Math.max(x, y) <= reach)
    .sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y))
  return near[0]?.name ?? null
}
