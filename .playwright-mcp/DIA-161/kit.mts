/* Throwaway. What check.mts, shots.mts, measure.mts and phone.mts share: the demo, frames of one's own, a real pointer. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

export const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
export const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
export const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
export type Any = Record<string, any>

const PX = 'data-min="0" data-max="40" data-step="1" data-unit="px"'
const number = (name: string, value: number, more = '') =>
  `<style data-doop-slider="${name}" data-by="Claude Code" ${PX} ${more}>:root{--${name.toLowerCase()}:${value}}</style>`
export const COLOURS = ['#1f3d73', '#1f5c43', '#8a3324', '#573a77']
/** The three sliders of every frame here. */
export const three = (corners: number, space = 18, colour = COLOURS[0], more = '') =>
  `${number('Corners', corners, more)}${number('Space', space)}<style data-doop-slider="Colour" data-kind="colour" data-by="Claude Code" data-options="${COLOURS}">:root{--colour:${colour}}</style>`

export const call = (page: Page, method: string, url: string, data?: object): Promise<any> =>
  page.evaluate(
    async (m, u, d) => {
      const body = d ? { body: JSON.stringify(d) } : {}
      const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...body })
      if (!res.ok) throw new Error(`${m} ${u}: ${res.status} ${await res.text()}`)
      return res.json()
    },
    method,
    url,
    data,
  )
/** A browser of its own, signed in to the demo. */
export async function person(width = 1440, kept: Record<string, string> = {}): Promise<Page> {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(10_000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width, height: 900 })
  await page.goto(WEB)
  await page.evaluate((kept) => {
    const all = { 'doop-locale': 'en', 'doop:onboarding': '{"dismissed":true}', 'doop:right-column': 'open', ...kept }
    for (const [key, value] of Object.entries(all)) localStorage.setItem(key, value)
  }, kept)
  await call(page, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
  return page
}
/** A canvas opens on Agent. What is read here is in Settings, the tab beside it. */
export async function settings(page: Page) {
  const tab = '[data-right-column] [role="tab"][id$="-trigger-settings"]'
  await page.bringToFront()
  await page.locator(tab).click()
  await page.waitForSelector(`${tab}[aria-selected="true"]`)
}
export type New = { name: string; x: number; y?: number; width?: number; height?: number; html: string }
/** A canvas with these frames on it, open, with nothing picked. */
export async function draw(page: Page, name: string, frames: New[]): Promise<{ id: string; frames: Any[] }> {
  const canvas = await call(page, 'POST', '/api/canvases', { name })
  const made: Any[] = []
  for (const frame of frames)
    made.push(await call(page, 'POST', `/api/canvases/${canvas.id}/frames`, { y: 0, width: 300, height: 240, ...frame }))
  await page.goto(`${WEB}/c/${canvas.id}`)
  await page.waitForSelector('[data-frame-name]')
  await settings(page)
  return { id: canvas.id, frames: made }
}
export const row = (name = 'corners') => `[data-tune="shared"] [data-tune-row="--${name}"]`
export const square = (name?: string) => `${row(name)} [role="slider"]`
/** Pick these frames by their names over them, by their place on the canvas. */
export async function pick(page: Page, count: number) {
  for (let at = 0; at < count; at++) {
    if (at) await page.keyboard.down('Shift')
    await (await page.$$('[data-frame-name]'))[at]!.click()
    if (at) await page.keyboard.up('Shift')
  }
  await page.waitForSelector('[data-right-column="frames"]')
}
/** Press on a row and go this part of its width. The hand is still down. */
export async function pull(page: Page, by: number, steps = 8, name?: string) {
  const { x, y, width } = (await (await page.$(row(name)))!.boundingBox())!
  await page.mouse.move(x + 60, y + 21)
  await page.mouse.down()
  await page.mouse.move(x + 60 + by * width, y + 21, { steps })
  await wait(80)
}
export async function chord(page: Page, key: string, shift = false) {
  const mod = await page.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))
  await page.keyboard.down(mod)
  if (shift) await page.keyboard.down('Shift')
  await page.keyboard.press(key as 'z')
  if (shift) await page.keyboard.up('Shift')
  await page.keyboard.up(mod)
}
/** The value of a slider in the HTML of each frame, as the server has it. */
export async function saved(page: Page, canvasId: string, name = 'corners'): Promise<string[]> {
  const { frames } = await call(page, 'GET', `/api/canvases/${canvasId}`)
  return frames.map((frame: Any) => new RegExp(`:root\\{--${name}:([^}]*)\\}`).exec(frame.html)?.[1] ?? '-')
}
