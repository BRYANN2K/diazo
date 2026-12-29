import { useEffect, useMemo } from 'react'
import { knownAgentNames, readOutsideAgents, useStoredAgentRuns, type KnownNames } from '../lib/knownNames'
import { canEditOpenCanvas, useStore } from '../lib/store'
import { useMentionPeople } from './use-mention-people'

/** Who a text of the open canvas can name, drawn again when somebody comes or goes. */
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
