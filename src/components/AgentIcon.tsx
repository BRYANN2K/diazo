import { roleByAgentName } from '../../shared/agents'

/** whether a name is the built-in Diazo Agent: one of the resident roles,
 *  under its current name or a former one (a stored `Doop`) */
export function isDiazoAgent(name: string): boolean {
  return roleByAgentName(name.trim()) !== undefined
}
