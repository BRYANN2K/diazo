import type { Page } from 'puppeteer-core'

/**
 * What of the interface is cut or sticks out, as a list of sentences: empty
 * when all is well. Shared by every screen that tests/cutWordsBrowser.test.ts
 * and tests/cutWordsRightBrowser.test.ts open; a new screen is one more call.
 *
 * - A word is cut when a box that hides its overflow is smaller than it. The
 *   words of a placeholder and of a closed select count too. Where the box draws
 *   an ellipsis no part of a pixel is let by: it takes whole letters for half of one.
 * - A name somebody typed may end in "…": `typed` holds every such text the
 *   test seeded, and those very letters may be cut as long as the box draws the
 *   ellipsis (or clamps its lines). Everything else on the page is the
 *   interface's own, a word beside the name in the same line or the same button
 *   included: it stays whole.
 * - What scrolls sideways on purpose is a row that hides its scrollbar and
 *   scrolls in no other direction (the tabs of a page on a phone, the editor's
 *   bar). A list that also moves sideways by accident is not one, so what
 *   leaves it is reported.
 *   A box that scrolls sideways alone, takes the keyboard and has a name (a table,
 *   a block of code) says that it is meant as well.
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
    /* a layout counts in 1/64 of a pixel: less than one is the sum's, not the page's */
    const FLOAT = 1 / 64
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
    /** Where the typed names are in `text`, as [start, end) in order. */
    const typedIn = (text: string) => {
      const found: [number, number][] = []
      for (const name of names)
        for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + name.length))
          found.push([at, at + name.length])
      return found.sort((a, b) => a[0] - b[0])
    }
    /** `text` in pieces, each all typed or all the interface's own. */
    const piecesOf = (text: string, typed: [number, number][]) => {
      const pieces: { start: number; end: number; typed: boolean }[] = []
      let done = 0
      for (const [start, end] of typed) {
        if (start > done) pieces.push({ start: done, end: start, typed: false })
        if (end > done) pieces.push({ start: Math.max(start, done), end, typed: true })
        done = Math.max(done, end)
      }
      if (done < text.length) pieces.push({ start: done, end: text.length, typed: false })
      return pieces
    }
    /** The typed parts of one text node: a long answer comes as a node for each
     *  word, so the names are looked for in the whole line around it. */
    const typedOf = (node: Node, el: Element) => {
      const line = el.closest('[title], button, li, p') ?? el
      const before = document.createRange()
      before.setStart(line, 0)
      before.setEnd(node, 0)
      const from = before.toString().length
      const { length } = node.textContent ?? ''
      return typedIn(line.textContent ?? '')
        .map(([start, end]): [number, number] => [Math.max(0, start - from), Math.min(length, end - from)])
        .filter(([start, end]) => end > start)
    }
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
      if (!scrolls(style.overflowX)) return false
      const named = box.matches('[role="region"][aria-label][tabindex="0"]') && !scrolls(style.overflowY)
      return (named || style.scrollbarWidth === 'none') && box.scrollHeight <= box.clientHeight + 3
    }
    /* offsetWidth is a whole number, so a box of 100.4px is not one of 100px made bigger */
    const scaleOf = (box: Element, width: number) => {
      const own = box instanceof HTMLElement ? box.offsetWidth : 0
      return own && Math.abs(width - own) >= 1 ? width / own : 1
    }
    const sidesOf = ({ paddingLeft, paddingRight, borderLeftWidth, borderRightWidth }: CSSStyleDeclaration) => ({
      left: Number.parseFloat(paddingLeft) + Number.parseFloat(borderLeftWidth),
      right: Number.parseFloat(paddingRight) + Number.parseFloat(borderRightWidth),
    })
    /** `box` ends the lines that `el` is in with an ellipsis: nothing between the two has lines of its own. */
    const cutsLineOf = (box: Element, el: Element) => {
      const { textOverflow, overflowX, display } = styleOf(box)
      if (textOverflow !== 'ellipsis' || overflowX === 'visible' || /flex|grid/.test(display)) return false
      for (let one = el; one !== box; one = one.parentElement!)
        if (!/^(inline|contents)/.test(styleOf(one).display)) return false
      return true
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
      /* where the spaces are kept, the one a line ends on hangs out of it */
      const slackX = styleOf(el).whiteSpace === 'pre-wrap' ? Number.parseFloat(styleOf(el).fontSize) / 3 : SLACK_X
      let inFlow = true
      let sideways = false
      let down = false
      for (let box = start; box && box !== document.body; box = box.parentElement) {
        const style = styleOf(box)
        const edge = box.getBoundingClientRect()
        const scale = scaleOf(box, edge.width)
        const outX = Math.max(edge.left - rect.left, rect.right - edge.right) / scale
        const outY = Math.max(edge.top - rect.top, rect.bottom - edge.bottom) / scale
        const drawn = style.display !== 'inline' && style.display !== 'contents'
        if (start === el && !sideways && cutsLineOf(box, el)) {
          const sides = sidesOf(style)
          const over = Math.max(
            edge.left + sides.left * scale - rect.left,
            rect.right - edge.right + sides.right * scale,
          )
          if (over / scale > FLOAT) {
            if (!mayEllipse)
              problems.add(`${what} loses letters to "…" for ${(over / scale).toFixed(2)}px in ${where(box)}`)
            return
          }
        }
        if (drawn && !sideways && isSidewaysRow(box)) sideways = true
        if (drawn && !sideways && outX > slackX) {
          if (style.overflowX !== 'visible') {
            if (mayEllipse && endsInEllipsis(box)) return
            problems.add(`${what} is cut by ${Math.round(outX)}px in ${where(box)}`)
            return
          }
          if (inFlow && outX > slackX + pulled) {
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
      const all = node.textContent ?? ''
      for (const piece of piecesOf(all, typedOf(node, el))) {
        const own = all.slice(piece.start, piece.end)
        if (!own.trim()) continue
        const range = document.createRange()
        /* not the spaces around a word: one before the cut name is no word */
        range.setStart(node, piece.start + own.length - own.trimStart().length)
        range.setEnd(node, piece.start + own.trimEnd().length)
        const rect = range.getBoundingClientRect()
        if (rect.width) check(`"${own.trim().slice(0, 60)}"`, el, rect, el, piece.typed)
      }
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
    /* the whole box less its sides, because an input's clientWidth already leaves its padding out */
    const roomIn = (el: HTMLElement, style: CSSStyleDeclaration) => {
      const { width } = el.getBoundingClientRect()
      const { left, right } = sidesOf(style)
      return width / scaleOf(el, width) - left - right
    }
    for (const el of document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select')) {
      if (!isShown(el) || isForReaders(el)) continue
      const text = el instanceof HTMLSelectElement ? el.selectedOptions[0]?.text : el.value ? '' : el.placeholder
      if (!text) continue
      /* a typed name at its end may be cut, so it is read up to our last word */
      const last = piecesOf(text, typedIn(text))
        .filter((piece) => !piece.typed && text.slice(piece.start, piece.end).trim())
        .at(-1)
      if (!last) continue
      const style = styleOf(el)
      const over = widthOf(text.slice(0, last.end).trimEnd(), style) - roomIn(el, style)
      if (over > (style.textOverflow === 'ellipsis' ? FLOAT : SLACK_X))
        problems.add(`"${text}" is cut by ${over.toFixed(2)}px in its field, ${where(el)}`)
    }
    return [...problems]
  }, typed)
}
