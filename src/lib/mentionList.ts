import { create } from 'zustand'
import { AGENT_ROLES, roleByAgentName, roleHandle, type AgentRole } from '../../shared/agents'
import { isSameAgent } from '../../shared/asks'
import type { OutsideAgent } from '../../shared/outsideAgents'
import { AGENT_PICK, nameMatches } from '../../shared/personMentions'
import type { CanvasPerson } from './api'

/* What the list behind @ has: the people, the outside agents, then Diazo and its roles
   (src/components/MentionPicker.tsx draws it). */

export type MentionOption =
  { kind: 'person'; person: CanvasPerson } | { kind: 'agent'; agent: OutsideAgent } | { kind: 'role'; role: AgentRole }

export interface MentionGroup {
  kind: MentionOption['kind']
  options: MentionOption[]
}

/** The line of an agent, by its name: one of Diazo's own, or one from outside, here or not. */
export function agentOption(name: string, agents: readonly OutsideAgent[]): MentionOption {
  const role = roleByAgentName(name)
  if (role) return { kind: 'role', role }
  const known = agents.find((agent) => isSameAgent(agent.name, name))
  return { kind: 'agent', agent: known ?? { name, isHere: false, owners: [], drewFrame: false } }
}

/** What a pick writes after the @. */
export function handleOf(option: MentionOption): string {
  if (option.kind === 'person') return option.person.name
  return option.kind === 'agent' ? option.agent.name : roleHandle(option.role)
}

/** How a pick is sent (shared/personMentions.ts). It also tells one line from another. */
export const pickId = (option: MentionOption): string =>
  option.kind === 'person' ? option.person.id : `${AGENT_PICK}${handleOf(option)}`

/** The id of a line in the page, which no space may be in. */
export const optionId = (list: string, option: MentionOption): string => `${list}-${encodeURIComponent(pickId(option))}`

const MONTH = 30 * 24 * 60 * 60 * 1000

/** Nobody saw it here for a month: it has no line until one types its name. */
const isLongGone = ({ isHere, lastAt }: OutsideAgent, now: number) =>
  !isHere && lastAt !== undefined && now - lastAt > MONTH

/** The lines for what is typed after the @, whatever their number. Somebody who may not
 *  ask an agent sees the people alone, and a group with nobody in it is not there. */
export function mentionGroups(
  query: string,
  { people, agents, asks, now }: { people: CanvasPerson[]; agents: OutsideAgent[]; asks: boolean; now: number },
): MentionGroup[] {
  const isTyped = query.trim() !== ''
  const drewFirst = [...agents].sort((a, b) => Number(b.drewFrame) - Number(a.drewFrame))
  const groups: MentionGroup[] = [
    {
      kind: 'person',
      options: people.filter((p) => nameMatches(p.name, query)).map((person) => ({ kind: 'person', person })),
    },
    {
      kind: 'agent',
      options: drewFirst
        .filter((agent) => asks && nameMatches(agent.name, query) && (isTyped || !isLongGone(agent, now)))
        .map((agent) => ({ kind: 'agent', agent })),
    },
    {
      kind: 'role',
      options: AGENT_ROLES.filter(
        (role) => asks && (nameMatches(roleHandle(role), query) || nameMatches(role.name, query)),
      ).map((role) => ({ kind: 'role', role })),
    },
  ]
  return groups.filter((group) => group.options.length > 0)
}

/** Whether a list of names is open, for the line above the bar. */
export const useMentionList = create<{ isOpen: boolean }>(() => ({ isOpen: false }))
