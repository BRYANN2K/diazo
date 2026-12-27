import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { rendererAvailable } from '../server/screenshot.ts'
import { Client, startServer, type Server } from './harness.ts'

/* POST /api/frames/:id/checks end to end: who may run it, what it answers
   without a renderer, and — where Chromium exists — that the result is
   stored on the frame and reused for an unchanged document. */

let server: Server

beforeAll(async () => {
  server = await startServer()
}, 70_000)

afterAll(() => server?.stop())

describe('frame checks over HTTP', () => {
  let client: Client
  let frameId: string
  let canvasId: string

  beforeAll(async () => {
    client = new Client(server)
    await client.signUp('checks@test.dev', 'Checker')
    canvasId = (await (await client.post('/api/canvases', { name: 'Checks' })).json()).id
    frameId = (
      await (
        await client.post(`/api/canvases/${canvasId}/frames`, {
          name: 'Phone',
          html: '<body style="margin:0"><div style="width:600px">wide</div><button style="width:20px;height:20px">x</button></body>',
        })
      ).json()
    ).id
  })

  async function frame() {
    const canvas = await (await client.get(`/api/canvases/${canvasId}`)).json()
    return canvas.frames.find((f: { id: string }) => f.id === frameId)
  }

  it('refuses a stranger', async () => {
    const stranger = new Client(server)
    await stranger.signUp('checks-stranger@test.dev', 'Stranger')
    const res = await stranger.post(`/api/frames/${frameId}/checks`, {})
    expect(res.status).toBe(403)
  })

  it.skipIf(rendererAvailable())('answers 503 when the server has no renderer', async () => {
    const res = await client.post(`/api/frames/${frameId}/checks`, {})
    expect(res.status).toBe(503)
    expect((await frame()).checks).toBeUndefined()
  })

  it.runIf(rendererAvailable())(
    'checks the frame, stores the result and reuses it for the same html',
    async () => {
      const res = await client.post(`/api/frames/${frameId}/checks`, {})
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.reused).toBe(false)
      expect(body.checks.viewports.map((v: { width: number }) => v.width)).toEqual([375, 768, 1440])
      expect(body.checks.issues.some((i: { ruleId: string }) => i.ruleId === 'FC-OVERFLOW')).toBe(true)
      expect(body.checks.issues.some((i: { ruleId: string }) => i.ruleId === 'FC-TAP')).toBe(true)
      expect((await frame()).checks.htmlHash).toBe(body.checks.htmlHash)
      const again = await (await client.post(`/api/frames/${frameId}/checks`, {})).json()
      expect(again.reused).toBe(true)
    },
    60_000,
  )

  it.runIf(rendererAvailable())(
    'answers with the checks first, then the sliders in a second message, and only for who asks',
    async () => {
      const slider =
        '<style data-doop-slider="Title" data-min="24" data-max="96" data-step="1">:root{--title:48}</style>'
      const html = `<html><head>${slider}<style>h1{margin:0;font-size:calc(var(--title)*1px)}</style></head><body style="margin:0"><h1>Unbelievable</h1></body></html>`
      const made = await client.post(`/api/canvases/${canvasId}/frames`, { name: 'Tuned', html })
      const { id } = await made.json()
      const read = async () => {
        const canvas = await (await client.get(`/api/canvases/${canvasId}`)).json()
        return canvas.frames.find((f: { id: string }) => f.id === id).checks
      }
      /* a page from before this change does not ask */
      const plain = await (await client.post(`/api/frames/${id}/checks`, {})).json()
      expect(plain.checks).not.toHaveProperty('sliders')
      const asked = await (await client.post(`/api/frames/${id}/checks`, { sliders: true })).json()
      expect(asked).toMatchObject({ ok: true, reused: true })
      expect(asked.checks).not.toHaveProperty('sliders')
      await expect
        .poll(async () => (await read()).sliders?.limits, { timeout: 20_000 })
        .toEqual({
          '--title': { past: { holds: expect.any(Number), ruleId: 'FC-OVERFLOW', onPhone: true, title: true } },
        })
      /* the list of issues and the score are those of the frame as it is */
      const { sliders: _, ...rest } = await read()
      expect(rest).toEqual(plain.checks)
      const forced = await (await client.post(`/api/frames/${id}/checks`, { force: true })).json()
      expect(forced.checks.sliders.limits).toHaveProperty('--title')
    },
    60_000,
  )
})
