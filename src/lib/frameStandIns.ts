/**
 * The stand-ins an ⌥ drag shows at the dragged frames' origins
 * (FrameView's move): local-only frames in the store, which no write path
 * may carry anywhere and nothing waits on.
 */
const standIns = new Set<string>()

export function addStandIn(frameId: string): void {
  standIns.add(frameId)
}

export function dropStandIn(frameId: string): void {
  standIns.delete(frameId)
}

export function isStandIn(frameId: string): boolean {
  return standIns.has(frameId)
}
