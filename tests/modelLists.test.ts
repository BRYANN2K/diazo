import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Client, startServer, type Server } from './harness.ts'
import { MODEL_LISTS, type ListingKind } from './modelLists.ts'
import { StubModel } from './stubModel.ts'
import type { AgentRunners } from '../shared/agentRunner.ts'
import type { ModelOption } from '../shared/modelMenu.ts'

/**
 * OpenRouter, DeepSeek and Kimi over the REAL server, with a local stub in the
 * place of each: they are asked with the person's own key, and what they say of
 * a model (tools, images, efforts) is what Diazo offers. How a run uses it is in
 * workerModelLists.test.ts.
 */

let server: Server
let provider: StubModel
let people = 0

beforeAll(async () => {
  provider = await StubModel.start()
  server = await startServer({ ANTHROPIC_API_KEY: '', OPENAI_API_KEY: '', ...provider.providersEnv() })
}, 60_000)
afterAll(async () => {
  await server?.stop()
  await provider?.stop()
})
beforeEach(() => {
  provider.listsModels(MODEL_LISTS)
  provider.asked.length = 0
})

const KEYS: Record<ListingKind, string> = {
  'openrouter-key': 'sk-or-lists-not-a-real-key',
  'deepseek-key': 'sk-deepseekListsNotARealKey',
  'kimi-key': 'sk-kimiListsNotARealKey01',
  'kimi-code': 'sk-kimiCodeListsNotARealKey',
}

const somebody = () => new Client(server).signUp(`lists-${++people}@test.dev`, 'Somebody')
const connect = async (client: Client, kind: ListingKind) => {
  const res = await client.post(`/api/model-account/${kind}`, { apiKey: KEYS[kind] })
  expect(res.status, await res.clone().text()).toBe(200)
}
const connected = async (kind: ListingKind) => {
  const client = await somebody()
  await connect(client, kind)
  return client
}
const catalogOf = async (client: Client, kind: ListingKind) =>
  (await (await client.get(`/api/model-account/models?kind=${kind}`)).json()) as {
    models: ModelOption[]
    live: boolean
    error?: string
  }
const runnerOf = async (client: Client, kind: ListingKind) => {
  const { runners } = (await (await client.get('/api/agent-runners')).json()) as AgentRunners
  return runners.find((runner) => runner.provider === kind)!
}
const pick = (client: Client, kind: ListingKind, model: string) =>
  client.patch(`/api/model-account/${kind}`, { model }).then((res) => res.status)

describe('who is asked, and as whom', () => {
  it.each<[ListingKind, string]>([
    /* the list for this key: it follows the person's own settings at OpenRouter */
    ['openrouter-key', '/models/user'],
    ['deepseek-key', '/models'],
    ['kimi-key', '/models'],
    ['kimi-code', '/models'],
  ])('%s, with the key of the person alone', async (kind, path) => {
    const client = await connected(kind)
    expect(await catalogOf(client, kind)).toMatchObject({ live: true })
    expect(provider.asked.length).toBeGreaterThan(0)
    for (const asked of provider.asked) expect(asked).toMatchObject({ kind, path, key: `Bearer ${KEYS[kind]}` })
  })

  it('names Diazo to Kimi Code, whose terms ask for it', async () => {
    await connected('kimi-code')
    expect(provider.asked[0]?.client).toMatch(/^Diazo\/\d+\.\d+\.\d+/)
  })
})

describe('what is offered', () => {
  it('OpenRouter: what takes tools, newest first, each model once and under its own name', async () => {
    const { models } = await catalogOf(await connected('openrouter-key'), 'openrouter-key')
    expect(models.map(({ id, name, blurb }) => [id, name, blurb])).toEqual([
      ['moonshotai/kimi-k3.1-pro', 'Kimi K3.1 Pro', 'MoonshotAI'],
      ['qwen/qwen3.8-max-0902', 'Qwen3.8 Max', 'Qwen'],
      ['z-ai/glm-5.3', 'GLM 5.3', 'Z.ai'],
      ['moonshotai/kimi-k3', 'Kimi K3', 'MoonshotAI'],
      ['deepseek/deepseek-v4-pro', 'DeepSeek V4 Pro', 'DeepSeek'],
      ['google/gemini-3.7-flash', 'Gemini 3.7 Flash', 'Google'],
      ['moonshotai/kimi-k2.6', 'Kimi K2.6', 'MoonshotAI'],
      ['acme/gift-1:free', 'Gift 1 (free)', 'Acme'],
    ])
  })

  it('OpenRouter: opens on the current model of each maker', async () => {
    const client = await connected('openrouter-key')
    const first = (models: { id: string; recommended?: boolean }[]) =>
      models.filter((model) => model.recommended).map((model) => model.id)
    const current = ['moonshotai/kimi-k3.1-pro', 'z-ai/glm-5.3']
    expect(first((await catalogOf(client, 'openrouter-key')).models)).toEqual(current)
    expect(first((await runnerOf(client, 'openrouter-key')).models)).toEqual(current)
  })

  it('DeepSeek and Kimi: their models in their order, without what takes no tools', async () => {
    const listed = async (kind: ListingKind) =>
      (await catalogOf(await connected(kind), kind)).models.map(({ id, name, vision }) => [id, name, vision])
    expect(await listed('deepseek-key')).toEqual([
      ['deepseek-flash', 'DeepSeek V4.1 Flash', true],
      ['deepseek-v4-pro', 'DeepSeek V4 Pro', false],
    ])
    expect(await listed('kimi-key')).toEqual([
      ['kimi-k3.1-pro', 'Kimi K3.1 Pro', true],
      ['kimi-k3', 'Kimi K3', false],
    ])
    expect(await listed('kimi-code')).toEqual([
      ['k3.1-pro', 'Kimi K3.1 Pro', true],
      ['k3', 'Kimi K3', false],
    ])
  })

  it('gives each model the efforts its provider lists', async () => {
    const notches = async (kind: ListingKind) =>
      Object.fromEntries((await runnerOf(await connected(kind), kind)).models.map((m) => [m.id, m.notches]))
    expect(await notches('openrouter-key')).toMatchObject({
      'moonshotai/kimi-k3.1-pro': ['low', 'high', 'max'],
      /* `null` there is any effort, and nothing at all is no control */
      'qwen/qwen3.8-max-0902': ['low', 'medium', 'high', 'max'],
      'moonshotai/kimi-k2.6': [],
    })
    expect(await notches('deepseek-key')).toEqual({
      'deepseek-flash': ['low', 'high', 'max'],
      'deepseek-v4-pro': ['high', 'max'],
    })
    expect(await notches('kimi-key')).toEqual({ 'kimi-k3.1-pro': ['low', 'high', 'max'], 'kimi-k3': [] })
    expect(await notches('kimi-code')).toEqual({ 'k3.1-pro': ['low', 'high', 'max'], k3: [] })
  })

  it('holds a pick to the list, and follows it when it changes', async () => {
    const client = await connected('deepseek-key')
    expect(await pick(client, 'deepseek-key', 'deepseek-v5')).toBe(400)
    provider.listsModels({ 'deepseek-key': [{ id: 'deepseek-v5', name: 'deepseek-v5' }] })
    expect((await catalogOf(client, 'deepseek-key')).models[0]).toMatchObject({
      id: 'deepseek-v5',
      name: 'DeepSeek V5',
    })
    expect(await pick(client, 'deepseek-key', 'deepseek-v5')).toBe(200)
    expect(await pick(client, 'deepseek-key', 'deepseek-v4-pro')).toBe(400)
  })
})

describe('a provider that does not give its list', () => {
  it('says so, and makes up none', async () => {
    provider.listsModels(500)
    const { models, live, error } = await catalogOf(await connected('openrouter-key'), 'openrouter-key')
    /* the model in use alone, so that the picker has its name */
    expect(models.map((model) => model.id)).toEqual(['moonshotai/kimi-k2.6'])
    expect(live).toBe(false)
    expect(error).toContain('OpenRouter did not answer')
  })

  it('says that the key is refused', async () => {
    const client = await connected('kimi-key')
    provider.listsModels(401)
    expect(await catalogOf(client, 'kimi-key')).toMatchObject({
      live: false,
      error: expect.stringContaining('rejected the connected key') as string,
    })
  })

  it('keeps what it said last for the runs', async () => {
    const client = await connected('deepseek-key')
    provider.listsModels(500)
    expect(await catalogOf(client, 'deepseek-key')).toMatchObject({ live: false })
    expect(await pick(client, 'deepseek-key', 'deepseek-v4-pro')).toBe(200)
    expect(await pick(client, 'deepseek-key', 'deepseek-v9')).toBe(400)
  })
})
