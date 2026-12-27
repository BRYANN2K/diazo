import type { Page } from 'puppeteer-core'

/** The largest thing that is still a dot. */
const DOT = 14

/**
 * What is drawn with round ends on the page, one line each. Only four things may
 * be (docs/design/interface.md, Shape, space and depth): a person's face, the pin
 * of a comment, a radio and a dot. An element counts when one can see its shape:
 * it has a fill, a line or a shadow.
 */
export function roundEnds(page: Page): Promise<string[]> {
  return page.evaluate((dot) => {
    const seen = (el: Element, css: CSSStyleDeclaration) =>
      el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
      (!/^rgba\(.*, 0\)$/.test(css.backgroundColor) ||
        css.backgroundImage !== 'none' ||
        css.boxShadow !== 'none' ||
        parseFloat(css.borderTopWidth) > 0 ||
        el instanceof HTMLImageElement)
    const problems: string[] = []
    for (const el of document.querySelectorAll('body *')) {
      if (
        el instanceof SVGElement ||
        el.closest('[data-who="you"], [data-who="others"], [data-slot^="radio"], [data-comment-pins]')
      )
        continue
      const { width, height } = el.getBoundingClientRect()
      const short = Math.min(width, height)
      const css = getComputedStyle(el)
      const corner = Math.max(
        ...[
          css.borderTopLeftRadius,
          css.borderTopRightRadius,
          css.borderBottomLeftRadius,
          css.borderBottomRightRadius,
        ].map((one) => (one.endsWith('%') ? (parseFloat(one) / 100) * short : parseFloat(one))),
      )
      if (short < 4 || corner < short / 2 - 0.5 || !seen(el, css)) continue
      if (Math.abs(width - height) < 1 && short <= dot) continue
      const name = el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 40)
      problems.push(`${Math.round(width)} by ${Math.round(height)}px, corners of ${corner}: ${name || el.className}`)
    }
    return problems
  }, DOT)
}
