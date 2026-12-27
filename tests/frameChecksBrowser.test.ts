import { beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { runChecksOnPage } from '../server/frameChecks'
import { trySliders } from '../server/sliderTrial'
import { readSliders, type NumberSlider } from '../shared/sliders'
import { pagePerTest } from './browser'

/* The collectors in a real Chromium: layout, computed styles and real Tab
   presses are what the checks are about, and none of them exist in a fake
   DOM. Skipped where no Chromium is installed. */

describe.skipIf(!findBrowserPath())('frame checks in Chromium', { timeout: 30_000 }, () => {
  const pages = pagePerTest()
  let page: Page

  beforeEach(async () => {
    page = await pages.open()
  })

  async function check(body: string, head = '') {
    const html = `<!doctype html><html><head>${head}</head><body style="margin:0;font:16px sans-serif">${body}</body></html>`
    await page.setContent(html)
    return runChecksOnPage(page, html)
  }

  it('passes a fluid, readable page with visible focus', async () => {
    const checks = await check(
      '<main style="max-width:100%;padding:16px"><p>Plain text</p><a href="#x" style="display:inline-block;padding:14px 16px">Next step</a></main>',
    )
    expect(checks.issues).toEqual([])
    expect(checks.focus).toEqual({ focusables: 1, reached: 1, withoutVisibleFocus: 0 })
  })

  it('finds overflow at phone width only', async () => {
    const checks = await check('<div data-doop-id="row" style="width:900px">wide row</div>')
    const overflow = checks.issues.find((i) => i.ruleId === 'FC-OVERFLOW')!
    expect(overflow.widths).toEqual([375, 768])
    expect(overflow.elementId).toBe('row')
  })

  it('finds clipped text and small tap targets', async () => {
    const checks = await check(
      '<p style="height:20px;overflow:hidden;width:120px">a long paragraph that wraps onto several lines</p>' +
        '<button style="width:24px;height:24px;padding:0">×</button>',
    )
    expect(checks.issues.map((i) => i.ruleId)).toEqual(expect.arrayContaining(['FC-CLIP', 'FC-TAP']))
  })

  it('finds low contrast', async () => {
    const checks = await check('<p style="color:#bbb">pale text</p>')
    expect(checks.issues.find((i) => i.ruleId === 'FC-CONTRAST')?.widths).toEqual([375, 768, 1440])
  })

  it('finds a control whose focus is invisible and a positive tabindex', async () => {
    const checks = await check(
      '<button style="outline:none">Silent</button><a href="#a" tabindex="2" style="display:inline-block;padding:14px">Jump</a>',
      '<style>*:focus{outline:none}</style>',
    )
    const rules = checks.issues.map((i) => i.ruleId)
    expect(rules).toContain('FC-FOCUS-VISIBLE')
    expect(rules).toContain('FC-TAB-ORDER')
  })

  describe('the trial of the sliders', () => {
    const slider = (name: string, value: number, min = 0, max = 100) =>
      `<style data-doop-slider="${name}" data-min="${min}" data-max="${max}" data-step="1">:root{--${name.toLowerCase()}:${value}}</style>`

    async function trial(head: string, body: string, ms = 5_000) {
      const html = `<!doctype html><html><head>${head}</head><body style="margin:0;font:16px Arial">${body}</body></html>`
      await page.setContent(html)
      const sliders = readSliders(html).sliders as readonly NumberSlider[]
      const until = Date.now() + ms
      return trySliders(page, { html, width: 640, height: 400 }, sliders, { until, isWanted: () => true })
    }
    /** The last value that holds, found one by one: the size where `selector` starts to pass `edge`. */
    const lastThatHolds = (variable: string, from: number, to: number, isBroken: string) =>
      page.evaluate(
        `(function () {
          var step = ${Math.sign(to - from)}
          for (var at = ${from}; at !== ${to} + step; at += step) {
            document.documentElement.style.setProperty('${variable}', at)
            document.dispatchEvent(new CustomEvent('doop:tune', { detail: { name: '${variable}', value: String(at) } }))
            if (${isBroken}) return at - step
          }
          return null
        })()`,
      )

    it('finds a title that a phone cuts, in a card that hides what goes past, and nothing at the size of the frame', async () => {
      const { limits, done } = await trial(
        `${slider('Title', 48, 24, 96)}<style>h1{margin:0;font-size:calc(var(--title)*1px);transition:font-size 2s}</style>`,
        '<div style="overflow:hidden;margin:16px"><h1>Brightside</h1></div>',
      )
      await page.setViewport({ width: 375, height: 812 })
      await page.addStyleTag({ content: 'h1{transition:none!important}' })
      const holds = await lastThatHolds(
        '--title',
        48,
        96,
        "(function(){var r=document.createRange();r.selectNodeContents(document.querySelector('h1'));return r.getBoundingClientRect().right>360})()",
      )
      expect(done).toEqual(['--title'])
      expect(limits).toEqual({ '--title': { past: { holds, ruleId: 'FC-CLIP', onPhone: true, title: true } } })
      expect(holds).toBeGreaterThan(48)
    })

    it.each([
      ['is wider than a phone', '', {}],
      ['is cut on a phone when the page hides what goes past', 'body{overflow-x:hidden}', { hidden: true }],
    ])('finds a word too long for its box, which %s', async (_, css, more) => {
      const { limits } = await trial(
        `${slider('Title', 48, 24, 96)}<style>h1{margin:0 16px;font-size:calc(var(--title)*1px)}${css}</style>`,
        '<h1>Brightside</h1>',
      )
      expect(limits['--title']).toEqual({
        past: { holds: expect.any(Number), ruleId: 'FC-OVERFLOW', onPhone: true, title: true, ...more },
      })
    })

    it.each([
      ['the paragraph', '<h1>Brightside</h1><p>Boatsleaveatten</p>', { label: 'Boatsleaveatten' }],
      ['the words around the title', 'Boatsleaveatten<h1>Brightside</h1>', { label: expect.stringMatching(/^Boats/) }],
      ['the title', '<h1 class="big">Brightside</h1><p class="small">Boats</p>', { title: true }],
    ])('names the text that is cut, not the box around the title: %s', async (_, inside, name) => {
      const { limits } = await trial(
        `${slider('Text', 20, 10, 96)}<style>
          .box{overflow:hidden;width:300px;font-size:calc(var(--text)*1px)}
          h1,.small{margin:0;font-size:20px} p{margin:0} .big{font-size:calc(var(--text)*1px)}</style>`,
        `<div class="box">${inside}</div>`,
      )
      expect(limits['--text']).toEqual({
        past: { holds: expect.any(Number), ruleId: 'FC-CLIP', onPhone: true, ...name },
      })
    })

    it('says the title for a box that holds it, when the box is wider than a phone', async () => {
      const { limits } = await trial(
        `${slider('Card', 20)}<style>.card{width:calc(200px + var(--card)*3px)} h1{margin:0;width:180px;font-size:20px}</style>`,
        '<div class="card"><h1>Brightside</h1></div>',
      )
      expect(limits['--card']).toEqual({ past: { holds: 58, ruleId: 'FC-OVERFLOW', onPhone: true, title: true } })
    })

    it('finds a card that leaves the frame under a value, and two texts that meet past another', async () => {
      const { limits } = await trial(
        `${slider('Card', 40)}${slider('Water', 20)}<style>
          p{position:absolute;margin:0;width:100px;height:20px}
          .card{left:calc(var(--card)*1px - 12px);top:40px}
          .low{left:300px;top:200px}.high{left:300px;top:calc(100px + var(--water)*1px)}</style>`,
        '<p class="card">Boats leave</p><p class="high">High</p><p class="low">Low</p>',
      )
      expect(limits['--card']).toEqual({
        under: { holds: 11, ruleId: 'FC-OFF-FRAME', onPhone: false, label: 'Boats leave' },
      })
      expect(limits['--water']).toEqual({
        past: { holds: expect.any(Number), ruleId: 'FC-OVERLAP', onPhone: false, label: 'High' },
      })
    })

    const DRAWS = `<div id="stage"></div><script>
      function draw(size) { document.querySelector('#stage').innerHTML = '<h1 style="margin:0;font-size:' + size + 'px">Brightside</h1>' }
      draw(Number(getComputedStyle(document.documentElement).getPropertyValue('--title')))
      document.addEventListener('doop:tune', function (event) {
        var size = Number(event.detail.value)
        requestAnimationFrame(function () { draw(size) })
      })
    </script>`

    it('follows a script that draws again at the next picture', async () => {
      const { limits } = await trial(slider('Title', 48, 24, 96), DRAWS)
      expect(limits['--title']!.past).toMatchObject({ ruleId: 'FC-OVERFLOW', title: true })
      expect(limits['--title']!.under).toBeUndefined()
    })

    it('says nothing false when a script throws, or never stops', async () => {
      const css = '<style>h1{margin:0;font-size:calc(var(--title)*1px)}</style>'
      const onTune = (code: string) =>
        `<h1>Brightside</h1><script>document.addEventListener('doop:tune', function (event) { ${code} })</script>`
      const thrown = await trial(slider('Title', 48, 24, 96) + css, onTune("throw new Error('no')"))
      expect(thrown.limits['--title']!.past).toMatchObject({ ruleId: 'FC-OVERFLOW' })
      const start = Date.now()
      const endless = await trial(slider('Title', 48, 24, 96) + css, onTune('for (;;) {}'), 600)
      expect(Date.now() - start).toBeLessThan(3_000)
      expect(endless).toEqual({ limits: {}, done: [] })
    })

    it('waits for a face that a value asks for, and does not take one that arrives late for a break', async () => {
      const late = `<script>
        setTimeout(function () {
          document.body.style.letterSpacing = '30px'
        }, 150)
      </script>`
      const { limits } = await trial(
        `${slider('Mist', 40)}<style>h1{margin:0;font-size:40px;opacity:calc(1 - var(--mist)/200)}</style>`,
        `<h1>Brightside</h1>${late}`,
      )
      expect(limits).toEqual({})
    })
  })
})
