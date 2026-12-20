import { beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { fixtureUrl, pagePerTest } from './browser'

/* AsciiJellyfish in a real Chromium: it draws, it moves, it stops when the tab
   is hidden, and it holds one still frame under reduced motion. Skipped where
   no Chromium is installed. */

type Props = { variant?: 'hero' | 'mini'; count?: number; still?: boolean }

describe.skipIf(!findBrowserPath())('AsciiJellyfish in Chromium', { timeout: 30_000 }, () => {
  const pages = pagePerTest()
  let page: Page

  beforeEach(async () => {
    page = await pages.open()
  })

  async function mount(props: Props = {}) {
    await page.goto(fixtureUrl('jellyfish.html'))
    await page.waitForFunction(() => 'mountJelly' in window)
    await page.evaluate((p) => (window as unknown as { mountJelly(p: unknown): void }).mountJelly(p), props)
    await page.waitForFunction(() => document.querySelector('#hero canvas')?.hasAttribute('data-jelly-state'))
  }

  const state = () => page.$eval('#hero canvas', (c) => c.getAttribute('data-jelly-state'))
  const pixels = () => page.$eval('#hero canvas', (c) => (c as HTMLCanvasElement).toDataURL())
  const wait = (ms: number) => page.evaluate((ms) => new Promise((resolve) => setTimeout(resolve, ms)), ms)

  /** the share of the canvas's pixels that are not transparent */
  const inked = () =>
    page.$eval('#hero canvas', (c) => {
      const canvas = c as HTMLCanvasElement
      const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
      let painted = 0
      for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) painted++
      return painted / (data.length / 4)
    })

  it('draws a field of glyphs and keeps it moving', async () => {
    await mount({ count: 4 })
    expect(await state()).toBe('running')
    expect(await inked()).toBeGreaterThan(0.01)
    const before = await pixels()
    await wait(250)
    expect(await pixels()).not.toBe(before)
  })

  it('stops while the tab is hidden and picks up when it comes back', async () => {
    await mount({ count: 4 })
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(await state()).toBe('paused')
    const held = await pixels()
    await wait(250)
    expect(await pixels()).toBe(held)

    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(await state()).toBe('running')
    await wait(250)
    expect(await pixels()).not.toBe(held)
  })

  it('holds one still frame under reduced motion', async () => {
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
    await mount({ count: 4 })
    expect(await state()).toBe('still')
    expect(await inked()).toBeGreaterThan(0.01)
    const still = await pixels()
    await wait(300)
    expect(await pixels()).toBe(still)
  })

  it('switches to the light palette with the theme', async () => {
    await mount({ count: 4 })
    expect(await page.$eval('#hero canvas', (c) => c.getAttribute('data-jelly-palette'))).toBe('dark')
    await page.evaluate(() => document.documentElement.classList.remove('dark'))
    await page.waitForFunction(
      () => document.querySelector('#hero canvas')?.getAttribute('data-jelly-palette') === 'light',
    )
  })

  it('draws the working glyph as a labelled image', async () => {
    await mount()
    const glyph = await page.$eval('[data-slot="jelly-glyph"]', (el) => ({
      role: el.getAttribute('role'),
      label: el.getAttribute('aria-label'),
      width: el.getBoundingClientRect().width,
      state: el.querySelector('canvas')?.getAttribute('data-jelly-state'),
    }))
    expect(glyph).toEqual({ role: 'img', label: 'Diazo is working', width: 32, state: 'running' })
  })
})
