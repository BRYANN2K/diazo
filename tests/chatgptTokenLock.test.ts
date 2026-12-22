import path from 'node:path'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'

/**
 * Two processes on one ChatGPT account (docs/runs.md, Modes): its refresh
 * token is spent once, whoever finds the access expired first, and a write
 * that fails says so without the tokens.
 */

const shared = vi.hoisted(() => ({ pg: undefined as PGlite | undefined }))

vi.mock('../server/db/index.ts', async () => {
  const { PGlite } = await import('@electric-sql/pglite')
  const { drizzle } = await import('drizzle-orm/pglite')
  const schema = await import('../server/db/schema.ts')
  shared.pg ??= new PGlite()
  return { db: drizzle(shared.pg, { schema }) }
})

const { drizzle } = await import('drizzle-orm/pglite')
const { migrate } = await import('drizzle-orm/pglite/migrator')
const { db } = await import('../server/db/index.ts')
const { modelAccounts } = await import('../server/db/schema.ts')
const { refreshLocked } = await import('../server/modelAccounts.ts')

beforeAll(async () => {
  await migrate(drizzle(shared.pg!), { migrationsFolder: path.resolve('server/db/migrations') })
}, 60_000)

beforeEach(async () => {
  await db.delete(modelAccounts)
  await db.insert(modelAccounts).values({
    userId: 'ann',
    kind: 'chatgpt',
    accessToken: 'old',
    refreshToken: 'refresh-1',
    expiresAt: 1,
    connectedAt: 1,
    updatedAt: 1,
  })
})

afterEach(() => void vi.restoreAllMocks())

const answers = () =>
  vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async () =>
      Response.json({ access_token: 'secret-access', refresh_token: 'secret-refresh', expires_in: 3600 }),
    )

it('spends the refresh token once for two processes that need it at the same time', async () => {
  const fetch = answers()
  const [web, worker] = await Promise.all([refreshLocked('ann'), refreshLocked('ann')])
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(web).toMatchObject({ accessToken: 'secret-access', refreshToken: 'secret-refresh' })
  expect(worker).toEqual(web)
})

it('says a write that failed without what it was writing', async () => {
  answers()
  await shared.pg!.exec('alter table model_accounts add constraint no_change check (updated_at = 1)')
  const err: unknown = await refreshLocked('ann').catch((e: unknown) => e)
  await shared.pg!.exec('alter table model_accounts drop constraint no_change')
  expect(err).toBeInstanceOf(Error)
  expect((err as Error).message).toBe('The refreshed ChatGPT connection could not be saved. Try again.')
  expect(JSON.stringify(err, Object.getOwnPropertyNames(err))).not.toMatch(/secret-/)
})

it('gives a refresh that never answers up, and the account is free again', async () => {
  const limit = new AbortController()
  vi.spyOn(AbortSignal, 'timeout').mockReturnValue(limit.signal)
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(
    (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('The refresh took too long.')))
      }),
  )
  const refresh = expect(refreshLocked('ann')).rejects.toThrow()
  await vi.waitFor(() => expect(fetch).toHaveBeenCalled())
  limit.abort()
  await refresh
  answers()
  expect(await refreshLocked('ann')).toMatchObject({ accessToken: 'secret-access' })
})
