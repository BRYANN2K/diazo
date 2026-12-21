import type { ServerMessage } from '../shared/types.ts'
import type { Run, RunEvent, RunPage } from '../shared/runs.ts'

/**
 * What a run cost is for the people who spend it: a canvas's editors, as in
 * its usage panel (GET /api/canvases/:id/usage). Everyone else reads the same
 * run without the amount, over REST and in the room.
 */

export function withoutCost<R extends Run>(run: R): R {
  if (run.costUsd === undefined) return run
  const { costUsd: _cost, ...rest } = run
  return rest as R
}

function eventWithoutCost(event: RunEvent): RunEvent {
  if (event.type !== 'usage' || event.payload.costUsd === undefined) return event
  const { costUsd: _cost, ...payload } = event.payload
  return { ...event, payload }
}

export function pageWithoutCost(page: RunPage): RunPage {
  return { ...page, run: withoutCost(page.run), events: page.events.map(eventWithoutCost) }
}

/** A room message without a cost; the same object when it carries none, so
 *  the room only looks up who may read it when there is something to hide. */
export function messageWithoutCost(msg: ServerMessage): ServerMessage {
  if (msg.type === 'run') {
    const run = withoutCost(msg.run)
    return run === msg.run ? msg : { ...msg, run }
  }
  if (msg.type === 'run:event') {
    const event = eventWithoutCost(msg.event)
    return event === msg.event ? msg : { ...msg, event }
  }
  return msg
}
