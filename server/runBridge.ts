import type { PGlite } from '@electric-sql/pglite'
import { pglite } from './db/index.ts'
import { env } from './env.ts'
import type { Runner } from './runner.ts'

/**
 * Separate mode's link between the web process and its workers, over Postgres
 * LISTEN/NOTIFY (docs/runs.md, Modes): stop a run that is over, or look at the
 * queue because work is waiting. Inline mode needs none of it.
 *
 * It only saves time: a message that is lost costs a worker the wait until its
 * next look at the queue, or its next request, which is refused.
 */

export const RUN_CONTROL = 'doop_run_control'

/** One LISTEN/NOTIFY connection. */
export interface Channel {
  listen(channel: string, onPayload: (payload: string) => void): Promise<void>
  notify(channel: string, payload: string): Promise<void>
  close(): Promise<void>
}

export type ControlMessage = { type: 'stop'; runId: string; by: string } | { type: 'wake' }

function parseControl(payload: string): ControlMessage | undefined {
  try {
    const msg = JSON.parse(payload) as Partial<ControlMessage> & Record<string, unknown>
    if (msg.type === 'wake') return { type: 'wake' }
    if (msg.type === 'stop' && typeof msg.runId === 'string' && typeof msg.by === 'string')
      return { type: 'stop', runId: msg.runId, by: msg.by }
  } catch {
    /* not ours */
  }
  return undefined
}

const report = (what: string) => (err: unknown) => console.error(`[run-bridge] could not ${what}`, err)

/* ---- the worker's side ---- */

/** Hear the web process: a Stop reaches the runner holding the run, a wake
 *  makes a claiming runner look at the queue now. */
export async function followControl(channel: Channel, runner: Runner): Promise<void> {
  await channel.listen(RUN_CONTROL, (payload) => {
    const msg = parseControl(payload)
    if (msg?.type === 'stop') {
      if (runner.stop(msg.runId, msg.by)) console.log(`[run-bridge] stop run=${msg.runId} by=${msg.by}`)
    } else if (msg?.type === 'wake') void runner.poke()
  })
}

/* ---- the web process's side ---- */

/** Ask the worker to stop a run it holds. */
export function requestStop(channel: Channel, runId: string, by: string): Promise<void> {
  return channel.notify(RUN_CONTROL, JSON.stringify({ type: 'stop', runId, by } satisfies ControlMessage))
}

/** Tell the worker work is waiting. */
export function requestWake(channel: Channel): Promise<void> {
  return channel.notify(RUN_CONTROL, JSON.stringify({ type: 'wake' } satisfies ControlMessage))
}

/* ---- connections ---- */

/** A channel on a node-postgres connection of its own (LISTEN holds it). A
 *  dropped connection is opened again and `onReconnect` catches up. */
export async function pgChannel(url: string, onReconnect: () => void = () => {}): Promise<Channel> {
  const { Client } = await import('pg')
  const handlers = new Map<string, (payload: string) => void>()
  let closed = false
  let client = new Client({ connectionString: url })
  const connect = async (): Promise<void> => {
    client.on('notification', (msg) => {
      const handler = handlers.get(msg.channel)
      if (handler && msg.payload !== undefined) handler(msg.payload)
    })
    client.on('error', (err) => {
      console.error('[run-bridge] the LISTEN connection failed; opening it again', err)
      if (!closed) reopen()
    })
    await client.connect()
    for (const channel of handlers.keys()) await client.query(`LISTEN ${channel}`)
  }
  /** Until it is open again: Postgres may be down for longer than one try. */
  const reopen = () => {
    setTimeout(() => {
      if (closed) return
      client = new Client({ connectionString: url })
      connect().then(onReconnect, (err: unknown) => {
        report('reopen the LISTEN connection')(err)
        reopen()
      })
    }, 1_000).unref()
  }
  await connect()
  return {
    async listen(channel, onPayload) {
      if (!/^[a-z_]+$/.test(channel)) throw new Error(`not a channel name: ${channel}`)
      handlers.set(channel, onPayload)
      await client.query(`LISTEN ${channel}`)
    },
    async notify(channel, payload) {
      await client.query('SELECT pg_notify($1, $2)', [channel, payload])
    },
    async close() {
      closed = true
      await client.end()
    },
  }
}

/** A channel on an embedded PGlite: one process only (development, tests). */
export function pgliteChannel(pg: PGlite): Channel {
  const stops: (() => Promise<void>)[] = []
  return {
    async listen(channel, onPayload) {
      stops.push(await pg.listen(channel, onPayload))
    },
    async notify(channel, payload) {
      await pg.query('SELECT pg_notify($1, $2)', [channel, payload])
    },
    async close() {
      for (const stop of stops.splice(0)) await stop()
    },
  }
}

/** This process's channel: Postgres when DATABASE_URL is set, else the
 *  embedded PGlite opened by initDb. */
export async function openChannel(onReconnect?: () => void): Promise<Channel> {
  if (env.DATABASE_URL) return pgChannel(env.DATABASE_URL, onReconnect)
  if (!pglite) throw new Error('the database is not open yet')
  return pgliteChannel(pglite)
}
