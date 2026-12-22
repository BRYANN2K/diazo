import type { Actor, Presence } from '../../shared/types'

/** The colour someone on the canvas is drawn in. An agent wears the agent's
 *  life cyan, whatever colour its name was given; a person wears their own. */
export const presenceColor = (p: Pick<Presence | Actor, 'kind' | 'color'>) =>
  p.kind === 'agent' ? 'var(--life)' : p.color
