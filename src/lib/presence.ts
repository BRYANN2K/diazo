import { useCallback, useMemo } from 'react'
import type { ActivityItem, ActorKind, ElementComment, Presence } from '../../shared/types'
import type { Run } from '../../shared/runs'
import { authClient } from './auth'
import { getIdentity } from './identity'
import { useStore } from './store'

/** Who a mark stands for: you, an agent, or another person. Its three colours
 *  are the only ones a person or an agent is painted with. */
export type Who = 'you' | 'agent' | 'others'

/** The colour of each, for what cannot take a class. The words on it are `--on-mark`. */
export const WHO_COLOR: Readonly<Record<Who, string>> = {
  you: 'var(--you)',
  agent: 'var(--life)',
  others: 'var(--others)',
}

/** What is known of a person or an agent: a presence, an actor, an account. */
export interface Somebody {
  kind?: ActorKind
  userId?: string
  clientId?: string
  name?: string
}

/** Who looks at the screen; a guest has no account. */
export interface Myself {
  userId?: string
  clientId: string
  name: string
}

/** You are your account, in every tab where you are signed in. Without an
 *  account on both sides it is the tab, and with neither (a line of the
 *  activity) the name. */
export function whoIs({ kind, userId, clientId, name }: Somebody, me: Myself): Who {
  if (kind === 'agent') return 'agent'
  const mine =
    userId && me.userId ? userId === me.userId : clientId ? clientId === me.clientId : !userId && name === me.name
  return mine ? 'you' : 'others'
}

export function useMyself(): Myself {
  const { data: session } = authClient.useSession()
  const { clientId, name } = getIdentity()
  const userId = session?.user.id
  const myName = session?.user.name || name
  return useMemo(() => ({ ...(userId ? { userId } : {}), clientId, name: myName }), [userId, clientId, myName])
}

export function useWhoIs(): (somebody: Somebody) => Who {
  const me = useMyself()
  return useCallback((somebody) => whoIs(somebody, me), [me])
}

/* ---- who wrote a comment ---- */

/** Where the canvas has met its agents: here now, in its runs, in its activity. */
export interface AgentSources {
  presences: Readonly<Record<string, Presence>>
  runs: readonly Run[]
  activity: readonly ActivityItem[]
}

export function knownAgents({ presences, runs, activity }: AgentSources): ReadonlySet<string> {
  return new Set([
    ...Object.values(presences).flatMap((p) => (p.kind === 'agent' ? [p.name] : [])),
    ...runs.map((run) => run.agent),
    ...activity.flatMap((item) => (item.actorKind === 'agent' ? [item.actorName] : [])),
  ])
}

/** A comment does not say whether an agent wrote it, and an agent from outside
 *  writes with the account of the person who connected it: its name tells. */
export function whoWrote(
  { from, fromUserId }: Pick<ElementComment, 'from' | 'fromUserId'>,
  agents: ReadonlySet<string>,
  me: Myself,
): Who {
  if (!fromUserId || agents.has(from)) return 'agent'
  return whoIs({ userId: fromUserId }, me)
}

export function useWhoWrote(): (comment: Pick<ElementComment, 'from' | 'fromUserId'>) => Who {
  const me = useMyself()
  const presences = useStore((s) => s.presences)
  const runs = useStore((s) => s.runs)
  const activity = useStore((s) => s.activity)
  const agents = useMemo(() => knownAgents({ presences, runs, activity }), [presences, runs, activity])
  return useCallback((comment) => whoWrote(comment, agents, me), [agents, me])
}
