import { setImmediate as nextTurn } from 'node:timers/promises'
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
import { createComponentFromElement, deleteComponent } from '../server/componentActions.ts'
import { store } from '../server/store.ts'
import { COMPONENT_ATTR, INSTANCE_ATTR } from '../shared/components.ts'
import type { Actor, ServerMessage } from '../shared/types.ts'

/**
 * What stays true while a component is deleted, or the same elements are
 * converted, a frame at a time (DIA-124). The time it leaves to others is in
 * componentSpreadHttp.test.ts.
 */

const FRAMES = 40
const ana: Actor = { name: 'Ana', kind: 'user', color: '#000' }
const ben: Actor = { name: 'Ben', kind: 'user', color: '#111' }
const bot: Actor = { name: 'Bot', kind: 'agent', color: '#222' }

const LINK = '<a class="link"><i>+</i><b>More</b></a>'
const doc = (body: string) =>
  `<!doctype html><html><head><style>.link{color:red}.tag{color:blue}</style></head><body>${body}</body></html>`
const html = (frameId: string) => store.getFrame(frameId)!.html
const linked = (frameId: string, id: string) => html(frameId).split(` ${INSTANCE_ATTR}="${id}"`).length - 1
const having = (ids: string[], text: string) => ids.filter((id) => html(id).includes(text))

let canvasId: string
let heard: ServerMessage[]
let mainId: string
let ids: string[]

const lines = (pattern: RegExp) =>
  heard.flatMap((m) => (m.type === 'activity' && pattern.test(m.item.message) ? [m.item.message] : []))
const writesOf = (frameId: string) => heard.filter((m) => m.type === 'frame:updated' && m.frame.id === frameId).length

const addFrame = (name: string, body: string, more: { demo?: boolean; locked?: boolean } = {}) =>
  actions.createFrame(canvasId, { name, html: doc(body), ...more }, ana)!.id

const convert = (by: Actor = ana) =>
  createComponentFromElement(canvasId, { name: 'Link', frameId: mainId, element: 'linkmn', replaceMatching: true }, by)

/** Lets the work go on until this many frames are through. */
async function until(count: number, done: (frameId: string) => boolean) {
  while (ids.filter((id) => store.getFrame(id) && done(id)).length < count) await nextTurn()
}

beforeEach(() => {
  for (const canvas of store.allCanvases()) store.canvases.delete(canvas.id)
  canvasId = store.createCanvas('Wide', 'owner-1').id
  heard = []
  actions.wire(
    (_canvasId, message) => void heard.push(message),
    () => {},
  )
  mainId = addFrame('Main', LINK.replace('<a', '<a data-doop-id="linkmn"'))
  ids = Array.from({ length: FRAMES }, (_, i) => addFrame(`S${i}`, `${LINK}<p>Old words</p>${LINK}`))
  versions.length = 0
  heard = []
})

describe('a component used in many frames is deleted', () => {
  let id: string

  beforeEach(async () => {
    id = (await convert()).component.id
    expect(ids.map((frameId) => linked(frameId, id))).toEqual(Array(FRAMES).fill(2))
    versions.length = 0
    heard = []
  })

  const cut = (frameId: string) => linked(frameId, id) === 0
  const left = () => store.getCanvas(canvasId)!.frames.filter((frame) => frame.html.includes(`"${id}"`))

  it('keeps it until the last frame is cut, with what people do meanwhile', async () => {
    const removing = deleteComponent(canvasId, id, ana)
    await until(5, cut)
    const [typed, locked, moved, deleted, still] = ids.slice(-5) as [string, string, string, string, string]
    /* a frame whose turn has not come is whole, and so is its component */
    expect(linked(still, id)).toBe(2)
    expect(html(still)).toContain(`data-doop-component-css="${id}"`)
    expect(store.getComponents(canvasId).map((def) => def.id)).toEqual([id])
    expect(heard.filter((m) => m.type === 'component' && m.component === null)).toEqual([])

    actions.updateFrame(typed, { html: html(typed).replace('Old words', 'New words') }, ben)
    actions.updateFrame(locked, { locked: true }, ben)
    const { pages } = store.getCanvas(canvasId)!
    actions.setCanvasPages(canvasId, [...pages!, { id: 'second', name: 'Second' }], ben)
    actions.updateFrame(moved, { pageId: 'second', x: 5 }, ben)
    actions.deleteFrame(deleted, ben)
    /* one more use of it, in a frame already cut and in a new one */
    actions.updateFrame(
      ids[0]!,
      { html: html(ids[0]!).replace('<p>', '<doop-use component="Link"></doop-use><p>') },
      ben,
    )
    const late = addFrame('Late', '<doop-use component="Link"></doop-use>')

    expect(await removing).toEqual({ deleted: 'Link', instances_detached: (FRAMES - 1) * 2 + 2 })
    expect(left()).toEqual([])
    expect(store.getComponents(canvasId)).toEqual([])
    expect(html(typed)).toContain('New words')
    expect(store.getFrame(locked)!.locked).toBe(true)
    expect(store.getFrame(moved)).toMatchObject({ pageId: 'second', x: 5 })
    expect(store.getFrame(deleted)).toBeUndefined()
    /* the look stays, on plain markup */
    for (const frameId of [...ids.filter((frameId) => frameId !== deleted), late]) {
      expect(html(frameId)).toContain(`data-doop-detached-from="${id}.1"`)
      expect(html(frameId)).toContain(`data-doop-detached-css="${id}.1"`)
    }
    expect(html(mainId)).not.toContain(COMPONENT_ATTR)
    expect(heard.filter((m) => m.type === 'component' && m.component === null)).toHaveLength(1)
    expect(lines(/^deleted component/)).toEqual([
      `deleted component “Link”; ${FRAMES * 2} instances kept as plain markup`,
    ])
  })

  it('writes each frame once, files what it was, and takes back its sign-off', async () => {
    const approved = ids.at(-1)!
    actions.setFrameApproval(approved, true, { id: 'u', name: 'Reviewer' })
    const before = new Map([mainId, ...ids].map((frameId) => [frameId, html(frameId)]))
    versions.length = 0
    heard = []
    await deleteComponent(canvasId, id, ben)
    expect([mainId, ...ids].map(writesOf)).toEqual(Array(FRAMES + 1).fill(1))
    expect(lines(/^updated the design of/)).toHaveLength(FRAMES + 1)
    expect(store.getFrame(approved)!.approval!.status).toBe('needs_review')
    expect(new Map(versions.map((version) => [version.frameId, version.html]))).toEqual(before)
    expect(versions).toHaveLength(FRAMES + 1)
  })

  it('cuts again a frame put back meanwhile, and counts it once', async () => {
    const [first] = ids as [string]
    const before = html(first)
    const removing = deleteComponent(canvasId, id, ana)
    await until(5, cut)
    actions.updateFrame(first, { html: before }, ben)
    expect(linked(first, id)).toBe(2)
    expect((await removing).instances_detached).toBe(FRAMES * 2)
    expect(left()).toEqual([])
    expect(html(first)).toContain(`data-doop-detached-css="${id}.1"`)
  })

  it('cuts a frame that an agent draws, which goes on after it', async () => {
    const drawn = ids.at(-1)!
    const removing = deleteComponent(canvasId, id, ana)
    await until(5, cut)
    actions.appendFrameHtml(drawn, doc('<doop-use component="Link"></doop-use>').replace('</body></html>', ''), bot, {
      start: true,
    })
    expect(linked(drawn, id)).toBe(1)
    await removing
    expect(left()).toEqual([])
    actions.appendFrameHtml(drawn, '<p>The end</p></body></html>', bot, { done: true })
    expect(html(drawn)).toContain(`data-doop-detached-from="${id}.1"`)
    expect(html(drawn)).toContain(`data-doop-detached-css="${id}.1"`)
    expect(html(drawn)).toContain('The end')
  })

  it('refuses the same delete asked again meanwhile, once it is true', async () => {
    const removing = deleteComponent(canvasId, id, ana)
    await nextTurn()
    const again = deleteComponent(canvasId, 'Link', ben)
    const [first, second] = await Promise.allSettled([removing, again])
    expect(first.status).toBe('fulfilled')
    expect(String((second as PromiseRejectedResult).reason)).toContain('no component “Link” on this canvas')
    expect(lines(/^deleted component/)).toHaveLength(1)
  })

  it('takes a change of the component made meanwhile to the frames that wait', async () => {
    const removing = deleteComponent(canvasId, id, ana)
    await until(5, cut)
    actions.updateFrame(mainId, { html: html(mainId).replace('class="link"', 'class="link wide"') }, ben)
    await removing
    const wide = having(ids, 'class="link wide"')
    expect(wide.length).toBeGreaterThan(20)
    expect(wide.length).toBeLessThan(FRAMES)
    for (const frameId of ids) {
      const rev = wide.includes(frameId) ? 2 : 1
      expect(html(frameId)).toContain(`data-doop-detached-from="${id}.${rev}"`)
      expect(html(frameId)).toContain(`data-doop-detached-css="${id}.${rev}"`)
    }
    expect(left()).toEqual([])
  })

  it('stops when another component is built from it meanwhile, and says what is cut already', async () => {
    const nest = async (name: string) => {
      const frameId = addFrame(name, '<div data-doop-id="nestmn"><doop-use component="Link"></doop-use></div>')
      await createComponentFromElement(canvasId, { name, frameId, element: 'nestmn' }, ben)
      return frameId
    }
    const removing = deleteComponent(canvasId, id, ana).catch((error: Error) => error.message)
    await until(5, cut)
    const card = await nest('Card')
    const done = ids.filter(cut).length
    expect(await removing).toBe(
      `“Link” is used inside “Card” — remove it there first; ${done * 2} instances are plain markup already`,
    )
    /* the component is there for every instance that is left */
    expect(store.getComponents(canvasId).map((def) => def.name)).toEqual(['Link', 'Card'])
    expect(done).toBeLessThan(FRAMES)
    expect(ids.filter(cut)).toHaveLength(done)
    expect(lines(/^deleted component/)).toEqual([])
    /* asked now, nothing is cut and nothing more is said */
    await expect(deleteComponent(canvasId, id, ana)).rejects.toThrow(/remove it there first$/)
    /* out of Card, the same delete takes the rest */
    actions.updateFrame(card, { html: doc('<p>No card</p>') }, ben)
    await deleteComponent(canvasId, 'Card', ben)
    expect((await deleteComponent(canvasId, id, ana)).instances_detached).toBe((FRAMES - done) * 2)
    expect(left()).toEqual([])
  })

  it('says it in the singular for one instance', async () => {
    const one = addFrame('One', '<em class="tag" data-doop-id="tagmai"><i>1</i></em>')
    const tag = await createComponentFromElement(canvasId, { name: 'Tag', frameId: one, element: 'tagmai' }, ana)
    const [first, second] = ['A', 'B'].map((name) => addFrame(name, '<doop-use component="Tag"></doop-use>'))
    const removing = deleteComponent(canvasId, tag.component.id, ana).catch((error: Error) => error.message)
    while (linked(first!, tag.component.id)) await nextTurn()
    expect(linked(second!, tag.component.id)).toBe(1)
    const card = addFrame('Card', '<div data-doop-id="nestmn"><doop-use component="Tag"></doop-use></div>')
    await createComponentFromElement(canvasId, { name: 'Card', frameId: card, element: 'nestmn' }, ben)
    expect(await removing).toContain('; 1 instance is plain markup already')
  })

  it('keeps it when a frame cannot be written, and can be asked again', async () => {
    const write = store.updateFrame.bind(store)
    const spy = vi.spyOn(store, 'updateFrame').mockImplementation((frameId, ...rest) => {
      if (frameId === ids.at(-3)) throw new Error('no room left')
      return write(frameId, ...rest)
    })
    await expect(deleteComponent(canvasId, id, ana)).rejects.toThrow('no room left')
    spy.mockRestore()
    expect(store.getComponents(canvasId)).toHaveLength(1)
    await deleteComponent(canvasId, id, ana)
    expect(left()).toEqual([])
  })

  it('leaves nothing of it in a page copied meanwhile', async () => {
    const removing = deleteComponent(canvasId, id, ana)
    await until(5, cut)
    const copy = await actions.duplicatePage(canvasId, store.getCanvas(canvasId)!.pages![0]!.id, ben)
    await removing
    expect(copy!.frames).toHaveLength(FRAMES + 1)
    expect(left()).toEqual([])
    for (const frame of copy!.frames.filter((f) => f.name !== 'Main'))
      expect(frame.html).toContain(`data-doop-detached-css="${id}.1"`)
  })

  it('ends when its marker is only words in a frame', async () => {
    const words = addFrame('Words', `<script>const marker = '<a ${INSTANCE_ATTR}="${id}">'</script>`)
    expect((await deleteComponent(canvasId, id, ana)).instances_detached).toBe(FRAMES * 2)
    expect(left().map((frame) => frame.id)).toEqual([words])
  })

  it('ends when its canvas is deleted', async () => {
    const removing = deleteComponent(canvasId, id, ana)
    const refused = expect(removing).rejects.toThrow('canvas not found')
    await until(5, cut)
    store.deleteCanvas(canvasId)
    await refused
  })

  it('finishes at once when the server stops, with the one asked after it', async () => {
    const tagId = (
      await createComponentFromElement(
        canvasId,
        {
          name: 'Tag',
          frameId: addFrame('Tags', '<em class="tag" data-doop-id="tagmai"><i>1</i></em>'),
          element: 'tagmai',
        },
        ana,
      )
    ).component.id
    const tagged = addFrame('Tagged', '<doop-use component="Tag"></doop-use>')
    const both = Promise.all([deleteComponent(canvasId, id, ana), deleteComponent(canvasId, tagId, ben)])
    await until(5, cut)
    expect(left().length).toBeGreaterThan(10)
    actions.finishSpreads()
    expect(left()).toEqual([])
    expect(linked(tagged, tagId)).toBe(0)
    expect(store.getComponents(canvasId)).toEqual([])
    expect(lines(/^deleted component/)).toHaveLength(2)
    await both
  })
})

describe('the same elements of many frames are converted', () => {
  const anyLink = (frameId: string) => html(frameId).includes(` ${INSTANCE_ATTR}=`)

  it('tells what was converted, and leaves what may not be', async () => {
    const [demo, shut] = [addFrame('Demo', LINK, { demo: true }), addFrame('Locked', LINK, { locked: true })]
    heard = []
    versions.length = 0
    const { component, converted, edited } = await convert()
    expect(converted).toEqual(ids.map((frameId) => ({ frameId, instances: 2 })))
    expect(edited).toEqual([])
    expect([demo, shut].filter(anyLink)).toEqual([])
    expect(ids.map(writesOf)).toEqual(Array(FRAMES).fill(1))
    expect(versions.filter((version) => ids.includes(version.frameId))).toHaveLength(FRAMES)
    expect(component.mainFrameId).toBe(mainId)
    expect(lines(/a component$/)).toEqual(['made “Link” a component'])
    /* the last thing said, once it is all true */
    const said = heard.flatMap((m) => (m.type === 'activity' ? [m.item.message] : []))
    expect(said.at(-1)).toBe('made “Link” a component')
  })

  it('takes each frame as it is at its turn, and names those that others wrote in', async () => {
    const making = convert()
    await until(5, anyLink)
    const [typed, redrawn, locked, deleted] = ids.slice(-4) as [string, string, string, string]
    const [turned] = ids as [string]
    expect(anyLink(typed)).toBe(false)
    actions.updateFrame(turned, { html: html(turned).replace('Old words', 'After') }, ben)
    actions.updateFrame(typed, { html: html(typed).replace('Old words', 'Before') }, ben)
    actions.updateFrame(redrawn, { html: doc('<p>Another design</p>') }, bot)
    actions.updateFrame(locked, { locked: true }, ben)
    actions.deleteFrame(deleted, ben)
    const { component, converted, edited } = await making
    expect(converted).toEqual(
      ids.filter((id) => ![redrawn, locked, deleted].includes(id)).map((frameId) => ({ frameId, instances: 2 })),
    )
    expect([...edited].sort()).toEqual([turned, typed].sort())
    expect(html(turned)).toContain('After')
    expect(html(typed)).toContain('Before')
    expect(linked(typed, component.id)).toBe(2)
    expect([redrawn, locked].filter(anyLink)).toEqual([])
  })

  it('gives the last design when the new component changes meanwhile', async () => {
    const making = convert()
    await until(5, anyLink)
    actions.updateFrame(mainId, { html: html(mainId).replace('class="link"', 'class="link wide"') }, ben)
    const { component, converted } = await making
    await actions.spreadEnds(canvasId)
    expect(converted).toHaveLength(FRAMES)
    expect(having(ids, 'class="link wide"')).toEqual(ids)
    expect(ids.map((frameId) => linked(frameId, component.id))).toEqual(Array(FRAMES).fill(2))
  })

  it('is over before a delete asked meanwhile begins', async () => {
    const making = convert()
    await until(5, anyLink)
    const removing = deleteComponent(canvasId, 'Link', ben)
    expect((await making).converted).toHaveLength(FRAMES)
    expect((await removing).instances_detached).toBe(FRAMES * 2)
    expect(ids.filter(anyLink)).toEqual([])
  })

  it('takes turns with the work of another canvas', async () => {
    const making = convert()
    const [home, far] = [canvasId, store.createCanvas('Other', 'owner-1').id]
    canvasId = far
    const main = addFrame('Main', LINK.replace('<a', '<a data-doop-id="linkmn"'))
    const few = [addFrame('A', LINK), addFrame('B', LINK)]
    await createComponentFromElement(
      far,
      { name: 'Link', frameId: main, element: 'linkmn', replaceMatching: true },
      ben,
    )
    expect(few.filter(anyLink)).toEqual(few)
    expect(ids.filter(anyLink).length).toBeLessThan(FRAMES / 2)
    canvasId = home
    await making
  })

  it('finishes at once when the server stops', async () => {
    const making = convert()
    await until(5, anyLink)
    actions.finishSpreads()
    expect(ids.filter(anyLink)).toEqual(ids)
    expect(lines(/a component$/)).toHaveLength(1)
    await making
  })
})
