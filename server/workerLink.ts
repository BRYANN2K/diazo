import { loggable } from './db/failure.ts'
import { queueDeps } from './runQueue.ts'
import { requestStop, requestWake, type Channel } from './runBridge.ts'
import * as runs from './runs.ts'

/**
 * The web process's line to its workers in separate mode (docs/runs.md,
 * Modes): there is work, this run is over. Both only save time. A worker looks
 * at the queue by itself every few seconds, and every request it makes for a
 * run that is over is refused.
 */

let channel: Channel | undefined

export function linkWorkers(to: Channel | undefined) {
  channel = to
}

const report = (err: unknown) => console.error('[worker-link] could not reach the workers', loggable(err))

/** A canvas has work waiting, also for a worker that was told to leave it. */
export async function callWorkers(canvasId: string): Promise<void> {
  if (!channel) return
  try {
    const waiting = runs.openRuns(canvasId).filter((run) => run.state === 'queued')
    /* asked for every canvas of a person whose desktop app comes online */
    if (!waiting.length) return
    await Promise.all(waiting.map((run) => runs.whenWritten(run.id)))
    await queueDeps.offerAgain(canvasId)
    await requestWake(channel)
  } catch (err) {
    report(err)
  }
}

/** A run ended here while a worker held it. */
export function dismissWorker(runId: string) {
  if (channel) requestStop(channel, runId, '').catch(report)
}
