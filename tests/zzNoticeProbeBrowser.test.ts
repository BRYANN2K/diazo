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

describe.skipIf(!findBrowserPath())('probe of the notice', { timeout: 60_000 }, () => {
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

  it('says where the notice goes, frame by frame', async () => {
    const said: unknown[] = []
    for (let k = 0; k < 3; k++) {
      await open({})
      await page.setViewport({ width: 901, height: 900 })
      await nextFrames(page)
      const button = (name: string) =>
        `${HEAD} ::-p-xpath(.//button[@aria-label="${name}" or normalize-space(.)="${name}"])`
      const at = await page.$eval(button('Export'), (el) => {
        const box = el.getBoundingClientRect()
        return { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 }
      })
      await page.evaluate(({ x, y }) => {
        const seen: string[] = []
        ;(window as never as { seen: string[] }).seen = seen
        const began = performance.now()
        const look = () => {
          const under = document.elementFromPoint(x, y)
          const toast = document.querySelector('[data-slot="toast-stack"]')?.getBoundingClientRect()
          const what = under?.closest('[data-slot="toast"], [data-slot="toast-stack"], [data-slot="tooltip"], button')
          const name =
            what?.getAttribute('data-slot') +
            '/' +
            (what?.getAttribute('aria-label') ?? what?.textContent ?? '').slice(0, 24)
          const line = `${Math.round(performance.now() - began)}ms ${name} toast ${toast ? Math.round(toast.top) + '-' + Math.round(toast.bottom) : 'none'} y ${Math.round(y)}`
          seen.push(line)
          if (performance.now() - began < 2500) requestAnimationFrame(look)
        }
        requestAnimationFrame(look)
      }, at)
      await page.click(button('Animate storyboard'))
      await new Promise((done) => setTimeout(done, 2700))
      const seen = await page.evaluate(() => (window as never as { seen: string[] }).seen)
      const short: string[] = []
      let last = ''
      for (const line of seen) {
        const rest = line.slice(line.indexOf(' '))
        if (rest !== last) short.push(line)
        last = rest
      }
      said.push(short)
    }
    console.log('PROBE ' + JSON.stringify(said))
    expect(said).toEqual([])
  })
})
