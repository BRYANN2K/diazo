import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, startServer, type Server } from './harness.ts'
import type { AgentRunners } from '../shared/agentRunner.ts'
import {
  MAX_FAVORITES,
  parseFavorites,
  parseLastPick,
  readFavorites,
  type ModelPreferences,
} from '../shared/modelPreferences.ts'

/**
 * A person's model menu over the REAL server (./harness.ts): favourites kept
 * in their order and marked, never dropped, when what they run on is gone;
 * the last pick on every session of theirs; nothing shared between people.
 */

let server: Server
let alice: Client
let bob: Client

beforeAll(async () => {
  server = await startServer()
  alice = await new Client(server).signUp('prefs-alice@test.dev', 'Alice')
  bob = await new Client(server).signUp('prefs-bob@test.dev', 'Bob')
}, 70_000)
afterAll(() => server?.stop())

const OPUS = { provider: 'claude-local', model: 'opus' }
const FLASH = { provider: 'deepseek-key', model: 'deepseek-flash' }
const PRO = { provider: 'deepseek-key', model: 'deepseek-v4-pro' }

const preferences = async (client: Client) =>
  (await (await client.get('/api/agent-preferences')).json()) as ModelPreferences
const menu = async (client: Client) => (await (await client.get('/api/agent-runners')).json()) as AgentRunners
const star = (client: Client, favorites: unknown) => client.put('/api/agent-preferences/favorites', { favorites })
const availability = async (client: Client) =>
  (await menu(client)).favorites?.map((f) => [f.provider, f.model, f.available])

describe('favourites', () => {
  it('keeps their order, each once, and follows a reorder', async () => {
    expect(await preferences(alice)).toEqual({ favorites: [] })
    expect(await (await star(alice, [PRO, OPUS, FLASH, PRO])).json()).toEqual({ favorites: [PRO, OPUS, FLASH] })
    await star(alice, [FLASH, PRO, OPUS])
    expect((await preferences(alice)).favorites).toEqual([FLASH, PRO, OPUS])
  })

  it('marks what is not connected, or lost its model, and keeps it in its place', async () => {
    await star(alice, [FLASH, OPUS, { provider: 'deepseek-key', model: 'deepseek-v3' }])
    expect(await availability(alice)).toEqual([
      ['deepseek-key', 'deepseek-flash', false],
      ['claude-local', 'opus', false],
      ['deepseek-key', 'deepseek-v3', false],
    ])
    const connected = await alice.post('/api/model-account/deepseek-key', { apiKey: 'sk-prefs-not-a-real-key' })
    expect(connected.status, await connected.clone().text()).toBe(200)
    expect(await availability(alice)).toEqual([
      ['deepseek-key', 'deepseek-flash', true],
      ['claude-local', 'opus', false],
      ['deepseek-key', 'deepseek-v3', false],
    ])
    /* switched off is unavailable too, and still named in words */
    await alice.patch('/api/model-account/deepseek-key', { enabled: false })
    const off = await menu(alice)
    expect(off.favorites?.[0]).toEqual({
      ...FLASH,
      name: 'DeepSeek V4.1 Flash',
      connection: 'DeepSeek',
      available: false,
    })
    await alice.patch('/api/model-account/deepseek-key', { enabled: true })
    expect((await preferences(alice)).favorites).toHaveLength(3)
  })

  it('refuses more than the cap or an entry that is no model, changing nothing', async () => {
    const before = await preferences(alice)
    const many = Array.from({ length: MAX_FAVORITES + 1 }, (_, i) => ({ provider: 'chatgpt', model: `gpt-${i}` }))
    for (const bad of [many, [OPUS, { provider: 'nobody', model: 'x' }], [{ provider: 'chatgpt' }], 'opus', undefined])
      expect((await star(alice, bad)).status).toBe(400)
    expect(await preferences(alice)).toEqual(before)
    expect((await star(alice, many.slice(1))).status).toBe(200)
    await star(alice, before.favorites)
  })
})

describe('the last pick', () => {
  it('follows the person to a second session, without touching the favourites', async () => {
    const { favorites } = await preferences(alice)
    const pick = { provider: 'chatgpt', model: 'gpt-6-astra', effort: 'xhigh' }
    const saved = await alice.put('/api/agent-preferences/last-pick', { pick })
    /* the effort is kept as its notch */
    const lastPick = { ...pick, effort: 'max' }
    expect(await saved.json()).toEqual({ favorites, lastPick })
    const elsewhere = new Client(server)
    const signedIn = await elsewhere.post('/api/auth/sign-in/email', {
      email: 'prefs-alice@test.dev',
      password: 'password12345',
    })
    expect(signedIn.status).toBe(200)
    expect(await preferences(elsewhere)).toEqual({ favorites, lastPick })
    expect((await menu(elsewhere)).lastPick).toEqual(lastPick)
    /* and starring a model leaves the pick alone */
    await star(elsewhere, [OPUS])
    expect((await preferences(alice)).lastPick).toEqual(lastPick)
  })

  it('refuses a pick that names no model', async () => {
    for (const pick of [undefined, { provider: 'chatgpt' }, { provider: 'nobody', model: 'x' }])
      expect((await alice.put('/api/agent-preferences/last-pick', { pick })).status).toBe(400)
  })
})

describe('whose they are', () => {
  it('shows and changes only the signed-in person’s own', async () => {
    const mine = await preferences(alice)
    expect(await preferences(bob)).toEqual({ favorites: [] })
    /* no field of the request names another person */
    const { id } = (await (await alice.get('/api/auth/get-session')).json()).user as { id: string }
    await bob.put(`/api/agent-preferences/favorites?userId=${id}`, { userId: id, favorites: [PRO] })
    expect((await preferences(bob)).favorites).toEqual([PRO])
    expect(await preferences(alice)).toEqual(mine)
    expect((await menu(bob)).favorites).toHaveLength(1)
  })

  it('answers nobody signed out', async () => {
    const guest = new Client(server)
    expect((await guest.get('/api/agent-preferences')).status).toBe(401)
    expect((await star(guest, [PRO])).status).toBe(401)
  })
})

describe('the menu', () => {
  it('gives every model its notches, in one call with the favourites', async () => {
    expect((await alice.put('/api/local-agent', { enabled: true, model: 'opus' })).status).toBe(200)
    const { runners, favorites } = await menu(alice)
    expect(favorites?.length).toBeGreaterThan(0)
    const plan = runners.find((r) => r.provider === 'claude-local')
    expect(plan?.models.find((m) => m.id === 'opus')).toMatchObject({
      name: 'Latest Opus',
      blurb: expect.any(String) as string,
      notches: ['low', 'medium', 'high', 'max'],
    })
    expect(plan?.models.find((m) => m.id === 'claude-haiku-4-5')?.notches).toEqual([])
    const deepseek = runners.find((r) => r.provider === 'deepseek-key')
    expect(deepseek?.models.map((m) => m.notches)).toEqual([
      ['low', 'high', 'max'],
      ['low', 'high', 'max'],
    ])
    /* the aliases and any pinned Claude id are models the Plan runs */
    await star(alice, [OPUS, { provider: 'claude-local', model: 'claude-opus-9' }])
    expect(await availability(alice)).toEqual([
      ['claude-local', 'opus', true],
      ['claude-local', 'claude-opus-9', true],
    ])
  })
})

describe('reading what was stored', () => {
  it('passes over an entry that is no longer one, and never throws', () => {
    expect(readFavorites([OPUS, { provider: 'gone', model: 'x' }, null])).toEqual([OPUS])
    expect(readFavorites(null)).toEqual([])
    expect(parseFavorites([{ ...OPUS, model: '  opus ' }])).toEqual({ favorites: [OPUS] })
    expect(parseLastPick({ provider: 'chatgpt', model: 'gpt-5', effort: 'turbo' })).toEqual({
      provider: 'chatgpt',
      model: 'gpt-5',
    })
  })
})
