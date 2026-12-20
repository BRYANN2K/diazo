import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { startServer, type Server } from './harness.ts'

/* Vite names every file it writes to dist/assets after its content, so a
   browser may keep one for a year without asking again. index.html names those
   files, so it must keep being revalidated, or a deploy never reaches anyone. */

let server: Server

beforeAll(async () => {
  server = await startServer({ NODE_ENV: 'production', BETTER_AUTH_SECRET: 'test-secret-not-for-real-use' })
  /* the production server serves <cwd>/dist, read per request */
  const dist = path.join(server.dataDir, 'dist')
  mkdirSync(path.join(dist, 'assets'), { recursive: true })
  writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>Diazo</title>')
  writeFileSync(path.join(dist, 'assets', 'index-Bq3xY7a1.js'), 'export {}')
}, 70_000)

afterAll(() => server?.stop())

it('caches a hashed asset as immutable for a year', async () => {
  const res = await fetch(`${server.base}/assets/index-Bq3xY7a1.js`)
  expect(res.status).toBe(200)
  expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
})

it('keeps revalidating index.html, at the root and as the app shell', async () => {
  for (const pathname of ['/index.html', '/c/some-canvas']) {
    const res = await fetch(`${server.base}${pathname}`)
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control') ?? '').not.toContain('immutable')
  }
})

it('still answers a missing asset with a 404, not the app shell', async () => {
  const res = await fetch(`${server.base}/assets/gone-0000.js`)
  expect(res.status).toBe(404)
  expect(res.headers.get('cache-control') ?? '').not.toContain('immutable')
})
