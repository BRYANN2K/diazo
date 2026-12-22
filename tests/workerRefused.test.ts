import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Client, until } from './harness.ts'
import { RunBoard } from './runRig.ts'
import { StubModel } from './stubModel.ts'
import { SeparateRig } from './workerRig.ts'

/**
 * A run a worker claims and cannot open (docs/runs.md, Modes): something in
 * front of the web process refuses every request, or the web process knows
 * that the run is over when its row still says that it waits. Neither costs
 * more than a request now and then, nor keeps the other runs waiting, nor
 * leaves a row behind. One slot, so a run tried without a pause would show.
 */

let rig: SeparateRig
let stub: StubModel
let ann: Client
let board: RunBoard

beforeAll(async () => {
  ;[rig, stub] = await Promise.all([SeparateRig.start({ DOOP_RUNNER_CONCURRENCY: '1' }), StubModel.start()])
  ann = await new Client(rig.web).signUp('ann@test.dev', 'Ann')
  await stub.connect(ann)
  stub.says(() => ({ text: 'Hello.' }))
}, 120_000)

afterAll(async () => {
  await stub?.stop()
  await rig?.stop()
})

beforeEach(async () => {
  board = await RunBoard.open(ann)
})

const openAccesses = () => rig.pg.query('select 1 from agent_jobs where ended_at is null')
const claimsIn = (log: string) => log.split('[runner] claim ').length - 1

/** A proxy with a login in front of the web process, until it lets workers in.
 *  Some answer their login page with a 200. */
async function guard(status: number) {
  let lets = false
  let refused = 0
  const server = http.createServer((req, res) => {
    if (!lets) {
      refused++
      res.writeHead(status, { 'content-type': 'text/html' }).end('<h1>Sign in</h1>')
      return
    }
    const { headers, method, url } = req
    const onward = http.request({ host: '127.0.0.1', port: rig.web.port, path: url, method, headers }, (answer) => {
      res.writeHead(answer.statusCode ?? 502, answer.headers)
      answer.pipe(res)
    })
    onward.on('error', () => res.destroy())
    req.pipe(onward)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    refused: () => refused,
    letIn: () => void (lets = true),
    stop() {
      server.closeAllConnections()
      server.close()
    },
  }
}

describe('a run its worker cannot open', () => {
  it.each([
    [403, 'refused with 403'],
    [200, 'answered 200, not in JSON'],
  ])(
    'costs a request now and then behind a login that answers %i, and is worked once let in',
    async (status, said) => {
      const proxy = await guard(status)
      const elsewhere = await RunBoard.open(ann)
      const asks = [await board.ask('@diazo hello'), await elsewhere.ask('@diazo hello too')]
      const worker = await rig.startWorker({ DOOP_WEB_URL: proxy.url })
      try {
        await until(() => proxy.refused() > 0, 'a first request')
        await new Promise((resolve) => setTimeout(resolve, 3_000))
        /* neither the same run nor the next one is tried at once */
        expect(proxy.refused()).toBe(1)
        expect(claimsIn(worker.log())).toBe(1)
        expect(worker.log()).toContain(said)
        expect(await openAccesses()).toEqual([])
        proxy.letIn()
        await Promise.all([board.runOf(asks[0]!, 'done'), elsewhere.runOf(asks[1]!, 'done')])
      } finally {
        await worker.stop()
        proxy.stop()
      }
    },
    60_000,
  )

  it('leaves the queue when the web process knows it is over, and holds nobody back', async () => {
    const card = await board.queueCard('Draw')
    const run = await board.runOf(card, 'queued')
    const stateStored = async () =>
      (await rig.pg.query<{ state: string }>('select state from runs where id = $1', [run.id]))[0]?.state
    await until(async () => (await stateStored()) === 'queued', 'the run to be stored')
    const accept = await rig.refuseWrites('runs')
    expect((await ann.post(`/api/runs/${run.id}/stop`)).status).toBe(200)
    await accept()
    expect((await board.run(run.id)).run.state).toBe('stopped')
    expect(await stateStored()).toBe('queued')

    const worker = await rig.startWorker()
    try {
      const elsewhere = await RunBoard.open(ann)
      await Promise.all([
        board.runOf(await board.ask('@diazo hello'), 'done'),
        elsewhere.runOf(await elsewhere.ask('@diazo hello'), 'done'),
      ])
      expect(await stateStored()).toBe('stopped')
      expect(worker.log().split(`claim run=${run.id}`)).toHaveLength(2)
      expect(await rig.pg.query('select 1 from agent_jobs where run_id = $1', [run.id])).toEqual([])
      await until(async () => (await openAccesses()).length === 0, 'every access to be closed')
    } finally {
      await worker.stop()
    }
  }, 60_000)
})
