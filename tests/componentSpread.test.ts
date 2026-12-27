import { setImmediate as nextTurn } from 'node:timers/promises'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const versions = vi.hoisted(() => [] as { frameId: string; html: string }[])
vi.mock('../server/db/persist.ts', () => ({
  saveCanvas: () => {},
  saveCanvasCopy: async () => {},
  savePageCopy: async () => {},
  saveFrame: () => {},
  saveActivity: () => {},
  saveFrameVersion: (version: { frameId: string; html: string }) => versions.push(version),
  saveTask: () => {},
  saveComponent: () => {},
  deleteComponent: () => {},
  deleteCanvas: () => {},
  deleteFrame: () => {},
  savePages: () => {},
  frameWritePending: () => false,
}))

import * as actions from '../server/actions.ts'
import { blankComponent } from '../server/components.ts'
import { deleteComponent } from '../server/componentActions.ts'
import { htmlLoaded } from '../server/frameHtml.ts'
import { buildMcpServer } from '../server/mcp.ts'
import { store } from '../server/store.ts'
import { COMPONENT_ATTR, INSTANCE_ATTR } from '../shared/components.ts'
import type { Actor, ServerMessage } from '../shared/types.ts'

/**
 * What stays true while a changed component reaches its frames by pieces
 * (DIA-76). The time it leaves to others is in componentSpreadHttp.test.ts.
 */

const FRAMES = 40
const ana: Actor = { name: 'Ana', kind: 'user', color: '#000' }
const ben: Actor = { name: 'Ben', kind: 'user', color: '#111' }

const doc = (body: string) => `<!doctype html><html><head></head><body>${body}</body></html>`
const html = (frameId: string) => store.getFrame(frameId)!.html

let canvasId: string
let heard: ServerMessage[]

function component(name: string, markup: (id: string) => string) {
  const def = blankComponent({ name, by: 'Ana' })
  store.saveComponent(canvasId, def)
  const main = actions.createFrame(canvasId, { name: `${name} main`, html: '' }, ana)!.id
  actions.updateFrame(main, { html: doc(markup(def.id)) }, ana)
  return { id: def.id, main }
}

const button = () => component('Button', (id) => `<button class="btn look-1" ${COMPONENT_ATTR}="${id}">Buy</button>`)
const use = (id: string) => `<doop-use component="${id}"></doop-use>`

function screens(body: string, count = FRAMES) {
  return Array.from(
    { length: count },
    (_, i) => actions.createFrame(canvasId, { name: `S${i}`, html: doc(body) }, ana)!.id,
  )
}

/** The main says `to` where it said `from`. */
function edit(main: string, from: string, to: string, by: Actor = ana) {
  actions.updateFrame(main, { html: html(main).replace(from, () => to) }, by)
}

const having = (ids: string[], text: string) => ids.filter((id) => html(id).includes(text))
const lines = () =>
  heard
    .flatMap((m) => (m.type === 'activity' ? [m.item] : []))
    .filter((item) => /^updated “[^”]+”.* in \d+ frame/.test(item.message))
    .map((item) => `${item.actorName} ${item.message}`)

beforeEach(() => {
  for (const canvas of store.allCanvases()) store.canvases.delete(canvas.id)
  canvasId = store.createCanvas('Wide', 'owner-1').id
  heard = []
  versions.length = 0
  actions.wire(
    (_canvasId, message) => void heard.push(message),
    () => {},
  )
})

describe('a changed component on its way through many frames', () => {
  it('leaves the frames that wait to the people who write in them, and still reaches them', async () => {
    const { id, main } = button()
    const ids = screens(`${use(id)}<p>Old words</p>`)
    edit(main, 'look-1', 'look-2')
    const waiting = ids.filter((frameId) => !html(frameId).includes('look-2'))
    expect(waiting.length).toBeGreaterThan(4)
    const [typed, marked, moved, deleted] = waiting.slice(-4) as [string, string, string, string]
    actions.updateFrame(typed, { html: html(typed).replace('Old words', 'New words') }, ben)
    /* a mark that only names an element goes round the component pass */
    actions.annotateFrame(marked, html(marked).replace('<p>', '<p data-doop-id="mark01">'), ben)
    const { pages } = store.getCanvas(canvasId)!
    actions.setCanvasPages(canvasId, [...pages!, { id: 'second', name: 'Second' }], ben)
    actions.updateFrame(moved, { pageId: 'second', x: 5 }, ben)
    actions.deleteFrame(deleted, ben)
    await actions.spreadEnds(canvasId)

    expect(html(typed)).toContain('New words')
    expect(html(marked)).toContain('<p data-doop-id="mark01">')
    expect(store.getFrame(moved)).toMatchObject({ pageId: 'second', x: 5 })
    expect(store.getFrame(deleted)).toBeUndefined()
    const left = ids.filter((frameId) => frameId !== deleted)
    expect(having(left, 'look-2')).toEqual(left)
    expect(lines()).toEqual([`Ana updated “Button” in ${FRAMES - 2} frames`])
  })

  it('takes a frame put back to an earlier version meanwhile', async () => {
    const { id, main } = button()
    const ids = screens(`${use(id)}<p>First</p>`)
    const last = ids.at(-1)!
    const first = html(last)
    actions.updateFrame(last, { html: first.replace('First', 'Second') }, ben)
    edit(main, 'look-1', 'look-2')
    expect(html(last)).not.toContain('look-2')
    const version = { id: 'v', frameId: last, canvasId, html: first, width: 640, height: 480, savedAt: 1, savedBy: '' }
    actions.applyFrameVersion({ ...version, htmlBytes: first.length }, ben)
    await actions.spreadEnds(canvasId)
    expect(html(last)).toContain('First')
    expect(having(ids, 'look-2')).toEqual(ids)
  })

  it('leaves a frame that streams, which catches up when its stream ends', async () => {
    const { id, main } = button()
    const ids = screens(use(id))
    const streamed = ids.at(-1)!
    edit(main, 'look-1', 'look-2')
    actions.appendFrameHtml(streamed, doc(use(id)).replace('</body></html>', ''), ben, { start: true })
    edit(main, 'look-2', 'look-3')
    await actions.spreadEnds(canvasId)
    expect(having(ids, 'look-3')).toEqual(ids.slice(0, -1))
    actions.appendFrameHtml(streamed, '</body></html>', ben, { done: true })
    expect(html(streamed)).toContain('look-3')
  })

  it('names each person who asked, once, and files what each frame was', async () => {
    const { id, main } = button()
    const ids = screens(use(id))
    const approved = ids.at(-1)!
    actions.setFrameApproval(approved, true, { id: 'u', name: 'Reviewer' })
    const before = html(approved)
    edit(main, 'look-1', 'look-2', ana)
    edit(main, 'look-2', 'look-3', ben)
    await actions.spreadEnds(canvasId)
    expect(having(ids, 'look-3')).toEqual(ids)
    expect(store.getFrame(approved)).toMatchObject({ updatedBy: 'Ben', approval: { status: 'needs_review' } })
    expect(lines().sort()).toEqual([
      `Ana updated “Button” in ${FRAMES} frames; 1 approved frame now needs review`,
      `Ben updated “Button” in ${FRAMES} frames; 1 approved frame now needs review`,
    ])
    expect(versions.filter((version) => version.frameId === approved).map((version) => version.html)).toEqual([before])
  })

  it('writes a frame once when it holds a component and one made of it', async () => {
    const inner = button()
    const card = component('Card', (id) => `<div class="card" ${COMPONENT_ATTR}="${id}">${use(inner.id)}</div>`)
    const ids = screens(use(card.id) + use(inner.id))
    heard = []
    edit(inner.main, 'look-1', 'look-2')
    await actions.spreadEnds(canvasId)
    const updates = heard.flatMap((m) => (m.type === 'frame:updated' ? [m.frame.id] : []))
    expect(having([card.main, ...ids], 'look-2')).toHaveLength(FRAMES + 1)
    expect(having(ids, 'look-1')).toEqual([])
    expect([...updates].sort()).toEqual([inner.main, card.main, ...ids].sort())
  })

  it('takes its turn with another change, on its canvas and on another one', async () => {
    const wide = button()
    const many = screens(use(wide.id))
    const small = component('Tag', (id) => `<b class="look-1" ${COMPONENT_ATTR}="${id}">New</b>`)
    const few = screens(use(small.id), 10)
    const home = canvasId
    canvasId = store.createCanvas('Other', 'owner-1').id
    const far = button()
    const away = screens(use(far.id), 10)
    edit(wide.main, 'look-1', 'look-2')
    edit(small.main, 'look-1', 'look-2')
    edit(far.main, 'look-1', 'look-2')
    await Promise.race([actions.spreadEnds(canvasId), actions.spreadEnds(home)])
    expect(having(away, 'look-2')).toEqual(away)
    expect(having(few, 'look-2')).toEqual(few)
    /* one frame each in turn: the wide one is where they are, not done */
    expect(having(many, 'look-2').length).toBeLessThan(20)
    await actions.spreadEnds(home)
    expect(having(many, 'look-2')).toEqual(many)
  })

  it('goes past a frame that fails, and still ends', async () => {
    const { id, main } = button()
    const ids = screens(use(id))
    const bad = ids.at(-3)!
    const write = store.updateFrame.bind(store)
    const spy = vi.spyOn(store, 'updateFrame').mockImplementation((frameId, ...rest) => {
      if (frameId === bad) throw new Error('no room left')
      return write(frameId, ...rest)
    })
    const told = vi.spyOn(console, 'error').mockImplementation(() => {})
    edit(main, 'look-1', 'look-2')
    await actions.spreadEnds(canvasId)
    spy.mockRestore()
    expect(told).toHaveBeenCalledTimes(1)
    told.mockRestore()
    expect(having(ids, 'look-2')).toEqual(ids.filter((frameId) => frameId !== bad))
    expect(lines()).toEqual([`Ana updated “Button” in ${FRAMES - 1} frames`])
    /* nothing is left spreading: a copy does not wait */
    await actions.duplicatePage(canvasId, store.getCanvas(canvasId)!.pages![0]!.id, ben)
  })

  it('lets a copy go while the component keeps changing', async () => {
    const { id, main } = button()
    screens(use(id))
    let typing = true
    const typist = (async () => {
      for (let i = 1; typing; i++) {
        edit(main, `look-${i}"`, `look-${i + 1}"`)
        for (let turn = 0; turn < 10; turn++) await nextTurn()
      }
    })()
    const copy = await store.duplicateCanvas(canvasId, 'owner-1', 'Ben')
    typing = false
    await typist
    const looks = new Set(copy!.frames.map((frame) => /btn (look-\d+)/.exec(frame.html)![1]))
    expect(looks.size).toBe(1)
    await actions.spreadEnds(canvasId)
  })

  it('ends when two components each hold the other', async () => {
    const a = component('A', (id) => `<div class="a look-1" ${COMPONENT_ATTR}="${id}">a</div>`)
    const b = component('B', (id) => `<div class="b" ${COMPONENT_ATTR}="${id}">${use(a.id)}</div>`)
    const ids = screens(use(b.id))
    edit(a.main, '>a<', `>a${use(b.id)}<`)
    edit(a.main, 'look-1', 'look-2')
    await actions.spreadEnds(canvasId)
    expect(having(ids, INSTANCE_ATTR)).toEqual(ids)
  })

  it('reaches a page and a canvas copied meanwhile', async () => {
    const { id, main } = button()
    screens(use(id))
    edit(main, 'look-1', 'look-2')
    const page = await actions.duplicatePage(canvasId, store.getCanvas(canvasId)!.pages![0]!.id, ben)
    edit(main, 'look-2', 'look-3')
    const canvas = await store.duplicateCanvas(canvasId, 'owner-1', 'Ben')
    await actions.spreadEnds(canvasId)
    expect(page!.frames).toHaveLength(FRAMES + 1)
    for (const frame of [...store.getCanvas(canvasId)!.frames, ...canvas!.frames])
      expect(frame.html).toContain('look-3')
  })

  it('keeps the new design when the component is deleted before the end', async () => {
    const { id, main } = button()
    const ids = screens(use(id))
    edit(main, 'look-1', 'look-2')
    await deleteComponent(canvasId, id, ben)
    expect(having(ids, 'look-2')).toEqual(ids)
    expect(having(ids, ` ${INSTANCE_ATTR}=`)).toEqual([])
  })

  it('keeps its canvas in memory until the end, and stops when the canvas is deleted', async () => {
    const { id, main } = button()
    const ids = screens(use(id))
    edit(main, 'look-1', 'look-2')
    store.evictIdle(0, Date.now() + 1)
    expect(htmlLoaded(store.getFrame(ids.at(-1)!)!)).toBe(true)
    store.deleteCanvas(canvasId)
    await actions.spreadEnds(canvasId)
    expect(lines()).toEqual([])
  })

  it('finishes at once when the server stops', () => {
    const { id, main } = button()
    const ids = screens(use(id))
    edit(main, 'look-1', 'look-2')
    expect(having(ids, 'look-2').length).toBeLessThan(FRAMES)
    actions.finishSpreads()
    expect(having(ids, 'look-2')).toEqual(ids)
    expect(lines()).toHaveLength(1)
  })

  it('answers the agent that changed it once every frame has it', async () => {
    const { id } = button()
    const ids = screens(use(id))
    const client = new Client({ name: 'spread-test', version: '1.0.0' })
    const [here, there] = InMemoryTransport.createLinkedPair()
    await buildMcpServer('Owner', 'owner-1').connect(there)
    await client.connect(here)
    const args = { agent_name: 'Tester', canvas_id: canvasId, component: 'Button', find: 'look-1', replace: 'look-2' }
    const answer = (await client.callTool({ name: 'update_component', arguments: args })) as {
      content: { text: string }[]
    }
    expect(having(ids, 'look-2')).toEqual(ids)
    expect(JSON.parse(answer.content[0]!.text).impact.frames).toHaveLength(FRAMES)
    await client.close()
  })
})
