import { Client as McpClient } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, startServer, type Server } from './harness.ts'

/**
 * Frame design history against the REAL server (see ./harness.ts): what a
 * replace, a stream and a burst of tweaks each leave behind, that a restore
 * brings a design back at its size and is itself reversible, and that the
 * history is as private as the canvas.
 */

const DOC_A = '<!doctype html><html><body><h1>Alpha</h1><p>the first design, by hand</p></body></html>'
const DOC_B =
  '<!doctype html><html><body><main><h2>Beta</h2><section>a completely different design</section></main></body></html>'
const DOC_C =
  '<!doctype html><html><head><style>body{margin:0}</style></head><body><article>Gamma</article></body></html>'

interface VersionRow {
  id: string
  savedBy: string
  savedByKind?: string
  savedAt: number
  width: number
  height: number
  htmlBytes: number
}

let server: Server

beforeAll(async () => {
  server = await startServer()
}, 70_000)

afterAll(() => server?.stop())

/* versions are filed behind the response, not before it */
async function eventually<T>(read: () => Promise<T>, ok: (value: T) => boolean): Promise<T> {
  const deadline = Date.now() + 3000
  for (;;) {
    const value = await read()
    if (ok(value) || Date.now() > deadline) return value
    await new Promise((r) => setTimeout(r, 50))
  }
}

async function versionsOf(client: Client, frameId: string, count: number): Promise<VersionRow[]> {
  return eventually(
    async () => (await (await client.get(`/api/frames/${frameId}/versions`)).json()) as VersionRow[],
    (list) => list.length === count,
  )
}

describe('frame version history', () => {
  let client: Client
  let canvasId: string

  beforeAll(async () => {
    client = new Client(server)
    await client.signUp('versions@test.dev', 'Vera')
    canvasId = (await (await client.post('/api/canvases', { name: 'History' })).json()).id
  })

  async function newFrame(name: string, html: string, size: { width?: number; height?: number } = {}) {
    const res = await client.post(`/api/canvases/${canvasId}/frames`, { name, html, ...size })
    return (await res.json()) as { id: string; html: string; width: number; height: number }
  }

  describe('an id that several things have', () => {
    const card = (words: string, id = 'card') => `<p data-doop-id="${id}">${words}</p>`
    const page = (...cards: string[]) => `<!doctype html><html><body>${cards.join('')}</body></html>`
    const second = { selector: 'body:nth-of-type(1) > p:nth-of-type(2)' }
    const box = { x: 0, y: 0, width: 80, height: 40 }
    let agent: McpClient

    beforeAll(async () => {
      const key = (await (await client.post('/api/agent-keys', { name: 'reader' })).json()) as { secret: string }
      agent = new McpClient({ name: 'reader', version: '1.0.0' })
      await agent.connect(
        new StreamableHTTPClientTransport(new URL('/mcp', server.base), {
          requestInit: { headers: { Authorization: `Bearer ${key.secret}` } },
        }),
      )
    })
    afterAll(() => agent?.close())

    interface Seen {
      id: string
      html: string
      updatedAt: number
    }
    const frameWith = async (...cards: string[]) => (await newFrame('shared', page(...cards))) as unknown as Seen
    const edit = (frame: Seen, ...cards: string[]) =>
      client.patch(`/api/frames/${frame.id}`, { html: page(...cards) }).then((r) => r.json() as Promise<Seen>)
    /** draw on a thing as a tab does that shows this version of the frame, soon or late */
    const drawOn = async ({ id, updatedAt }: Seen, elementId: string, text: string, more: object = {}) => {
      const drawn = await client.post(`/api/canvases/${canvasId}/marks`, {
        frameId: id,
        strokesIn: 'frame',
        frame: { updatedAt },
        strokes: [{ kind: 'pen', points: [0, 40, 80].map((x) => ({ x, y: 20 })) }],
        targets: [{ frameId: id, kind: 'element', relation: 'crosses', elementId, tag: 'p', text, bbox: box, ...more }],
      })
      expect(drawn.status).toBeLessThan(300)
      return (await drawn.json()) as { id: string; targets: Array<{ elementId: string }> }
    }
    const read = async ({ id }: Seen) => {
      const answer = await agent.callTool({
        name: 'get_review',
        arguments: { canvas_id: canvasId, frame_id: id, include_images: false },
      })
      return (answer.content as Array<{ text?: string }>)[1]!.text!
    }
    const refuses = async (frame: Seen) => {
      const said = await read(frame)
      expect(said).toContain('Other elements have had its id')
      expect(said).not.toContain('```')
    }

    it('gives no code once the others are left, and gives it when it always was alone', async () => {
      const shared = await frameWith(card('Free'), card('Pro'))
      await drawOn(shared, 'card', 'Pro')
      await edit(shared, card('Free'))
      await refuses(shared)
      const alone = await frameWith(card('Pro'))
      await drawOn(alone, 'card', 'Pro')
      await edit(alone, card('Team'))
      expect(await read(alone)).toContain(card('Team'))
    })

    it.each(['card', 'button'])('knows it of a drawing on %s that comes after the edit', async (id) => {
      /* drawn without a network, and the frame changed in one burst, which the history does not file */
      for (const [free, pro] of [
        ['Free', 'Pro'],
        ['Buy', 'Buy'],
      ] as const) {
        for (const path of [second, {}]) {
          const seen = await frameWith(card(free, id), card(pro, id))
          await edit(seen, card(free, id))
          await drawOn(seen, id, pro, path)
          await refuses(seen)
        }
      }
      /* alone when it was drawn, then it had a twin, which is what is left */
      const joined = await frameWith(card('Pro', id))
      await edit(joined, card('Pro', id), card('New', id))
      await edit(joined, card('New', id))
      await drawOn(joined, id, 'Pro')
      await refuses(joined)
      /* the twin was gone before the pen was there */
      const twins = await frameWith(card('Free', id), card('Pro', id))
      const after = await edit(twins, card('Pro', id))
      await edit(twins, card('Team', id))
      await drawOn(after, id, 'Pro')
      expect(await read(twins)).toContain(card('Team', id))
      const left = await frameWith(card('Pro', id), '<i>x</i>')
      await edit(left, '<i>x</i>')
      await drawOn(left, id, 'Pro')
      expect(await read(left)).toContain('It is not in the frame any more')
    })

    it.each(['card', 'button'])('has the second drawing on one of %s follow the first', async (id) => {
      const seen = await frameWith(card('Free', id), card('Pro', id))
      const first = await drawOn(seen, id, 'Pro', second)
      const own = first.targets[0]!.elementId
      expect(own).not.toBe(id)
      /* both were made before the tab heard of the new id */
      expect((await drawOn(seen, id, 'Pro', second)).targets[0]!.elementId).toBe(own)
      expect((await read(seen)).split(card('Pro', own))).toHaveLength(3)
      /* a tab from before says no path */
      const old = await frameWith(card('Free', id), card('Pro', id))
      await drawOn(old, id, 'Pro', second)
      await drawOn(old, id, 'Pro')
      expect(await read(old)).not.toContain(card('Free', id))
    })

    it('knows it of a drawing that was deleted meanwhile and comes back', async () => {
      const seen = await frameWith(card('Free'), card('Pro'))
      const { id } = await drawOn(seen, 'card', 'Pro')
      expect((await client.delete(`/api/comments/${id}/mark`)).status).toBe(200)
      await edit(seen, card('Free'))
      expect((await client.post(`/api/comments/${id}/restore`, {})).status).toBe(200)
      await refuses(seen)
    })
  })

  it('files the design a replace overwrote, attributed to who wrote it', async () => {
    const frame = await newFrame('replace', DOC_A)
    expect((await client.patch(`/api/frames/${frame.id}`, { html: DOC_B })).status).toBe(200)

    const versions = await versionsOf(client, frame.id, 1)
    expect(versions).toHaveLength(1)
    expect(versions[0]).toMatchObject({ savedBy: 'Vera', savedByKind: 'user', width: 640, height: 480 })
    expect(versions[0]!.htmlBytes).toBe(DOC_A.length)
    /* the listing is light; the HTML comes with the single version */
    expect(versions[0]).not.toHaveProperty('html')
    const full = await (await client.get(`/api/frames/${frame.id}/versions/${versions[0]!.id}`)).json()
    expect(full.html).toBe(DOC_A)
  })

  it('folds a burst of tweaks into one version and opens a new one on the next redesign', async () => {
    const frame = await newFrame('tweaks', DOC_A)
    await client.patch(`/api/frames/${frame.id}`, { html: DOC_B })
    const tweaked = DOC_B.replace('Beta', 'Beta!').replace('different', 'rather different')
    await client.patch(`/api/frames/${frame.id}`, { html: DOC_B.replace('Beta', 'Beta!') })
    await client.patch(`/api/frames/${frame.id}`, { html: tweaked })
    /* the tweaks continued the burst that replaced A: still only A on file */
    await new Promise((r) => setTimeout(r, 300))
    expect(await versionsOf(client, frame.id, 1)).toHaveLength(1)

    await client.patch(`/api/frames/${frame.id}`, { html: DOC_C })
    const versions = await versionsOf(client, frame.id, 2)
    expect(versions.map((v) => v.htmlBytes)).toEqual([tweaked.length, DOC_A.length])
    const latest = await (await client.get(`/api/frames/${frame.id}/versions/${versions[0]!.id}`)).json()
    expect(latest.html).toBe(tweaked)
  })

  it('files what a stream replaced once, not once per chunk', async () => {
    const frame = await newFrame('stream', DOC_A)
    await client.post(`/api/frames/${frame.id}/append`, { html_chunk: DOC_C.slice(0, 40), start: true })
    await client.post(`/api/frames/${frame.id}/append`, { html_chunk: DOC_C.slice(40, 80) })
    await client.post(`/api/frames/${frame.id}/append`, { html_chunk: DOC_C.slice(80), done: true })
    await new Promise((r) => setTimeout(r, 300))
    const versions = await versionsOf(client, frame.id, 1)
    expect(versions).toHaveLength(1)
    expect(versions[0]!.htmlBytes).toBe(DOC_A.length)
  })

  it('restores HTML and size, and files the design it replaced so the restore can be undone', async () => {
    const frame = await newFrame('restore', DOC_A, { width: 390, height: 844 })
    await client.patch(`/api/frames/${frame.id}`, { html: DOC_B, width: 1280, height: 800 })
    const [original] = await versionsOf(client, frame.id, 1)
    expect(original).toMatchObject({ width: 390, height: 844 })

    const restored = await client.post(`/api/frames/${frame.id}/versions/${original!.id}/restore`)
    expect(restored.status).toBe(200)
    expect(await restored.json()).toMatchObject({
      frame: { html: DOC_A, width: 390, height: 844, updatedBy: 'Vera' },
      /* the complete state swapped out, for the client's undo */
      replaced: { html: DOC_B, width: 1280, height: 800 },
    })
    const canvas = await (await client.get(`/api/canvases/${canvasId}`)).json()
    expect(canvas.frames.find((f: { id: string }) => f.id === frame.id)).toMatchObject({ html: DOC_A, width: 390 })

    const versions = await versionsOf(client, frame.id, 2)
    expect(versions[0]).toMatchObject({ width: 1280, height: 800, htmlBytes: DOC_B.length })
    expect(versions[1]!.id).toBe(original!.id)
  })

  it('keeps the sliders of a frame through every write, and gives an older version back to the letter', async () => {
    const slider =
      '<style data-doop-slider="Sign" data-kind="word" data-left="&quot;a&quot;" data-by="Diazo">:root{--sign:"b \\\\ } <\\/style> é"}</style>'
    const html = `<!doctype html>\r\n<html><head>\t${slider}</head><body><p class="a">One</p></body></html>`
    const frame = await newFrame('sliders', html)
    expect(frame.html).toBe(html)
    const now = async (id: string) => (await (await client.get(`/api/frames/${id}`)).json()).html as string

    /* new tokens, one of them with the name of the slider */
    await client.post(`/api/canvases/${canvasId}/tokens`, {
      tokens: [{ name: '--sign', type: 'fontFamily', value: 'Georgia' }],
    })
    expect(await now(frame.id)).toBe(html)

    /* an id for a link to an element, a lock and an instance's worth of markup never reach the slider */
    const pinned = await client.post(`/api/frames/${frame.id}/element-id`, { selector: 'p' })
    expect(pinned.status).toBe(200)
    expect(await now(frame.id)).toContain(slider)

    await client.patch(`/api/frames/${frame.id}`, { html: DOC_B })
    const [first] = await versionsOf(client, frame.id, 1)
    await client.post(`/api/frames/${frame.id}/versions/${first!.id}/restore`)
    expect(await now(frame.id)).toContain(slider)

    /* streamed in pieces that cut the slider in two */
    const streamed = await newFrame('sliders streamed', DOC_A)
    await client.post(`/api/frames/${streamed.id}/append`, { html_chunk: html.slice(0, 60), start: true })
    await client.post(`/api/frames/${streamed.id}/append`, { html_chunk: html.slice(60), done: true })
    expect(await now(streamed.id)).toBe(html)

    /* a copy of the whole canvas */
    const copy = await (await client.post(`/api/canvases/${canvasId}/duplicate`)).json()
    const copied = await (await client.get(`/api/canvases/${copy.id}`)).json()
    expect(copied.frames.find((f: { name: string }) => f.name === 'sliders streamed').html).toBe(html)
  })

  it('keeps the same document at another size as a state of its own', async () => {
    const frame = await newFrame('resized', DOC_A)
    /* a collaborator's tweak opens a burst (A is filed at 640×480), is typed
       back to A within it, and the frame is resized before the next redesign:
       what that redesign replaces is A at 800 wide, not the A already on file */
    const mate = await new Client(server).signUp('mate@test.dev', 'Mia')
    expect((await client.post(`/api/canvases/${canvasId}/members`, { email: 'mate@test.dev' })).status).toBe(200)
    await mate.patch(`/api/frames/${frame.id}`, { html: DOC_A.replace('Alpha', 'Alpha!') })
    await mate.patch(`/api/frames/${frame.id}`, { html: DOC_A })
    await mate.patch(`/api/frames/${frame.id}`, { width: 800 })
    await mate.patch(`/api/frames/${frame.id}`, { html: DOC_C })
    const versions = await versionsOf(mate, frame.id, 2)
    expect(versions.map((v) => [v.htmlBytes, v.width])).toEqual([
      [DOC_A.length, 800],
      [DOC_A.length, 640],
    ])
  })

  it('keeps the history as private as the canvas', async () => {
    const frame = await newFrame('private', DOC_A)
    await client.patch(`/api/frames/${frame.id}`, { html: DOC_B })
    const [version] = await versionsOf(client, frame.id, 1)
    const other = await newFrame('other', DOC_C)

    const stranger = await new Client(server).signUp('stranger@test.dev', 'Sam')
    expect((await stranger.get(`/api/frames/${frame.id}/versions`)).status).toBe(403)
    expect((await stranger.post(`/api/frames/${frame.id}/versions/${version!.id}/restore`)).status).toBe(403)
    /* a version id only resolves on its own frame */
    expect((await client.get(`/api/frames/${other.id}/versions/${version!.id}`)).status).toBe(404)
    expect((await client.post(`/api/frames/${other.id}/versions/${version!.id}/restore`)).status).toBe(404)
  })

  it('survives a restart', async () => {
    const frame = await newFrame('durable', DOC_A)
    await client.patch(`/api/frames/${frame.id}`, { html: DOC_B })
    const [version] = await versionsOf(client, frame.id, 1)

    const dataDir = server.dataDir
    server.stop({ keepData: true })
    await server.stopped
    server = await startServer({}, dataDir)
    const back = new Client(server)
    expect(
      (await back.post('/api/auth/sign-in/email', { email: 'versions@test.dev', password: 'password12345' })).status,
    ).toBe(200)

    const versions = (await (await back.get(`/api/frames/${frame.id}/versions`)).json()) as VersionRow[]
    expect(versions.map((v) => v.id)).toEqual([version!.id])
    /* the first write after boot still files the state it replaces */
    await back.patch(`/api/frames/${frame.id}`, { html: DOC_C })
    expect((await versionsOf(back, frame.id, 2)).map((v) => v.htmlBytes)).toEqual([DOC_B.length, DOC_A.length])
  }, 80_000)
})
