import { afterAll, beforeAll, expect, it } from 'vitest'
import type { Canvas, CanvasMeta, Frame } from '../shared/types'
import { Client, startServer, type Server } from './harness.ts'

/* "Set as thumbnail": the frame Home previews a canvas by, through the HTTP
   API and across a restart. Without one, Home keeps Diazo's rule: the most
   recently touched frame. */

let server: Server
let owner: Client
let stranger: Client

beforeAll(async () => {
  server = await startServer({ RESIDENT_TASK_LIMIT: '0' })
  owner = new Client(server)
  await owner.signUp('thumb@test.dev', 'Thumb Owner')
  stranger = new Client(server)
  await stranger.signUp('thumb-stranger@test.dev', 'Thumb Stranger')
}, 60_000)

afterAll(() => server?.stop())

async function listed(client: Client, canvasId: string): Promise<CanvasMeta | undefined> {
  const canvases = (await (await client.get('/api/canvases')).json()) as CanvasMeta[]
  return canvases.find((c) => c.id === canvasId)
}

it('previews a picked thumbnail on Home, whatever is edited later, and the latest frame again once reset', async () => {
  const canvas: Canvas = await (await owner.post('/api/canvases', { name: 'Thumbs' })).json()
  const cover: Frame = await (await owner.post(`/api/canvases/${canvas.id}/frames`, { name: 'Cover', x: 0 })).json()
  const later: Frame = await (
    await owner.post(`/api/canvases/${canvas.id}/frames`, { name: 'Later', x: 2000, y: 0 })
  ).json()
  expect((await listed(owner, canvas.id))?.previewFrameId).toBe(later.id)

  const picked = await owner.put(`/api/canvases/${canvas.id}/thumbnail`, { frameId: cover.id })
  expect(picked.status).toBe(200)
  expect(await picked.json()).toEqual({ thumbnailFrameId: cover.id })
  /* editing another frame does not move the preview off the picked one */
  await owner.patch(`/api/frames/${later.id}`, { html: '<p>newer</p>' })
  expect((await listed(owner, canvas.id))?.previewFrameId).toBe(cover.id)
  const read: Canvas = await (await owner.get(`/api/canvases/${canvas.id}`)).json()
  expect(read.thumbnailFrameId).toBe(cover.id)

  expect((await owner.put(`/api/canvases/${canvas.id}/thumbnail`, { frameId: null })).status).toBe(200)
  expect((await listed(owner, canvas.id))?.previewFrameId).toBe(later.id)
})

it('falls back to the latest frame once the picked one is deleted', async () => {
  const canvas: Canvas = await (await owner.post('/api/canvases', { name: 'Gone' })).json()
  const first: Frame = await (await owner.post(`/api/canvases/${canvas.id}/frames`, { name: 'First' })).json()
  const second: Frame = await (await owner.post(`/api/canvases/${canvas.id}/frames`, { name: 'Second', x: 900 })).json()
  await owner.put(`/api/canvases/${canvas.id}/thumbnail`, { frameId: first.id })
  await owner.delete(`/api/frames/${first.id}`)
  expect((await listed(owner, canvas.id))?.previewFrameId).toBe(second.id)
})

it('refuses a frame of another canvas, a malformed body and a person without access', async () => {
  const canvas: Canvas = await (await owner.post('/api/canvases', { name: 'Guarded' })).json()
  const other: Canvas = await (await owner.post('/api/canvases', { name: 'Elsewhere' })).json()
  const foreign: Frame = await (await owner.post(`/api/canvases/${other.id}/frames`, { name: 'Foreign' })).json()
  expect((await owner.put(`/api/canvases/${canvas.id}/thumbnail`, { frameId: foreign.id })).status).toBe(404)
  expect((await owner.put(`/api/canvases/${canvas.id}/thumbnail`, { frameId: 7 })).status).toBe(400)
  expect((await stranger.put(`/api/canvases/${canvas.id}/thumbnail`, { frameId: null })).status).toBe(403)
})

it('keeps the picked thumbnail across a restart, and follows it to a copy', async () => {
  const canvas: Canvas = await (await owner.post('/api/canvases', { name: 'Durable thumb' })).json()
  const first: Frame = await (await owner.post(`/api/canvases/${canvas.id}/frames`, { name: 'First', x: 0 })).json()
  await owner.post(`/api/canvases/${canvas.id}/frames`, { name: 'Second', x: 900 })
  await owner.put(`/api/canvases/${canvas.id}/thumbnail`, { frameId: first.id })

  const { dataDir, port } = server
  server.stop({ keepData: true })
  await server.stopped
  server = await startServer({ PORT: String(port), RESIDENT_TASK_LIMIT: '0' }, dataDir)

  expect((await listed(owner, canvas.id))?.previewFrameId).toBe(first.id)
  const copy: Canvas = await (await owner.post(`/api/canvases/${canvas.id}/duplicate`, {})).json()
  const copiedFirst = copy.frames.find((f) => f.name === 'First')!
  expect(copy.thumbnailFrameId).toBe(copiedFirst.id)
  expect((await listed(owner, copy.id))?.previewFrameId).toBe(copiedFirst.id)
}, 70_000)
