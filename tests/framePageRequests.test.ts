import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import sharp from 'sharp'
import type { HTTPResponse, Page } from 'puppeteer-core'
import type { drizzle as pgliteDrizzle } from 'drizzle-orm/pglite'
import { db } from '../server/db/index.ts'
import { createAsset, type AssetMeta } from '../server/assets.ts'
import { findBrowserPath, guardFramePageRequests } from '../server/screenshot.ts'
import type { fetchPinnedPublicUrl } from '../server/publicUrl.ts'
import { pagePerTest } from './browser.ts'

/**
 * The request rules of a page the server renders frame HTML in, in a real
 * Chromium: the app's own /a/ uploads are answered from the asset store,
 * never fetched (the public origin may be a tailnet name the server cannot
 * reach), and every other request keeps the public-network guard.
 */

const mocks = vi.hoisted(() => {
  const objects = new Map<string, Buffer>()
  return { objects, getObject: vi.fn(async (key: string) => objects.get(key) ?? null) }
})

vi.mock('../server/db/index.ts', async () => {
  const { PGlite } = await import('@electric-sql/pglite')
  const { drizzle } = await import('drizzle-orm/pglite')
  const schema = await import('../server/db/schema.ts')
  return { db: drizzle(new PGlite(), { schema }) }
})
vi.mock('../server/storage.ts', () => ({
  storageMode: 'disk',
  putObject: async (key: string, buf: Buffer) => void mocks.objects.set(key, buf),
  getObject: mocks.getObject,
}))

/* `.invalid` never resolves: anything that reached the network would fail */
const APP = 'https://app.invalid:8850'

let png: Buffer
let asset: AssetMeta
/* the guard's pinned fetch: what would have gone to the network */
const fetchUrl = vi.fn<typeof fetchPinnedPublicUrl>()

beforeAll(async () => {
  const { migrate } = await import('drizzle-orm/pglite/migrator')
  await migrate(db as unknown as ReturnType<typeof pgliteDrizzle>, { migrationsFolder: 'server/db/migrations' })
  png = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#14a03c' } })
    .png()
    .toBuffer()
  asset = await createAsset(png, { uploadedBy: 'Tester' })
}, 30_000)

afterEach(() => {
  fetchUrl.mockReset()
  mocks.getObject.mockClear()
})

describe.skipIf(!findBrowserPath())('frame page requests', { timeout: 30_000 }, () => {
  const pages = pagePerTest()

  /** A page under the frame rules, holding `body` the way loadFrameInto
   *  does (a <base> on the app origin); what each request came back as. */
  async function render(
    body: string,
  ): Promise<{ page: Page; responses: Map<string, HTTPResponse>; failed: Set<string> }> {
    const page = await pages.open()
    const responses = new Map<string, HTTPResponse>()
    const failed = new Set<string>()
    page.on('response', (response) => void responses.set(response.url(), response))
    page.on('requestfailed', (request) => void failed.add(request.url()))
    await guardFramePageRequests(page, { appOrigin: APP, fetchUrl })
    await page.setContent(`<!doctype html><html><head><base href="${APP}/"></head><body>${body}</body></html>`, {
      waitUntil: 'load',
    })
    return { page, responses, failed }
  }

  const status = (responses: Map<string, HTTPResponse>, url: string) => responses.get(url)?.status()

  const naturalWidths = (page: Page) => page.$$eval('img', (images) => images.map((image) => image.naturalWidth))

  it('answers an asset by its absolute and its relative URL from storage, never the network', async () => {
    const absolute = `${APP}/a/${asset.id}.png`
    const { page, responses } = await render(`<img src="${absolute}"><img src="/a/${asset.id}.png">`)
    expect(await naturalWidths(page)).toEqual([40, 40])
    expect(status(responses, absolute)).toBe(200)
    expect(fetchUrl).not.toHaveBeenCalled()
  })

  it('serves the headers the HTTP route does, so a font loads cross-origin', async () => {
    const url = `${APP}/a/${asset.id}.png`
    const { page, responses } = await render(`<img src="${url}">`)
    expect(responses.get(url)?.headers()).toMatchObject({
      'content-type': 'image/png',
      'cache-control': 'public, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
      'access-control-allow-origin': '*',
    })
    /* the page sits on about:blank: reading the body is a cross-origin read */
    const size = await page.evaluate(async (asset) => (await (await fetch(asset)).arrayBuffer()).byteLength, url)
    expect(size).toBe(png.length)
    expect(fetchUrl).not.toHaveBeenCalled()
  })

  it('answers an unknown asset with a 404 and makes no network request', async () => {
    const unknown = `${APP}/a/Unknown0000.png`
    const { page, responses, failed } = await render(`<img src="${unknown}" alt="">`)
    expect(await naturalWidths(page)).toEqual([0])
    expect(status(responses, unknown)).toBe(404)
    expect(failed.has(unknown)).toBe(false)
    expect(fetchUrl).not.toHaveBeenCalled()
  })

  it('rejects a malformed asset path without reading the store', async () => {
    const select = vi.spyOn(db, 'select')
    const malformed = [
      `${APP}/a/abc`,
      `${APP}/a/a.b.png`,
      `${APP}/a/%2e%2e%2fsecret.png`,
      `${APP}/a/${asset.id}.PNG`,
      `${APP}/a/sub/${asset.id}.png`,
    ]
    const { responses } = await render(malformed.map((url) => `<img src="${url}" alt="">`).join(''))
    for (const url of malformed) expect(status(responses, url), url).toBe(404)
    expect(select).not.toHaveBeenCalled()
    select.mockRestore()
    expect(mocks.getObject).not.toHaveBeenCalled()
    expect(fetchUrl).not.toHaveBeenCalled()
  })

  it('serves the stored extension only', async () => {
    const wrongExt = `${APP}/a/${asset.id}.jpg`
    const { responses } = await render(`<img src="${wrongExt}" alt="">`)
    expect(status(responses, wrongExt)).toBe(404)
    expect(fetchUrl).not.toHaveBeenCalled()
  })

  it('keeps the public-network rules for everything else', async () => {
    fetchUrl.mockImplementation(
      async () => new Response(new Uint8Array(png), { status: 200, headers: { 'content-type': 'image/png' } }),
    )
    const elsewhere = `https://cdn.example.com/a/${asset.id}.png`
    const privateHosts = [`http://127.0.0.1:9/a/${asset.id}.png`, `http://10.0.0.1/a/${asset.id}.png`]
    const dataUrl = `data:image/png;base64,${png.toString('base64')}`
    const { page, failed } = await render(
      [elsewhere, ...privateHosts, dataUrl].map((url) => `<img src="${url}" alt="">`).join(''),
    )
    /* another origin's /a/ is not ours: it goes through the pinned fetch */
    expect(fetchUrl.mock.calls.map(([url]) => String(url))).toEqual([elsewhere])
    /* private addresses stay blocked, whatever their path */
    for (const url of privateHosts) expect(failed.has(url), url).toBe(true)
    expect(await naturalWidths(page)).toEqual([40, 0, 0, 40])
  })
})
