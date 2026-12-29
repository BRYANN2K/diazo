import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { Client, until } from './harness.ts'
import { MODEL_LISTS } from './modelLists.ts'
import { RunBoard } from './runRig.ts'
import { StubModel, type StubTurn } from './stubModel.ts'
import { SeparateRig } from './workerRig.ts'

/**
 * A run in the worker, a process of its own, knows what the provider said of its
 * model: whether it sees images and the efforts it takes. The web process asked;
 * the worker reads the answer in the database and asks nobody.
 */

const BLIND = 'your model cannot view images'

let rig: SeparateRig
let stub: StubModel
let ann: Client

beforeAll(async () => {
  stub = await StubModel.start()
  stub.listsModels(MODEL_LISTS)
  rig = await SeparateRig.start(stub.providersEnv())
  ann = await new Client(rig.web).signUp('ann@test.dev', 'Ann')
  const connected = await ann.post('/api/model-account/openrouter-key', { apiKey: 'sk-or-worker-not-a-real-key' })
  expect(connected.status, await connected.clone().text()).toBe(200)
  await rig.startWorker()
}, 120_000)
afterAll(async () => {
  await stub?.stop()
  await rig?.stop()
})
beforeEach(() => {
  stub.asked.length = 0
})

const pick = async (model: string) =>
  expect((await ann.patch('/api/model-account/openrouter-key', { model })).status).toBe(200)

/** The first request of a card's run on this model, on a canvas of its own. */
async function firstTurnOn(model: string): Promise<StubTurn> {
  await pick(model)
  const board = await RunBoard.open(ann)
  await board.queueCard('Draw a pricing page')
  return until(async () => stub.turns.find((turn) => turn.model === model), `a request on ${model}`)
}

it('sends the efforts the provider lists, and tells a model without eyes so', async () => {
  /* Medium, on a model whose list is low, high and max: High */
  const seeing = await firstTurnOn('moonshotai/kimi-k3.1-pro')
  expect(seeing.effort).toBe('high')
  expect(seeing.system).not.toContain(BLIND)
  const blind = await firstTurnOn('z-ai/glm-5.3')
  expect(blind.effort).toBe('high')
  expect(blind.system).toContain(BLIND)
  /* no control in the list: no effort in the request */
  const plain = await firstTurnOn('moonshotai/kimi-k2.6')
  expect(plain.effort).toBeUndefined()
  expect(plain.system).not.toContain(BLIND)
  expect(stub.asked).toEqual([])
}, 60_000)

it('asks once for a connection made before the answers were kept, and keeps this one', async () => {
  await pick('moonshotai/kimi-k3')
  await rig.pg.query("update model_accounts set custom = null where kind = 'openrouter-key'")
  const board = await RunBoard.open(ann)
  for (const question of ['what is here?', 'and now?']) {
    await board.runOf(await board.ask(`@diazo ${question}`), 'done')
    expect(stub.turns.filter((turn) => turn.model === 'moonshotai/kimi-k3').at(-1)?.effort).toBe('high')
    expect(stub.asked).toHaveLength(1)
  }
}, 60_000)
