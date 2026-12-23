import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { startServer, type Server } from './harness.ts'

/* Vite names every file it writes to dist/assets after its content, so a
   browser may keep one for a year without asking again. index.html names those
   files, so it must keep being revalidated, or a deploy never reaches anyone. */

let server: Server

const LARGE_SCRIPT = 'export const label = "Diazo"\n'.repeat(500)

beforeAll(async () => {
  server = await startServer({ NODE_ENV: 'production', BETTER_AUTH_SECRET: 'test-secret-not-for-real-use' })
  /* the production server serves <cwd>/dist, read per request */
  const dist = path.join(server.dataDir, 'dist')
  mkdirSync(path.join(dist, 'assets'), { recursive: true })
  writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>Diazo</title>')
  writeFileSync(path.join(dist, 'assets', 'index-Bq3xY7a1.js'), 'export {}')
  writeFileSync(path.join(dist, 'assets', 'large-Cd4zW8b2.js'), LARGE_SCRIPT)
  writeFileSync(path.join(dist, 'assets', 'font-De5xV9c3.woff2'), Buffer.alloc(5000))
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

it.each(['br', 'gzip'])('compresses a script with %s', async (encoding) => {
  const res = await fetch(`${server.base}/assets/large-Cd4zW8b2.js`, { headers: { 'accept-encoding': encoding } })
  expect(res.headers.get('content-encoding')).toBe(encoding)
  expect(res.headers.get('vary')).toContain('Accept-Encoding')
  expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
  expect(await res.text()).toBe(LARGE_SCRIPT)
})

it('sends a script as it is to a client that accepts no compression', async () => {
  const res = await fetch(`${server.base}/assets/large-Cd4zW8b2.js`, { headers: { 'accept-encoding': 'identity' } })
  expect(res.headers.get('content-encoding')).toBeNull()
  expect(await res.text()).toBe(LARGE_SCRIPT)
})

it('leaves fonts alone, which are already compressed', async () => {
  const res = await fetch(`${server.base}/assets/font-De5xV9c3.woff2`, { headers: { 'accept-encoding': 'br, gzip' } })
  expect(res.headers.get('content-encoding')).toBeNull()
})

it('answers 304 to a browser that holds the compressed copy', async () => {
  const url = `${server.base}/assets/large-Cd4zW8b2.js`
  const first = await fetch(url, { headers: { 'accept-encoding': 'br' } })
  await first.arrayBuffer()
  const again = await fetch(url, {
    /* without a cache-control of its own, fetch sends no-cache with an if-none-match */
    headers: {
      'accept-encoding': 'br',
      'cache-control': 'max-age=0',
      'if-none-match': first.headers.get('etag') ?? '',
    },
  })
  expect(again.status).toBe(304)
})

it('answers a range request with the whole script', async () => {
  const res = await fetch(`${server.base}/assets/large-Cd4zW8b2.js`, {
    headers: { 'accept-encoding': 'br', range: 'bytes=0-99' },
  })
  expect(res.status).toBe(200)
  expect(await res.text()).toBe(LARGE_SCRIPT)
})
