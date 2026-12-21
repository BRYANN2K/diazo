import type { AgentTask } from '../shared/types.ts'
import { sameRoute, type CardRouteChoice } from '../shared/cardRoute.ts'
import * as actions from './actions.ts'
import * as allowance from './allowance.ts'

/**
 * Changing who takes a waiting card (docs/runs.md, Who takes a card), and
 * what it costs: a card the resident may take spends one resident task, a
 * card left for an outside agent spends none. The change itself is one
 * synchronous step in actions.setCardRoute, so it never meets a claim half
 * way; the metering around it is undone when the change did not happen.
 */

/** What a caller reads when `route` is not a route. */
export const ROUTE_PROBLEM =
  'route is { to: "any" } or { to: "outside", agent? }, where agent is the name of an outside agent'

type RouteAnswer =
  { status: 200; body: AgentTask } | { status: 403 | 404 | 409; body: { error: string; used?: number; limit?: number } }

export async function changeCardRoute(
  canvasId: string,
  cardId: string,
  choice: CardRouteChoice,
  user: { id: string; name: string },
): Promise<RouteAnswer> {
  const card = actions.boardCard(canvasId, cardId)
  if (!card) return { status: 404, body: { error: 'card not found' } }
  /* asked before anything is spent */
  const refusal = actions.routeRefusal(canvasId, card)
  if (refusal) return { status: 409, body: { error: refusal } }
  if (sameRoute(card.route, choice.to === 'outside' ? choice : undefined)) return { status: 200, body: card }

  const gate = choice.to === 'any' ? await allowance.consumeResidentTask(user.id) : undefined
  if (gate && !gate.ok) return { status: 403, body: { error: 'resident_limit', used: gate.used, limit: gate.limit } }

  const held = gate && allowance.heldTask(gate, user.id)
  const change = actions.setCardRoute(canvasId, card, choice, user.name, held)
  /* the task spent on a change that lost, or the one the card held until now */
  const unspent = 'error' in change || !change.changed ? held : change.released
  if (unspent) {
    await allowance.giveBackResidentTask(unspent).catch((err: unknown) => {
      console.error('[cards] could not give a resident task back', err)
    })
  }
  if ('error' in change) return { status: 409, body: { error: change.error } }
  return { status: 200, body: change.card }
}
