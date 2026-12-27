import { useEffect, useMemo } from 'react'
import type { Mentionable } from '../../shared/personMentions'
import { knownAgentNames, readOutsideAgents, useStoredAgentRuns } from '../lib/askAgent'
import { canCommentOpenCanvas, canEditOpenCanvas, useStore } from '../lib/store'
import { useCanvasMembers } from './use-canvas-owner'
import { isPeopleUnknown, lastKnownPeople, useMentionPeople } from './use-mention-people'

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

/** `asks`: there is a name to read, so ask who the people are when no field has. Somebody who
 *  can only look has the owner and the people invited. */
export function useNameable({ asks = false }: { asks?: boolean } = {}): KnownNames {
  const canvasId = useStore((s) => s.canvas?.id) ?? ''
  const canComment = useStore(canCommentOpenCanvas)
  const commenters = useMentionPeople({ ask: asks && isPeopleUnknown(canvasId) })
  const members = useCanvasMembers(asks && !canComment ? canvasId : undefined)
  const canEdit = useStore(canEditOpenCanvas)
  const isRead = useStoredAgentRuns((s) => s.canvasId === canvasId)
  const agents = useStore(() => knownAgentNames(canvasId))
  useEffect(() => {
    if (canvasId && canEdit && !isRead) void readOutsideAgents(canvasId)
  }, [canvasId, canEdit, isRead])
  return useMemo(
    () => ({ people: canComment ? commenters : members.map(({ userId, name }) => ({ id: userId, name })), agents }),
    [canComment, commenters, members, agents],
  )
}
