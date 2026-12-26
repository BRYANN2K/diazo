import type { Page } from 'puppeteer-core'
import { beforeEach, describe, expect, it } from 'vitest'
import { findBrowserPath } from '../server/screenshot'
import { fixtureUrl, pagePerTest } from './browser'

/**
 * A page is on Paper, never on the ground of the canvas (docs/design/interface.md,
 * Colour). The built app with no backend: the colour is the one painted behind
 * the page's title, so a class of a page cannot put it back.
 */

const PAPER = { light: 'rgb(255, 255, 255)', dark: 'rgb(26, 26, 28)' }
const PAGES = ['/settings', '/libraries', '/l/x', '/automations', '/integrations', '/community', '/w/x', '/admin']
/** Home has no title: its composer lies on the page, its bar and its list on a ground of their own */
const HOME = ['[data-slot=home-hero]', '[data-slot=dash-header]', '[data-slot=dash-main] > section h2']
/** what stands in the place of a page that is not there, or not for this account */
const STATES = ['/l/x', '/w/x', '/admin', '/c/x']

const USER = { id: 'u', name: 'Tester', email: 'tester@test.dev' }

/** The app signed in. Every other request waits for ever (the page itself), or is refused (its state). */
async function openApp(page: Page, theme: 'light' | 'dark', api: 'waits' | 'refuses') {
  await page.evaluateOnNewDocument((chosen) => {
    localStorage.setItem('doop-theme', chosen)
    /* the room says that there is no such canvas */
    class NoRoom {
      static OPEN = 1
      readyState = 0
      onclose?: (event: { code: number }) => void
      constructor() {
        setTimeout(() => this.onclose?.({ code: 4404 }))
      }
      send() {}
      close() {}
    }
    Object.defineProperty(window, 'WebSocket', { value: NoRoom })
  }, theme)
  await page.setRequestInterception(true)
  page.on('request', (request) => {
    const { pathname } = new URL(request.url())
    if (!pathname.startsWith('/api/')) return void request.continue()
    const body =
      pathname === '/api/auth/get-session'
        ? { user: USER, session: { id: 's', userId: USER.id } }
        : pathname === '/api/me'
          ? USER
          : null
    if (!body && api === 'waits') return
    void request.respond({
      status: body ? 200 : 404,
      contentType: 'application/json',
      body: JSON.stringify(body ?? {}),
    })
  })
  await page.goto(new URL('/index.html', fixtureUrl('')).href)
  /* Home comes after the session's answer: by then the app listens to the
     address, and a change of page cannot be missed */
  await page.waitForSelector('[data-slot=dash-main]')
}

/** Go to `path` in the open app: the first opaque colour behind the title found by `title`. */
async function paintedBehind(page: Page, path: string, title: string): Promise<string> {
  await page.evaluate(
    (to, last) => {
      /* the title of the page before is not the one to read */
      document.querySelector(last)?.setAttribute('data-read', '')
      history.pushState(null, '', to)
      dispatchEvent(new PopStateEvent('popstate'))
    },
    path,
    title,
  )
  const shown = `${title}:not([data-read])`
  return groundBehind(page, shown)
}

/** The first opaque colour behind what `selector` finds, once it is there. */
async function groundBehind(page: Page, selector: string): Promise<string> {
  await page.waitForSelector(selector)
  return page.$eval(selector, (found) => {
    for (let el: Element | null = found; el; el = el.parentElement) {
      const colour = getComputedStyle(el).backgroundColor
      if (colour !== 'rgba(0, 0, 0, 0)') return colour
    }
    return 'nothing'
  })
}

describe.skipIf(!findBrowserPath())('the background of a page', { timeout: 60_000 }, () => {
  const pages = pagePerTest()
  let page: Page

  beforeEach(async () => {
    page = await pages.open()
  })

  it.each(['light', 'dark'] as const)('is Paper on every page, in the %s theme', async (theme) => {
    await openApp(page, theme, 'waits')
    const painted: Record<string, string> = {}
    for (const path of PAGES) painted[path] = await paintedBehind(page, path, '[data-slot=page-title]')
    expect(painted).toEqual(Object.fromEntries(PAGES.map((path) => [path, PAPER[theme]])))
  })

  it.each(['light', 'dark'] as const)('is Paper on Home, in the %s theme', async (theme) => {
    await openApp(page, theme, 'refuses')
    const painted: Record<string, string> = {}
    for (const part of HOME) painted[part] = await groundBehind(page, part)
    expect(painted).toEqual(Object.fromEntries(HOME.map((part) => [part, PAPER[theme]])))
  })

  it.each(['light', 'dark'] as const)('is Paper on every state page, in the %s theme', async (theme) => {
    await openApp(page, theme, 'refuses')
    const painted: Record<string, string> = {}
    for (const path of STATES) painted[path] = await paintedBehind(page, path, '[data-slot=page-state] h1')
    expect(painted).toEqual(Object.fromEntries(STATES.map((path) => [path, PAPER[theme]])))
  })
})
