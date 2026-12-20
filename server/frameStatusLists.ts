import { DEFAULT_FRAME_STATUSES, type FrameStatus } from '../shared/frameStatuses.ts'

/**
 * The frame statuses each workspace defines (shared/frameStatuses.ts), kept
 * in memory beside the workspace records that own them (server/workspaces.ts
 * fills it at boot and on every change). A module of its own so the frame
 * write path (server/actions.ts) reads a list without pulling in the
 * workspace routes, billing and the database.
 */

const lists = new Map<string, FrameStatus[]>()

/** The frame statuses of a workspace, or the defaults for a personal canvas
 *  (no workspace) and a workspace that has not changed them. */
export function frameStatusesOf(workspaceId: string | undefined | null): FrameStatus[] {
  const own = workspaceId ? lists.get(workspaceId) : undefined
  return [...(own ?? DEFAULT_FRAME_STATUSES)]
}

/** A workspace's own list, or null to go back to the defaults. */
export function rememberFrameStatuses(workspaceId: string, statuses: FrameStatus[] | null): void {
  if (statuses) lists.set(workspaceId, statuses)
  else lists.delete(workspaceId)
}

/** Has the workspace changed the defaults? */
export function hasCustomFrameStatuses(workspaceId: string): boolean {
  return lists.has(workspaceId)
}

export function forgetFrameStatuses(): void {
  lists.clear()
}
