import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { RunBoard } from './runRig.ts'

/* The type of the interface as a browser draws it (docs/design/interface.md,
   Type): four sizes, each with its one line height, nothing bolder than 500,
   and the face that really draws each letter. */

const SCALE = ['12px/17px', '13px/18px', '16px/24px', '32px/36px']
const NAME = 'Antonín Dvořák'
const CANVAS = 'New World'
/* Home is there once its canvases are */
const HOME = `::-p-text(${CANVAS})`

describe.skipIf(!findBrowserPath())('the type of the interface', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let person: EditorPerson
  let canvasPath: string

  beforeAll(async () => {
    rig = await EditorRig.start()
    person = await rig.signUp('dvorak@test.dev', NAME)
    const board = await RunBoard.open(person.client, CANVAS)
    canvasPath = `/c/${board.canvasId}?frame=${(await board.addFrame('Largo')).id}`
  }, 120_000)

  afterEach(() => rig?.closePages())
  afterAll(() => rig?.stop())

  async function open(path: string, ready: string, width: number): Promise<Page> {
    const page = await person.visit(path, { width, height: 812 }, 'en')
    await page.waitForSelector(ready)
    await page.evaluate(() => document.fonts.ready)
    return page
  }

  /** Every size, weight and face that is not the interface's, with the words that wear it. */
  function strangers(page: Page): Promise<string[]> {
    return page.evaluate((scale) => {
      const found = new Set<string>()
      const read = (el: Element, words: string) => {
        const style = getComputedStyle(el)
        const size = `${style.fontSize}/${style.lineHeight}`
        const isField = el.matches('input, textarea, select')
        /* a field centres its own line, so its size alone counts */
        const known = isField ? scale.some((step) => step.startsWith(`${style.fontSize}/`)) : scale.includes(size)
        const face = style.fontFamily.split(',')[0]!.replace(/["']/g, '')
        if (!known) found.add(`${size} on "${words}"`)
        if (Number(style.fontWeight) > 500) found.add(`weight ${style.fontWeight} on "${words}"`)
        if (!['Geist', 'Share Tech Mono', 'Chivo Mono'].includes(face)) found.add(`${face} on "${words}"`)
      }
      const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      for (let node = texts.nextNode(); node; node = texts.nextNode()) {
        const el = node.parentElement
        const words = node.textContent?.trim().slice(0, 40)
        /* the letters of a face have a size of their own */
        if (!el || !words || el.closest('script, style, noscript, svg, [data-slot="avatar"]')) continue
        if (el.checkVisibility()) read(el, words)
      }
      for (const field of document.querySelectorAll('input, textarea, select'))
        if (field.checkVisibility()) read(field, field.getAttribute('aria-label') ?? field.localName)
      return [...found]
    }, SCALE)
  }

  const SCREENS: [string, () => [path: string, ready: string]][] = [
    ['Home', () => ['/', HOME]],
    ['a canvas with a frame picked', () => [canvasPath, '[data-editor-bar]']],
    ['Settings on General', () => ['/settings?pane=general', '[data-slot="settings-card"]']],
    ['Settings on Agent keys', () => ['/settings?pane=keys', '[data-slot="settings-card"]']],
  ]
  it.each(SCREENS)('keeps to four sizes and 500 on %s', async (_name, at) => {
    const found = await Promise.all([1440, 375].map(async (width) => strangers(await open(...at(), width))))
    expect(found.flat()).toEqual([])
  })

  /** The faces Chromium really used for `text`, in the interface's own stylesheet. */
  async function facesOf(page: Page, className: string, text: string): Promise<string[]> {
    await page.evaluate(
      (classes, words) => {
        document.querySelector('#sample')?.remove()
        const sample = document.createElement('p')
        sample.id = 'sample'
        sample.className = classes
        sample.textContent = words
        document.body.append(sample)
      },
      className,
      text,
    )
    await page.evaluate(() => document.fonts.ready)
    const session = await page.createCDPSession()
    await session.send('DOM.enable')
    await session.send('CSS.enable')
    const { root } = await session.send('DOM.getDocument')
    const { nodeId } = await session.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#sample' })
    const { fonts } = await session.send('CSS.getPlatformFontsForNode', { nodeId })
    await session.detach()
    return fonts.map((font) => font.familyName)
  }

  it('draws a tag in Share Tech Mono, and the letter it lacks in Geist', async () => {
    const page = await open('/', HOME, 1440)
    expect(await facesOf(page, 'font-label', 'Dvo')).toEqual(['Share Tech Mono'])
    expect(await facesOf(page, 'font-label', 'ř')).toEqual(['Geist'])
    expect(await facesOf(page, 'font-title', 'DVOŘÁK')).toEqual(['Chivo Mono Medium'])
  })

  it.each(['font-ui', 'font-label', 'font-title'])(
    'draws the keys of a shortcut in Doop Keys after %s',
    async (face) => {
      const page = await open('/', HOME, 1440)
      const keys = await facesOf(page, face, '⌘⌥⇧')
      expect(keys).toHaveLength(1)
      /* the cut keeps the name of the face it was cut from */
      expect(keys[0]).toMatch(/Doop Keys|Inter/)
    },
  )

  it('asks no other site for a font', async () => {
    const page = await open('/', HOME, 1440)
    const asked: string[] = []
    page.on('request', (request) => {
      if (['font', 'stylesheet'].includes(request.resourceType())) asked.push(request.url())
    })
    await page.goto(new URL(canvasPath, page.url()).href, { waitUntil: 'load' })
    await page.waitForSelector('[data-editor-bar]')
    const own = new URL(page.url()).origin
    expect(asked.length).toBeGreaterThan(0)
    expect(asked.filter((url) => !url.startsWith(own) && !url.startsWith('data:'))).toEqual([])
  })
})
