import { roleByAgentName } from './agents.ts'

/**
 * Who may take a waiting board card (docs/runs.md, Who takes a card).
 *
 * A card with no route is for anyone: the Diazo Agent takes it at once, as it
 * always did, unless an outside agent claims it first. A card routed
 * `outside` is left for an agent connected over MCP, optionally one of them
 * by name: the Diazo Agent never takes it, and it waits until one does.
 */

/** Set on a card (and its run) left for outside agents; absent = anyone. */
export interface CardRoute {
  to: 'outside'
  /** the one outside agent it is left for, by the name it gives itself */
  agent?: string
}

/** What a request asks for: back to anyone, or outside. */
export type CardRouteChoice = { to: 'any' } | CardRoute

const MAX_AGENT_NAME = 80

/**
 * The route a request carried. Undefined when it is not one: a misspelt route
 * must not fall back to the Diazo Agent, which would start work nobody asked it for.
 */
export function parseCardRoute(value: unknown): CardRouteChoice | undefined {
  if (!value || typeof value !== 'object') return undefined
  const { to, agent } = value as Record<string, unknown>
  if (agent !== undefined && agent !== null && typeof agent !== 'string') return undefined
  const name = agent?.trim() ?? ''
  if (to === 'any') return name ? undefined : { to: 'any' }
  if (to !== 'outside' || name.length > MAX_AGENT_NAME) return undefined
  /* the resident's own roles are not outside agents */
  if (name && roleByAgentName(name)) return undefined
  return { to: 'outside', ...(name ? { agent: name } : {}) }
}

/** The route as the database's two columns say it. */
export function readCardRoute(to: string | null, agent: string | null): CardRoute | undefined {
  return to === 'outside' ? { to: 'outside', ...(agent ? { agent } : {}) } : undefined
}

export function sameRoute(a: CardRoute | undefined, b: CardRoute | undefined): boolean {
  return a?.to === b?.to && (a?.agent ?? '') === (b?.agent ?? '')
}

const normalized = (name: string) => name.trim().toLowerCase()

/** The card names this agent. Names are compared without case. */
export function routeNames(route: CardRoute | undefined, agent: string | undefined): boolean {
  return Boolean(route?.agent && agent && normalized(route.agent) === normalized(agent))
}

/** This outside agent may take the card: it is for anyone, for any outside
 *  agent, or for this one. */
export function routeAllows(route: CardRoute | undefined, agent: string): boolean {
  return !route?.agent || routeNames(route, agent)
}
