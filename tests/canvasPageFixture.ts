import type { Page } from 'puppeteer-core'
import type { Frame } from '../shared/types'
import type { useStore } from '../src/lib/store'
import type { InsertedItem } from '../src/lib/findInsert'
import type { ViewCommand } from '../src/lib/viewMenu'
import { fixtureUrl } from './browser'

type AppState = ReturnType<typeof useStore.getState>

declare global {
  interface Window {
    canvasPageHarness: {
      seed: (frames: Frame[]) => void
      frames: () => Frame[]
      /** sets app state the room, a person or the camera would have set */
      set: (state: Partial<AppState>) => void
      get: () => AppState
      /** the box beside a block that the search just added to a frame */
      inserted: (item: InsertedItem) => void
      /** an item of the desktop app's View menu */
      viewCommand: (command: ViewCommand) => void
      /** resolves once the stage has done what the last camera move asked:
       *  level of detail applied, pictures asked for and landed */
      settled: () => Promise<void>
    }
  }
}

/** A frame on canvas `c`, the one the fixture opens. */
export function canvasFrame(frame: Pick<Frame, 'id' | 'name' | 'x' | 'y' | 'width' | 'height'>): Frame {
  return { canvasId: 'c', html: '<body></body>', createdAt: 0, updatedAt: 0, updatedBy: 'Tester', ...frame }
}

/**
 * Open the real canvas page on `frames` with no backend behind it, for tests
 * whose subject is what the browser does with the page: the room's socket
 * never opens, the session is a signed-in person, and every other API call is
 * answered with an empty object. `search` is the page URL's query, as a deep
 * link carries it.
 */
export async function openCanvasPage(page: Page, frames: Frame[], search = ''): Promise<void> {
  await prepareCanvasPage(page)
  await showCanvasPage(page, frames, search)
}

/** An answer to a request outside `/api/`, or undefined to let it through.
 *  May be a promise: a test that holds a response back while it asserts what
 *  the page does without it resolves the promise to answer (or pass on) the
 *  request. */
export type FixtureResponse =
  { status: number; contentType?: string; body: Buffer | string; headers?: Record<string, string> } | undefined
export type FixtureResponder = (path: string) => FixtureResponse | Promise<FixtureResponse>

/** The stubs alone, for a test that has something to do before the page
 *  loads. `respond` answers other paths the test serves itself (frame images), and
 *  `api` the paths under `/api/` that a test needs its own answer from: undefined
 *  leaves the usual one. */
export async function prepareCanvasPage(
  page: Page,
  respond?: FixtureResponder,
  api?: (path: string) => unknown,
): Promise<void> {
  await page.evaluateOnNewDocument(() => {
    Object.defineProperty(window, 'WebSocket', {
      value: class {
        readyState = 0
        static OPEN = 1
        close() {}
      },
    })
  })
  await page.setRequestInterception(true)
  page.on('request', (request) => {
    const url = new URL(request.url())
    const path = url.pathname
    if (!path.startsWith('/api/')) {
      void Promise.resolve(respond?.(path + url.search)).then((answer) =>
        answer ? request.respond(answer) : request.continue(),
      )
      return
    }
    const body =
      api?.(path) ??
      (path === '/api/auth/get-session'
        ? { user: { id: 'u', name: 'Tester', email: 'tester@test.dev' }, session: { id: 's', userId: 'u' } }
        : path === '/api/canvases/c/fonts' || path === '/api/canvases/c/people'
          ? []
          : {})
    void request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  })
}

/** Load the fixture, or load it again, on a prepared page. Most scenes are drawn
 *  on the whole window, so the two columns start closed; 'stored' leaves them as
 *  this browser would have them: open, until somebody closed them. */
export async function showCanvasPage(
  page: Page,
  frames: Frame[],
  search = '',
  columns: 'closed' | 'stored' = 'closed',
): Promise<void> {
  await page.goto(fixtureUrl(`canvasPage.html${search}`))
  await page.waitForFunction(() => !!window.canvasPageHarness && !!document.querySelector('.stage'))
  if (columns === 'closed')
    await page.evaluate(() => window.canvasPageHarness.set({ columnOpen: false, rightColumnOpen: false }))
  await page.evaluate((frames) => window.canvasPageHarness.seed(frames), frames)
  /* a frame may be too small for its title line */
  await page.waitForSelector('[data-frame-surface]')
}
