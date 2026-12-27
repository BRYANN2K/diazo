import type { Page } from 'puppeteer-core'
import type { ElementComment, Frame, Presence } from '../shared/types'
import { fixtureUrl, nextFrames } from './browser'
import { canvasFrame, prepareCanvasPage, showCanvasPage } from './canvasPageFixture'

/* The page of the canvas, opened to look at the head at its top right. */

export const FRAMES = [
  canvasFrame({ id: 'one', name: 'One', x: 0, y: 0, width: 800, height: 500 }),
  canvasFrame({ id: 'two', name: 'Two', x: 900, y: 0, width: 400, height: 900 }),
]
export const HEAD = '[data-people-head]'
export const FACES = `${HEAD} [data-presence]`
export const NUMBER = `${HEAD} [data-everybody]`
export const LIST = '[data-people-list]'
export const ZOOM = `${HEAD} [data-zoom-controls] button`
export const COMMENTS = `${HEAD} [data-head-comments]`
export const PLAY = `${HEAD} [data-head-play]`
export const SHARE = `${HEAD} [data-share]`
export const FLOATING = { 'doop:panel-layout': 'floating' }

/** A film with a key of the camera at its start: the head of the timeline has all its buttons. */
export const COMPOSITION = {
  ...{ id: 'm', canvasId: 'c', pageId: 'c:page1', duration: 12, fps: 30, width: 1920, height: 1080 },
  ...{ revision: 1, createdAt: 1, updatedAt: 1, updatedBy: 'Ann' },
  tracks: [{ id: 'cam', kind: 'camera', name: 'Camera', keyframes: [{ id: 'k', property: 'x', t: 0, value: 0 }] }],
}

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}
export const boxOf = (page: Page, selector: string): Promise<Box> =>
  page.$eval(selector, (el) => {
    const { left, top, right, bottom } = el.getBoundingClientRect()
    return { left, top, right, bottom }
  })

export const person = (clientId: string, name: string, patch: Partial<Presence> = {}): Presence => ({
  ...{ clientId, userId: `${clientId}-account`, name, kind: 'user', color: '#123456' },
  ...patch,
})
export const RUI = person('rui', 'Rui Costa')
export const INES = person('ines', 'Inès Duarte')
export const CLAUDE = person('claude', 'Claude Code', {
  ...{ userId: undefined, kind: 'agent', owner: 'Rui', status: 'Drawing the pricing page' },
})
export const crowd = (count: number) => Array.from({ length: count }, (_, at) => person(`p${at}`, `Person ${at + 1}`))
export const room = (...people: Presence[]) => ({ presences: Object.fromEntries(people.map((p) => [p.clientId, p])) })

export const thread = (at: number, patch: Partial<ElementComment> = {}) =>
  ({
    ...{ id: `t${at}`, canvasId: 'c', pageId: 'c:page1', x: at * 40, y: -400, from: 'Rui Costa', fromUserId: 'rui' },
    ...{ text: `Note ${at}`, at: 1, snippet: '' },
    ...patch,
  }) as ElementComment
export const threads = (count: number) => Array.from({ length: count }, (_, at) => thread(at))

/** What a test does with the head of a page of its own. `api`: its own answers of the API, by path. */
export function headOf(page: Page, api?: (path: string) => unknown) {
  let prepared = false
  async function open({
    width = 1440,
    height = 900,
    storage = {},
    frames = FRAMES,
    guest = false,
  }: {
    width?: number
    height?: number
    storage?: Record<string, string>
    frames?: Frame[]
    guest?: boolean
  } = {}) {
    await page.setViewport({ width, height })
    if (!prepared) await prepareCanvasPage(page, undefined, api)
    prepared = true
    await page.goto(fixtureUrl('canvasPage.html'))
    await page.evaluate(
      (storage) => {
        localStorage.clear()
        for (const [key, value] of Object.entries(storage)) localStorage.setItem(key, value)
      },
      { 'doop:name': 'Tester', ...storage },
    )
    await showCanvasPage(page, frames, guest ? '?guest' : '', 'stored')
    await set({ connected: true, activePageId: 'c:page1' })
    await canvas({}, frames)
    await at(0.36)
  }
  async function set(state: Record<string, unknown>) {
    await page.evaluate((state) => window.canvasPageHarness.set(state as never), state)
    await nextFrames(page)
  }
  const canvas = (patch: object, frames: Frame[] = FRAMES) =>
    set({
      canvas: {
        ...{ id: 'c', name: 'Website', frames, role: 'edit', createdAt: 0, updatedAt: 0 },
        pages: [{ id: 'c:page1', name: 'Home' }],
        ...patch,
      },
    })
  const at = (zoom: number) => set({ viewport: { x: 400, y: 200, zoom } })
  /** What each face or number says. */
  const faces = () => page.$$eval(`${FACES} [data-slot=avatar]`, (all) => all.map((el) => el.textContent!))
  const following = () => page.$eval('[data-follow-tab] b', (el) => el.textContent).catch(() => null)
  const tip = async (selector: string) => {
    /* in steps, as a hand does: a tip stays while the pointer may be on its way to it */
    await page.mouse.move(700, 450, { steps: 4 })
    await page.waitForSelector('[data-slot=tooltip]', { hidden: true })
    await page.hover(selector)
    const shown = await page.waitForSelector('[data-slot=tooltip]')
    return shown!.evaluate((el) => el.firstChild!.textContent)
  }
  return { open, set, canvas, at, faces, following, tip }
}
