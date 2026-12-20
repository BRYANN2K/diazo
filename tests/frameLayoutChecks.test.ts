import { beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { runChecksOnPage } from '../server/frameChecks'
import { checkLayout, scoreFrameChecks, type LayoutSnapshot } from '../shared/frameChecks'
import { pagePerTest } from './browser'

/* check_frame's layout pass: the frame laid out at its own size, the box
   people see on the canvas, with the faults a reviewer would flag there. */

const LAYOUT_RULES = ['FC-OFF-FRAME', 'FC-CLIP', 'FC-OVERLAP']

describe('layout findings', () => {
  const snap: LayoutSnapshot = {
    width: 400,
    height: 300,
    problemCount: 4,
    problems: [
      {
        type: 'off-frame',
        selector: '[data-doop-id="wide"]',
        elementId: 'wide',
        tag: 'p',
        label: 'Runs off the side',
        rect: { x: 300, y: 10, w: 200, h: 18 },
        past: { right: 100 },
      },
      {
        type: 'off-frame',
        selector: 'body > footer',
        tag: 'footer',
        label: 'Legal',
        rect: { x: 0, y: 280, w: 400, h: 60 },
        past: { bottom: 40 },
        below: 2,
      },
      {
        type: 'clipped',
        selector: '.pill',
        tag: 'div',
        label: 'A label',
        rect: { x: 0, y: 0, w: 80, h: 18 },
        ellipsis: true,
      },
      {
        type: 'overlap',
        selector: 'h2',
        tag: 'h2',
        label: 'Arrivals',
        rect: { x: 10, y: 120, w: 100, h: 28 },
        other: { selector: 'span', tag: 'span', label: '12:40' },
        overlap: { w: 40, h: 18 },
      },
    ],
  }

  it('words each problem with the element it blames, at the frame width', () => {
    const drafts = checkLayout(snap)
    expect(drafts.map((d) => [d.ruleId, d.message, d.width])).toEqual([
      ['FC-OFF-FRAME', 'p "Runs off the side" runs 100px past the frame\'s right edge', 400],
      [
        'FC-OFF-FRAME',
        'content runs 40px below the frame\'s 300px height (2 elements, from footer "Legal" down): raise the frame\'s height or shorten the content',
        400,
      ],
      ['FC-CLIP', 'div "A label" text is cut off with an ellipsis at the frame\'s size', 400],
      ['FC-OVERLAP', 'h2 "Arrivals" overlaps span "12:40" by 40×18px', 400],
    ])
    expect(drafts[0]?.elementId).toBe('wide')
  })

  it('scores them with the other checks and records the frame size', () => {
    const checks = scoreFrameChecks({ viewports: [], focus: null, layout: snap, htmlHash: 'h', checkedAt: 1 })
    expect(checks.layout).toEqual({ width: 400, height: 300, problems: 4 })
    expect(checks.errors).toBe(2)
    expect(checks.warnings).toBe(2)
    expect(checks.issues.every((i) => i.widths.join() === '400')).toBe(true)
  })

  it('keeps two overlaps of one element apart', () => {
    const [overlap] = snap.problems.slice(3)
    const twice: LayoutSnapshot = {
      ...snap,
      problems: [overlap!, { ...overlap!, other: { selector: 'em', tag: 'em', label: 'late' } }],
    }
    const checks = scoreFrameChecks({ viewports: [], focus: null, layout: twice, htmlHash: 'h' })
    expect(checks.issues.filter((i) => i.ruleId === 'FC-OVERLAP')).toHaveLength(2)
  })
})

describe.skipIf(!findBrowserPath())('layout pass in Chromium', { timeout: 30_000 }, () => {
  const pages = pagePerTest()
  let page: Page

  beforeEach(async () => {
    page = await pages.open()
  })

  async function check(body: string, size = { width: 400, height: 300 }) {
    const html = `<!doctype html><html><body style="margin:0;font:16px sans-serif">${body}</body></html>`
    await page.setViewport({ ...size, deviceScaleFactor: 1 })
    await page.setContent(html)
    return runChecksOnPage(page, html, Date.now(), size)
  }

  const layoutIssues = (checks: Awaited<ReturnType<typeof check>>) =>
    checks.issues.filter((i) => LAYOUT_RULES.includes(i.ruleId) && i.widths.includes(checks.layout?.width ?? -1))

  it('reports content past the frame edge, right and below', async () => {
    const checks = await check(
      '<p data-doop-id="wide" style="position:absolute;left:300px;top:10px;width:200px;margin:0">Runs off the side</p>' +
        '<p style="position:absolute;left:10px;top:290px;margin:0">Below the fold</p>',
    )
    const off = checks.issues.filter((i) => i.ruleId === 'FC-OFF-FRAME')
    expect(off).toEqual([
      expect.objectContaining({
        elementId: 'wide',
        severity: 'error',
        message: expect.stringContaining("past the frame's right edge"),
        widths: [400],
      }),
      expect.objectContaining({ message: expect.stringContaining("below the frame's 300px height") }),
    ])
  })

  it('reports text cut off by its box: an ellipsis and a fixed height', async () => {
    const checks = await check(
      '<div class="pill" style="position:absolute;left:10px;top:60px;width:80px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">A label far too long for its pill</div>' +
        '<p data-doop-id="clamp" style="position:absolute;left:10px;top:120px;width:120px;height:20px;margin:0;line-height:20px;overflow:hidden">Three lines of wrapped text that its twenty pixel box cuts down to one</p>',
    )
    const clipped = layoutIssues(checks).filter((i) => i.ruleId === 'FC-CLIP')
    expect(clipped.map((i) => i.message)).toEqual([
      expect.stringContaining('cut off with an ellipsis'),
      expect.stringContaining('cut off by its box'),
    ])
    expect(clipped[1]?.elementId).toBe('clamp')
  })

  it('reports text and controls on top of each other', async () => {
    const checks = await check(
      '<h2 data-doop-id="title" style="position:absolute;left:10px;top:120px;margin:0;font-size:24px">Arrivals</h2>' +
        '<span style="position:absolute;left:30px;top:125px">12:40</span>' +
        '<button style="position:absolute;left:200px;top:200px;width:120px;height:44px">Book</button>' +
        '<input aria-label="Seat" style="position:absolute;left:260px;top:210px;width:100px;height:30px">',
    )
    const overlaps = layoutIssues(checks).filter((i) => i.ruleId === 'FC-OVERLAP')
    expect(overlaps).toEqual([
      expect.objectContaining({ elementId: 'title', message: expect.stringContaining('overlaps span "12:40"') }),
      expect.objectContaining({ message: expect.stringMatching(/^button "Book" overlaps input/) }),
    ])
  })

  it('leaves a clean frame alone, an image a rounded card crops and text over a picture included', async () => {
    const checks = await check(
      '<div style="position:absolute;left:20px;top:20px;width:200px;height:160px;border-radius:16px;overflow:hidden">' +
        '<img alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" style="display:block;width:300px;height:220px;background:#ccc">' +
        '<p style="position:absolute;left:12px;bottom:12px;margin:0;color:#fff;background:#000">Over the photo</p>' +
        '</div>' +
        /* a full-frame layer holding nothing but whitespace is not text */
        '<section style="position:absolute;inset:0;pointer-events:none">\n  \n</section>' +
        '<p style="position:absolute;left:20px;top:200px;margin:0">One clean line</p>' +
        '<p style="position:absolute;left:20px;top:230px;margin:0;width:360px">A paragraph wide enough to hold <b>bold words</b> inline</p>',
    )
    expect(checks.layout).toEqual({ width: 400, height: 300, problems: 0 })
    expect(layoutIssues(checks)).toEqual([])
  })
})
