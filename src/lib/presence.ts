import { roleByAgentName } from '../../shared/agents'
import type { Actor, Presence } from '../../shared/types'

/** The colour someone on the canvas is drawn in. An agent wears the agent's
 *  life cyan, whatever colour its name was given; a person wears their own. */
export const presenceColor = (p: Pick<Presence | Actor, 'kind' | 'color'>) =>
  p.kind === 'agent' ? 'var(--life)' : p.color

/** Whether someone is on a frame. The built-in agent stays in the room for a
 *  while once its work is over, on the frame it wrote last: it is on none then,
 *  and says so with a status that is gone. */
export const isOnFrame = (p: Presence, frameId: string) =>
  p.activeFrameId === frameId && !(p.kind === 'agent' && !p.status && !!roleByAgentName(p.name))
