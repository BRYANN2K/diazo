import { useEffect, useMemo } from 'react'
import type { Mentionable } from '../../shared/personMentions'
import { knownAgentNames, readOutsideAgents, useStoredAgentRuns } from '../lib/askAgent'
import { canEditOpenCanvas, useStore } from '../lib/store'
import { lastKnownPeople, useMentionPeople } from './use-mention-people'

/** Who a text of the open canvas can name, as far as this page knows: what the server reads
 *  the same names against. */
export interface KnownNames {
  people: readonly Mentionable[]
  agents: readonly string[]
}

/** The same, outside of a component. */
export const lastKnownNames = (canvasId: string): KnownNames => ({
  people: lastKnownPeople(canvasId),
  agents: knownAgentNames(canvasId),
})

export function useNameable(): KnownNames {
  const people = useMentionPeople({ ask: false })
  const canvasId = useStore((s) => s.canvas?.id) ?? ''
  const canEdit = useStore(canEditOpenCanvas)
  const isRead = useStoredAgentRuns((s) => s.canvasId === canvasId)
  const agents = useStore(() => knownAgentNames(canvasId))
  useEffect(() => {
    if (canvasId && canEdit && !isRead) void readOutsideAgents(canvasId)
  }, [canvasId, canEdit, isRead])
  return useMemo(() => ({ people, agents }), [people, agents])
}
