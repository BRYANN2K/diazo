import { useEffect, useMemo } from 'react'
import { knownAgentNames, readOutsideAgents, useStoredAgentRuns, type KnownNames } from '../lib/knownNames'
import { canCommentOpenCanvas, canEditOpenCanvas, useStore } from '../lib/store'
import { useCanvasMembers } from './use-canvas-owner'
import { isPeopleUnknown, useMentionPeople } from './use-mention-people'

/** Who a text of the open canvas can name, drawn again when somebody comes or goes. `asks`:
 *  there is a name to read, so ask who the people are when no field has. Somebody who can only
 *  look has the owner and the people invited. */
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
