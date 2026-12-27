import { beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { en } from '../src/lib/i18n/en'
import { ptBR } from '../src/lib/i18n/pt-BR'
import { findBrowserPath } from '../server/screenshot'
import { entered, nextFrames, pagePerTest } from './browser'
import { FLOATING, headOf } from './rightHeadRig'

/* The head of the timeline between the two open columns, at every width of a computer
   (DIA-180), with a key of the camera under the playhead: the most it ever holds. */

const COMPOSITION = {
  ...{ id: 'm', canvasId: 'c', pageId: 'c:page1', duration: 12, fps: 30, width: 1920, height: 1080 },
  ...{ revision: 1, createdAt: 1, updatedAt: 1, updatedBy: 'Ann' },
  tracks: [{ id: 'cam', kind: 'camera', name: 'Camera', keyframes: [{ id: 'k', property: 'x', t: 0, value: 0 }] }],
}
const TIMELINE = '[data-slot="motion-timeline"]'
const HEAD = `${TIMELINE} header`
const NAMES = {
  en: ['Play', 'Key the camera here', 'Remove this camera key', 'Animate storyboard', 'Export', 'Close the timeline'],
  'pt-BR': ['Chave de câmera aqui', 'Remover esta chave de câmera', 'Animar o storyboard', 'Exportar'],
}

describe.skipIf(!findBrowserPath())('the head of the timeline', { timeout: 60_000 }, () => {
  const pages = pagePerTest()
  let page: Page
  let asked: string[]

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(10_000)
    asked = []
  })

  async function open(storage: Record<string, string>) {
    const head = headOf(page, (path) => {
      asked.push(path)
      return path.endsWith('/composition') ? { composition: COMPOSITION } : undefined
    })
    await head.open({ width: 1920, storage })
    await page.click('[data-canvas-title] [aria-haspopup="menu"]')
    const { actions, motion } = storage['doop-locale'] === 'pt-BR' ? ptBR : en
    for (const name of [actions.menuView, motion.open])
      await page.locator(`::-p-xpath(//*[starts-with(@role,"menuitem")][starts-with(.,"${name}")])`).click()
    await page.waitForSelector(`${HEAD} button:nth-of-type(2):enabled`)
    await entered(page, TIMELINE)
    return head
  }

  /** What is wrong with its buttons: cut, out of the head, on one another, or under something. */
  const problems = () =>
    page.$eval(HEAD, (head) => {
      const room = head.getBoundingClientRect()
      const all = [...head.querySelectorAll('button')]
      if (all.length !== 7) return [`${all.length} buttons`]
      return all.flatMap((el, i) => {
        const name = el.getAttribute('aria-label') ?? el.textContent!
        const box = el.getBoundingClientRect()
        const next = all[i + 1]?.getBoundingClientRect()
        const middle = (box.top + box.bottom) / 2
        const hit = (x: number) => el.contains(document.elementFromPoint(x, middle))
        return [
          box.width < 24 && 'has no width',
          el.scrollWidth > el.clientWidth + 1 && 'is cut',
          (box.left < room.left || box.right > room.right) && 'is out of the head',
          next && next.left < box.right && 'lies under the next one',
          (!hit(box.left + 2) || !hit(box.right - 2)) && 'is covered',
        ].flatMap((wrong) => (wrong ? [`${window.innerWidth}: ${name} ${wrong}`] : []))
      })
    })

  it.each([
    ['en', 'docked', {}],
    ['en', 'floating', { ...FLOATING, 'doop:rulers': '1' }],
    ['pt-BR', 'docked', {}],
    ['pt-BR', 'floating', { ...FLOATING, 'doop:rulers': '1' }],
  ] as const)('has every button whole from 901 to 1920px, in %s, %s', async (locale, _, storage) => {
    await open({ ...storage, 'doop-locale': locale })
    const widths = [...Array.from({ length: 28 }, (_, i) => 1920 - i * 37), 901]
    const wrong: string[] = []
    for (const width of widths) {
      await page.setViewport({ width, height: 900 })
      await nextFrames(page)
      wrong.push(...(await problems()))
    }
    expect(wrong).toEqual([])
    /* at the narrowest each keeps its name */
    const said = await page.$$eval(`${HEAD} button`, (all) => all.map((el) => el.ariaLabel ?? el.textContent))
    expect(said).toEqual(expect.arrayContaining(NAMES[locale]))
  })

  /** Sets the window so that the head is exactly this wide, if one of a computer can. */
  async function makeHead(target: number): Promise<boolean> {
    let window = target + 660
    for (let tries = 0; tries < 12; tries++) {
      window = Math.min(1920, Math.max(901, window))
      await page.setViewport({ width: window, height: 900 })
      await nextFrames(page)
      const off = target - (await page.$eval(HEAD, (head) => (head as HTMLElement).offsetWidth))
      if (off === 0) return true
      if (window + off < 901 || window + off > 1920) return false
      window += off
    }
    throw new Error(`no window gives a head of ${target}px`)
  }

  it.each([
    ['en', 'docked', {}],
    ['en', 'floating', { ...FLOATING, 'doop:rulers': '1' }],
    ['pt-BR', 'docked', {}],
    ['pt-BR', 'floating', { ...FLOATING, 'doop:rulers': '1' }],
  ] as const)('has every button whole at each width where it changes, in %s, %s', async (locale, layout, storage) => {
    await open({ ...storage, 'doop-locale': locale })
    /* read in the page, so that a number changed later is tried too */
    const thresholds = await page.$eval(HEAD, (head) => [
      ...new Set([...head.outerHTML.matchAll(/@max-\[(\d+)px\]/g)].map(([, px]) => Number(px))),
    ])
    expect(thresholds).toHaveLength(6)
    const wrong: string[] = []
    const missed: number[] = []
    for (const width of thresholds.flatMap((px) => [px - 1, px, px + 1])) {
      if (await makeHead(width)) wrong.push(...(await problems()).map((one) => `head ${width}, window ${one}`))
      else missed.push(width)
    }
    expect(wrong).toEqual([])
    if (layout === 'floating') expect(missed).toEqual([])
  })

  it('works with a real press at 901px', async () => {
    await open({})
    await page.setViewport({ width: 901, height: 900 })
    await nextFrames(page)
    const button = (name: string) =>
      `${HEAD} ::-p-xpath(.//button[@aria-label="${name}" or normalize-space(.)="${name}"])`
    await page.click(button('Play'))
    await page.waitForSelector(`${HEAD} [aria-label="Pause"]`)
    await page.click(button('Pause'))
    await page.click(button('Back to the start'))
    await page.waitForSelector(button('Remove this camera key'))
    for (const name of ['Key the camera here', 'Remove this camera key', 'Animate storyboard']) {
      const before = asked.length
      await page.click(button(name))
      await expect.poll(() => asked.length, { message: name }).toBeGreaterThan(before)
    }
    /* the notice of the last one comes up from below, over the head for a moment */
    await page.waitForSelector('[data-slot="toast"]')
    await nextFrames(page)
    await entered(page, '[data-slot="toast-stack"]')
    await page.click(button('Export'))
    await page.waitForSelector('[role="dialog"]', { visible: true })
    await page.keyboard.press('Escape')
    await page.waitForSelector('[role="dialog"]', { hidden: true })
    await page.click(button('Close the timeline'))
    await page.waitForSelector(TIMELINE, { hidden: true })
  })
})
