import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProgressBatch } from '../server/jobContract.ts'

/**
 * The worker's side of a run's access (docs/runs.md, Modes), against a web
 * process that answers what the test wants: what the model said is sent until
 * it is taken, a refusal and another server's page are told from an answer that
 * is late, and one that does not come is said in the log.
 */

vi.mock('../server/db/index.ts', () => ({ db: { insert: () => ({ values: async () => {} }) } }))

const { JobClient } = await import('../server/jobClient.ts')

interface Asked {
  verb: string
  body: unknown
}

let server: http.Server
let asked: Asked[]
/** the status of each answer to come; 200 when there is none left */
let statuses: number[]
/** the body of each answer to come, and its type; `{}` when there is none left */
let bodies: { type: string; text: string }[]
/** called with the count of the requests so far, before one is answered */
let onRequest: (count: number) => void
let logged: string[]
let client: Awaited<ReturnType<typeof JobClient.access>>

beforeEach(async () => {
  asked = []
  statuses = []
  bodies = []
  onRequest = () => {}
  logged = []
  for (const level of ['log', 'warn'] as const)
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void logged.push(args.map(String).join(' ')))
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      asked.push({ verb: req.url?.split('/').at(-1) ?? '', body: JSON.parse(Buffer.concat(chunks).toString()) })
      onRequest(asked.length)
      const { type, text } = bodies.shift() ?? { type: 'application/json; charset=utf-8', text: '{}' }
      res.writeHead(statuses.shift() ?? 200, { 'content-type': type, location: '/login' })
      res.end(text)
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  client = await JobClient.access(`http://127.0.0.1:${port}`, 'run-1', 'runner:test')
})

afterEach(async () => {
  vi.restoreAllMocks()
  client.drop()
  server.closeAllConnections()
  await new Promise<void>((resolve) => server.close(() => resolve()))
})

const batches = () => asked.flatMap(({ verb, body }) => (verb === 'progress' ? [body as ProgressBatch] : []))
const words = (batch: ProgressBatch) => batch.events.flatMap((e) => (e.type === 'text' ? [e.text] : [])).join('')

describe('what the model said', () => {
  it.each([400, 413, 500])('is still there to send after a %i', async (status) => {
    statuses = [status]
    client.text('Drawing the hero.')
    await expect(client.turn({ content: [] })).rejects.toThrow(`answered ${status}`)
    client.text(' And the footer.')
    await client.turn({ content: [] })
    const [refused, again, rest] = batches()
    expect(again).toEqual(refused)
    expect(words(again!)).toBe('Drawing the hero.')
    expect(rest).toMatchObject({ n: 2 })
    expect(words(rest!)).toBe(' And the footer.')
  })

  it('is sent again, the same batch, while the web process is away', async () => {
    statuses = [503, 502]
    client.text('Drawing.')
    await client.turn({ content: [] })
    expect(batches()).toHaveLength(3)
    expect(new Set(batches().map((batch) => JSON.stringify(batch))).size).toBe(1)
  })

  it('does not keep the run from being settled when it cannot be sent', async () => {
    statuses = [413]
    client.text('Too long.')
    await client.settle({ end: 'finished', turns: 1, summary: 'Ready.' })
    expect(asked.map(({ verb }) => verb)).toEqual(['progress', 'settle'])
  })
})

describe('a refusal', () => {
  it.each([401, 403, 410])('ends the client on a %i, which it remembers', async (status) => {
    statuses = [status]
    await expect(client.open()).rejects.toThrow('the run is over')
    expect(client.over()).toBe(true)
    expect(client.refused).toBe(status)
    expect(asked).toHaveLength(1)
  })

  it('is not remembered when the run was dropped here', async () => {
    client.drop()
    await expect(client.open()).rejects.toThrow('the run is over')
    expect(client.refused).toBeUndefined()
    expect(asked).toEqual([])
  })

  it('may be a login page in between: it is not followed', async () => {
    statuses = [302]
    await expect(client.open()).rejects.toThrow('answered 302')
    expect(asked).toHaveLength(1)
  })

  it('may be a page with a 200: it is no answer to wait for', async () => {
    bodies = [{ type: 'text/html', text: '<!doctype html><h1>Sign in</h1>' }]
    await expect(client.open()).rejects.toThrow('answered 200, not in JSON, to open')
    expect(asked).toHaveLength(1)
  })
})

describe('no answer', () => {
  const gone = { status: 'gone' }
  const cutShort = { type: 'application/json', text: '{"status":"go' }
  const said = () => logged.map((line) => line.replace(/127\.0\.0\.1:\d+/, 'web'))

  it('may be one that breaks off: the request is sent again', async () => {
    bodies = [cutShort, { type: 'application/json', text: JSON.stringify(gone) }]
    expect(await client.open()).toEqual(gone)
    expect(asked).toHaveLength(2)
    expect(said()).toEqual([
      '[worker] run run-1, open at http://web: no answer (cut short), trying again',
      '[worker] run run-1, open at http://web: answered again',
    ])
  })

  it('is said once, then once a minute while it lasts, and when it is over', async () => {
    const started = Date.now()
    let now = started
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    /* a minute goes by before the third request is answered */
    onRequest = (count) => void (now = started + (count < 3 ? 0 : 60_000))
    statuses = [503, 503, 502, 503]
    client.text('A secret plan.')
    await client.turn({ content: [] })
    expect(asked).toHaveLength(5)
    expect(said()).toEqual([
      '[worker] run run-1, progress at http://web: no answer (503), trying again',
      '[worker] run run-1, progress at http://web: no answer (502), trying again',
      '[worker] run run-1, progress at http://web: answered again',
    ])
  })

  it('is said with its reason when nothing listens there', async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()))
    const opening = client.open()
    await vi.waitFor(() => expect(said()).toHaveLength(1))
    client.drop()
    await expect(opening).rejects.toThrow('the run is over')
    expect(said()).toEqual(['[worker] run run-1, open at http://web: no answer (ECONNREFUSED), trying again'])
  })
})
