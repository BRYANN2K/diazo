/* Throwaway. What check.mts and shots.mts share: the demo, a frame of one's own on it, a real pointer. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

export const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
export const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
export const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
export type Point = { x: number; y: number }
export type Any = Record<string, any>

export const slider = (name: string, value: number, ends: string, more = '') =>
  `<style data-doop-slider="${name}" data-by="Claude Code" ${ends} ${more}>:root{--${name.toLowerCase().replaceAll(' ', '-')}:${value}}</style>`
export const call = (page: Page, method: string, url: string, data?: object): Promise<Any> =>
  page.evaluate(
    async (m, u, d) => {
      const body = d ? { body: JSON.stringify(d) } : {}
      const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...body })
      if (!res.ok) throw new Error(`${m} ${u}: ${res.status}`)
      return res.json()
    },
    method,
    url,
    data,
  )
/** A browser of its own, signed in to the demo. Its right column opens on Agent: a script presses the tab it needs. */
export async function person(width = 1440, kept: Record<string, string> = {}): Promise<Page> {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(8000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width, height: 900 })
  await page.goto(WEB)
  await page.evaluate((kept) => {
    const all = { 'doop-locale': 'en', 'doop:onboarding': '{"dismissed":true}', 'doop:right-column': 'open', 'doop:right-tab': 'agent', ...kept }
    for (const [key, value] of Object.entries(all)) localStorage.setItem(key, value)
  }, kept)
  await call(page, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
  return page
}
const tabNamed = (name: string) => `[data-right-column] [role="tab"]::-p-text(${name})`
export const isOpen = (page: Page, name: string) =>
  page.$eval(tabNamed(name), (el) => el.closest('[role="tab"]')!.getAttribute('aria-selected') === 'true')
/** A real press on a tab of the right column. */
export async function openTab(page: Page, name: 'Settings' | 'Agent') {
  await page.locator(tabNamed(name)).click()
  for (let tries = 0; tries < 80 && !(await isOpen(page, name)); tries++) await wait(50)
}
/** A canvas with this frame on it, open and picked, with its settings at the right. */
export async function draw(page: Page, name: string, html: string, size = { width: 800, height: 600 }): Promise<Any> {
  const canvas = await call(page, 'POST', '/api/canvases', { name })
  const frame = await call(page, 'POST', `/api/canvases/${canvas.id}/frames`, { name, ...size, html })
  await page.goto(`${WEB}/c/${canvas.id}?frame=${frame.id}`)
  await page.waitForSelector(`iframe[title="${name}"]`)
  await openTab(page, 'Settings')
  return { ...frame, canvasId: canvas.id }
}
export const middle = (page: Page, variable: string): Promise<Point> =>
  page.$eval(`[data-grip="${variable}"]`, (el) => {
    const { left, top, width, height } = el.getBoundingClientRect()
    return { x: left + width / 2, y: top + height / 2 }
  })
export const zoom = (page: Page) =>
  page.$eval('.world', (el) => Number((el as HTMLElement).style.getPropertyValue('--zoom')))
/** ⌃ and the wheel, over the middle of the canvas. */
export async function zoomTo(page: Page, wanted: number) {
  await page.mouse.move(706, 450)
  for (let tries = 0; tries < 60; tries++) {
    const by = -Math.log(wanted / (await zoom(page))) * 100
    if (Math.abs(by) < 0.01) break
    await page.keyboard.down('Control')
    await page.mouse.wheel({ deltaY: Math.max(-40, Math.min(40, by)) })
    await page.keyboard.up('Control')
    await wait(40)
  }
}
/** Press on a thing and go this far on the screen. The hand is still down. */
export async function pull(page: Page, variable: string, by: Point, steps = 8) {
  const from = await middle(page, variable)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + by.x, from.y + by.y, { steps })
  await wait(80)
  return from
}
export const value = async (page: Page, frame: string, variable: string) =>
  (await (await page.$(`iframe[title="${frame}"]`))!.contentFrame())!.evaluate(
    (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim(),
    variable,
  )
