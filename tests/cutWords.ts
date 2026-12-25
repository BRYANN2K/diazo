import type { Page } from 'puppeteer-core'

/**
 * What of the interface is cut or sticks out, as a list of sentences: empty
 * when all is well. Shared by every screen that tests/cutWordsBrowser.test.ts
 * opens; a new screen is one more call.
 *
 * - A word is cut when a box that hides its overflow is smaller than it. The
 *   words of a placeholder and of a closed select count too.
 * - A name somebody typed may end in "…": `typed` holds every such text the
 *   test seeded, and a cut text that has one of them in it passes as long as
 *   the box draws the ellipsis (or clamps its lines). Everything else on the
 *   page is the interface's own.
 * - What scrolls sideways on purpose is a row that hides its scrollbar and
 *   scrolls in no other direction (the tabs of a page on a phone, the editor's
 *   bar). A list that also moves sideways by accident is not one, so what
 *   leaves it is reported.
 * - Something sticks out when a word or a control passes the edge of a box it
 *   is laid out in, or of the window. A box taken out of the flow (a menu, a
 *   badge on a corner) answers to the window alone, and a negative margin
 *   says that the overlap is meant.
 *
 * The frames' content is in iframes, so it is never read. The board under the
 * chrome is bigger than the window by nature: what is on it answers to its own
 * boxes and not to the window.
 */
export function cutWords(page: Page, typed: readonly string[]): Promise<string[]> {
  return page.evaluate((names) => {
    /* rounding, and the side bearing of a last letter */
    const SLACK_X = 1
    const BOARD = '.stage'
    const CONTROLS = 'button, a[href], input, select, textarea, [role="button"], [role="tab"], [role="switch"]'

    const problems = new Set<string>()
    const styles = new Map<Element, CSSStyleDeclaration>()
    const styleOf = (el: Element) => {
      const known = styles.get(el)
      if (known) return known
      const style = getComputedStyle(el)
      styles.set(el, style)
      return style
    }

    const where = (el: Element) => {
      const marked = el.closest('[data-slot], [aria-label], [role]') ?? el
      const mark = ['data-slot', 'aria-label', 'role'].map((name) => marked.getAttribute(name)).find(Boolean)
      return mark ? `<${el.localName}> in ${mark}` : `<${el.localName} class="${el.className.toString().slice(0, 60)}">`
    }
    const isTyped = (text: string) => names.some((name) => text.includes(name))
    const isShown = (el: Element) =>
      el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !el.closest('[inert]')
    /* words for a screen reader alone sit in a box of one pixel */
    const isForReaders = (el: Element) => {
      for (let box: Element | null = el; box; box = box.parentElement) {
        if (
          box instanceof HTMLElement &&
          box.offsetWidth <= 1 &&
          box.offsetHeight <= 1 &&
          styleOf(box).position === 'absolute'
        )
          return true
      }
      return false
    }
    const scrolls = (overflow: string) => overflow === 'auto' || overflow === 'scroll'
    const isSidewaysRow = (box: Element) => {
      const style = styleOf(box)
      return scrolls(style.overflowX) && style.scrollbarWidth === 'none' && box.scrollHeight <= box.clientHeight + 3
    }
    const endsInEllipsis = (box: Element) => {
      const style = styleOf(box)
      return style.textOverflow === 'ellipsis' || style.webkitLineClamp !== 'none'
    }

    /** Follow `rect` up from `start` and say which edge it passes, if any. */
    function check(what: string, el: Element, rect: DOMRect, start: Element | null, mayEllipse: boolean) {
      const pullOf = (style: CSSStyleDeclaration) =>
        Math.max(
          0,
          ...[style.marginLeft, style.marginRight, style.marginTop, style.marginBottom].map(
            (margin) => -Number.parseFloat(margin) || 0,
          ),
        )
      /* something can stick out of a box by the margin that pulls it there, its
         own first */
      let pulled = start === el ? 0 : pullOf(styleOf(el))
      /* a line box is a little taller than its letters: this much of it can be
         hidden before a descender is, and more of it in a big size */
      const slackY = Math.max(3, Number.parseFloat(styleOf(el).fontSize) / 8)
      let inFlow = true
      let sideways = false
      let down = false
      for (let box = start; box && box !== document.body; box = box.parentElement) {
        const style = styleOf(box)
        const edge = box.getBoundingClientRect()
        const scale = box instanceof HTMLElement && box.offsetWidth ? edge.width / box.offsetWidth : 1
        const outX = Math.max(edge.left - rect.left, rect.right - edge.right) / (scale || 1)
        const outY = Math.max(edge.top - rect.top, rect.bottom - edge.bottom) / (scale || 1)
        const drawn = style.display !== 'inline' && style.display !== 'contents'
        if (drawn && !sideways && isSidewaysRow(box)) sideways = true
        if (drawn && !sideways && outX > SLACK_X) {
          if (style.overflowX !== 'visible') {
            if (mayEllipse && endsInEllipsis(box)) return
            problems.add(`${what} is cut by ${Math.round(outX)}px in ${where(box)}`)
            return
          }
          if (inFlow && outX > SLACK_X + pulled) {
            problems.add(`${what} sticks out of ${where(box)} by ${Math.round(outX)}px`)
            return
          }
        }
        if (drawn && !down && outY > slackY) {
          if (scrolls(style.overflowY)) down = true
          else if (style.overflowY !== 'visible') {
            if (mayEllipse && endsInEllipsis(box)) return
            problems.add(`${what} is cut by ${Math.round(outY)}px at the top or the foot of ${where(box)}`)
            return
          } else if (inFlow && outY > slackY + pulled) {
            problems.add(`${what} is taller than ${where(box)} by ${Math.round(outY)}px`)
            return
          }
        }
        if (scrolls(style.overflowY)) down = true
        if (style.position === 'absolute' || style.position === 'fixed') inFlow = false
        if (style.position === 'fixed') break
        pulled += pullOf(style)
        if (style.translate !== 'none' || style.transform !== 'none') inFlow = false
      }
      if (sideways || el.closest(BOARD)) return
      if (rect.left < -SLACK_X || rect.right > innerWidth + SLACK_X)
        problems.add(`${what} leaves the window at the side`)
      if (!down && (rect.top < -slackY || rect.bottom > innerHeight + slackY))
        problems.add(`${what} leaves the window at the top or the foot`)
    }

    const words = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let node = words.nextNode(); node; node = words.nextNode()) {
      const text = node.textContent?.trim()
      const el = node.parentElement
      if (!text || !el || el.closest('script, style, select, textarea, noscript')) continue
      if (!isShown(el) || isForReaders(el)) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      const rect = range.getBoundingClientRect()
      if (!rect.width) continue
      const whole = el.closest('[title], button, li, p')?.textContent ?? text
      check(`"${text.slice(0, 60)}"`, el, rect, el, isTyped(text) || isTyped(whole))
    }

    for (const el of document.querySelectorAll(CONTROLS)) {
      if (!isShown(el) || isForReaders(el)) continue
      const rect = el.getBoundingClientRect()
      if (rect.width <= 1 || rect.height <= 1) continue
      const name = el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 40) ?? ''
      check(`the ${el.localName} "${name}"`, el, rect, el.parentElement, false)
    }

    /* the words are laid out for real, in the field's own type: a canvas would
       pick its own fallback faces */
    const widthOf = (text: string, style: CSSStyleDeclaration) => {
      const line = document.createElement('span')
      line.textContent = text
      Object.assign(line.style, {
        position: 'fixed',
        whiteSpace: 'pre',
        fontFamily: style.fontFamily,
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        letterSpacing: style.letterSpacing,
      })
      document.body.append(line)
      const { width } = line.getBoundingClientRect()
      line.remove()
      return width
    }
    /* offsetWidth, because an input's clientWidth already leaves its padding out */
    const roomIn = (el: HTMLElement, style: CSSStyleDeclaration) =>
      [style.paddingLeft, style.paddingRight, style.borderLeftWidth, style.borderRightWidth].reduce(
        (room, side) => room - Number.parseFloat(side),
        el.offsetWidth,
      )
    for (const el of document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select')) {
      if (!isShown(el) || isForReaders(el)) continue
      const text = el instanceof HTMLSelectElement ? el.selectedOptions[0]?.text : el.value ? '' : el.placeholder
      if (!text || isTyped(text)) continue
      const style = styleOf(el)
      const over = widthOf(text, style) - roomIn(el, style)
      if (over > SLACK_X) problems.add(`"${text}" is cut by ${Math.round(over)}px in its field, ${where(el)}`)
    }
    return [...problems]
  }, typed)
}
