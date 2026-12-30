import { useEffect, useState } from 'react'
import { isSameAgent } from '../../shared/asks'
import type { OutsideAgent } from '../../shared/outsideAgents'
import { commentFrameId } from '../../shared/reviewInk'
import type { ElementComment } from '../../shared/types'
import {
  askableComments,
  askForComments,
  copyForAnotherAgent,
  frameOfMost,
  useAsking,
  useOutsideAgents,
} from '../lib/askAgent'
import type { ThreadState } from '../lib/comments'
import { useNoConnection } from '../lib/connection'
import { useT } from '../lib/i18n'
import { useKept } from '../lib/keptComments'
import { readOutsideAgents } from '../lib/knownNames'
import { useStore } from '../lib/store'

/** Who stood where when the choices opened: no row moves under the pointer. */
interface Order {
  names: string[]
  drew: string | undefined
}

/** The agents in the order of the choices: the one that drew the page, then the others.
 *  Somebody who comes while they are open goes last. */
function inOrder(agents: readonly OutsideAgent[], order: Order | null) {
  const drewIt = order ? order.drew : agents.find((agent) => agent.drewFrame)?.name
  const drew = agents.find((agent) => isSameAgent(agent.name, drewIt))
  const others = agents.filter((agent) => agent !== drew)
  if (!order) return { drew, others }
  const place = ({ name }: OutsideAgent) => {
    const at = order.names.findIndex((known) => isSameAgent(known, name))
    return at < 0 ? order.names.length : at
  }
  return { drew, others: others.sort((a, b) => place(a) - place(b)) }
}

export interface AgentChoices {
  /** the comments of the list that nobody has */
  free: readonly ElementComment[]
  drew: OutsideAgent | undefined
  others: readonly OutsideAgent[]
  /** some agent is known on this canvas, or none is yet; undefined until one can tell */
  hasAgents: boolean | undefined
  /** what a list without a comment to ask for says */
  nothingLeft: string
  /** why nobody can be asked, if it is so */
  off: string | null
  /** the same, and also while an agent is being asked */
  reason: string | null
  ask: (name: string) => void
  copy: () => void
}

/**
 * "Ask an agent" (docs/DESIGN.md): who can do the open comments that the list shows and that
 * nobody has. The menu of a computer (AskAnAgent.tsx) and the page of a phone (AskAgentPage.tsx)
 * draw it. The agents are those of the canvas (shared/outsideAgents.ts), and the ask is the
 * server's (shared/asks.ts).
 */
export function useAgentChoices(canvasId: string, filter: ThreadState, isOpen: boolean): AgentChoices {
  const t = useT()
  const [order, setOrder] = useState<Order | null>(null)
  const asking = useAsking((s) => s.agent)
  const isOffline = useNoConnection()

  const comments = useStore((s) => s.comments)
  const canvas = useStore((s) => s.canvas)
  const activePageId = useStore((s) => s.activePageId)
  const unfinishedComments = useStore((s) => s.unfinishedComments)
  /* a comment is free once the server has it as it is here */
  useKept((s) => s.list)
  const free = askableComments({ comments, canvas, activePageId, unfinishedComments }, filter)
  const { agents, isKnown } = useOutsideAgents(canvasId, frameOfMost(free, commentFrameId))
  useEffect(() => void readOutsideAgents(canvasId), [canvasId])
  const { drew, others } = inOrder(agents, order)
  if (isOpen && isKnown && !order) setOrder({ names: agents.map(({ name }) => name), drew: drew?.name })
  if (!isOpen && order) setOrder(null)

  const nothingLeft = t(filter === 'open' ? 'stage.askAllTaken' : 'stage.askShowOpen')
  const off = isOffline ? t('common.noConnection') : free.length ? null : nothingLeft

  /* read again as it is pressed: somebody may have solved or taken one since the last drawing */
  const freeNow = () => askableComments(useStore.getState(), filter).map((comment) => comment.id)
  return {
    free,
    drew,
    others,
    hasAgents: isKnown ? agents.length > 0 : undefined,
    nothingLeft,
    off,
    reason: asking !== null ? t('stage.askSending', { name: asking }) : off,
    ask: (name) => void askForComments(canvasId, name, freeNow()),
    copy: () => void copyForAnotherAgent(canvasId, freeNow()),
  }
}
