import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import sharp from 'sharp'
import { decodePDFRawStream, PDFDocument, PDFName, PDFNumber, PDFRawStream } from 'pdf-lib'
import { findBrowserPath } from '../server/screenshot.ts'
import { Client, freePort, startServer, type Server } from './harness.ts'

/**
 * Server renders of a frame showing an uploaded image, on an instance whose
 * public origin the server itself cannot reach (a tailnet-only name, here a
 * `.invalid` one that never resolves): the screenshot, the card thumbnail and
 * the PDF must still show the image, because the renderer reads /a/ from
 * storage instead of fetching it.
 */

const PUBLIC_ORIGIN = 'https://render-assets.invalid:8850'
const GREEN = { r: 20, g: 160, b: 60 }
const WHITE = { r: 255, g: 255, b: 255 }
const IMAGE = { width: 40, height: 30 }

type Rgb = typeof GREEN

/** The colour of one pixel of an encoded image. */
async function pixelAt(image: Buffer, x: number, y: number): Promise<Rgb> {
  const { data, info } = await sharp(image).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const at = (y * info.width + x) * info.channels
  return { r: data[at] ?? -1, g: data[at + 1] ?? -1, b: data[at + 2] ?? -1 }
}

/** Equal within a JPEG's rounding. */
function near(actual: Rgb, expected: Rgb): boolean {
  return (
    Math.max(Math.abs(actual.r - expected.r), Math.abs(actual.g - expected.g), Math.abs(actual.b - expected.b)) <= 12
  )
}

/** A page whose top-left 100x100 is the image at `src`, white elsewhere. */
function framed(src: string): string {
  return (
    '<!doctype html><html><head></head><body style="margin:0;background:#fff">' +
    `<img src="${src}" alt="" style="display:block;width:100px;height:100px"></body></html>`
  )
}

describe.skipIf(!findBrowserPath())('rendering uploaded images when the public origin is unreachable', () => {
  let server: Server
  let owner: Client
  let canvasId: string
  let assetUrl: string

  beforeAll(async () => {
    const port = await freePort()
    server = await startServer({ PORT: String(port), BETTER_AUTH_URL: PUBLIC_ORIGIN })
    owner = await new Client(server).signUp('assets@test.dev', 'Asset Owner')
    canvasId = (await (await owner.post('/api/canvases', { name: 'Uploads' })).json()).id
    const png = await sharp({ create: { ...IMAGE, channels: 3, background: GREEN } })
      .png()
      .toBuffer()
    const uploaded = await owner.req(`/api/canvases/${canvasId}/assets`, {
      method: 'POST',
      body: new Uint8Array(png),
      headers: { 'Content-Type': 'image/png' },
    })
    expect(uploaded.status).toBe(200)
    assetUrl = ((await uploaded.json()) as { url: string }).url
  }, 70_000)

  afterAll(() => server?.stop())

  async function frameShowing(src: string): Promise<string> {
    const res = await owner.post(`/api/canvases/${canvasId}/frames`, {
      name: 'Image',
      x: 0,
      y: 0,
      width: 200,
      height: 200,
      html: framed(src),
    })
    return ((await res.json()) as { id: string }).id
  }

  async function screenshot(path: string): Promise<Buffer> {
    const res = await owner.get(path)
    expect(res.status, await res.clone().text()).toBe(200)
    return Buffer.from(await res.arrayBuffer())
  }

  it('hands out the upload under the unreachable public origin', () => {
    expect(assetUrl).toMatch(new RegExp(`^${PUBLIC_ORIGIN.replace(/\./g, '\\.')}/a/[A-Za-z0-9_-]+\\.png$`))
  })

  it('screenshots an image referenced by its absolute public URL', { timeout: 60_000 }, async () => {
    const frameId = await frameShowing(assetUrl)
    const png = await screenshot(`/i/${frameId}.png`)
    expect(await pixelAt(png, 50, 50)).toEqual(GREEN)
    expect(await pixelAt(png, 150, 150)).toEqual(WHITE)
  })

  it('screenshots an image referenced by its relative /a/ path', { timeout: 60_000 }, async () => {
    const frameId = await frameShowing(new URL(assetUrl).pathname)
    const png = await screenshot(`/i/${frameId}.png`)
    expect(await pixelAt(png, 50, 50)).toEqual(GREEN)
  })

  it('leaves an unknown asset blank', { timeout: 60_000 }, async () => {
    const frameId = await frameShowing('/a/Unknown0000.png')
    const png = await screenshot(`/i/${frameId}.png`)
    expect(await pixelAt(png, 50, 50)).toEqual(WHITE)
  })

  it('draws the image into the card thumbnail', { timeout: 60_000 }, async () => {
    const frameId = await frameShowing(assetUrl)
    const jpg = await screenshot(`/i/${frameId}.jpg?preview`)
    const seen = await pixelAt(jpg, 50, 50)
    expect(near(seen, GREEN), JSON.stringify(seen)).toBe(true)
  })

  it('embeds the image in the PDF export', { timeout: 60_000 }, async () => {
    const frameId = await frameShowing(assetUrl)
    const res = await owner.get(`/api/canvases/${canvasId}/export.pdf?frames=${frameId}`)
    expect(res.status).toBe(200)
    const pdf = await PDFDocument.load(new Uint8Array(await res.arrayBuffer()))
    const images = pdf.context
      .enumerateIndirectObjects()
      .map(([, object]) => object)
      .filter((object): object is PDFRawStream => object instanceof PDFRawStream)
      .filter((stream) => stream.dict.get(PDFName.of('Subtype')) === PDFName.of('Image'))
    const size = (stream: PDFRawStream, key: string) => (stream.dict.get(PDFName.of(key)) as PDFNumber).asNumber()
    const upload = images.find(
      (stream) => size(stream, 'Width') === IMAGE.width && size(stream, 'Height') === IMAGE.height,
    )
    expect(upload, 'the uploaded image is in the PDF').toBeDefined()
    /* 8-bit RGB samples: the first pixel is the upload's colour */
    const [r = -1, g = -1, b = -1] = decodePDFRawStream(upload!).decode()
    expect({ r, g, b }).toEqual(GREEN)
  })
})
